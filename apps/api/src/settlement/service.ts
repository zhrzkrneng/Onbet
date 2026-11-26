import type { BetStatus, SelectionResult } from "@prisma/client";
import type { OddsProvider, SettlementResult } from "@onbet/feed";
import type { Db } from "../db.js";
import { lockWallet, post } from "../wallet/service.js";
import { messages, type NotificationService } from "../notify/service.js";

/** How long after kick-off we start asking the feed for official results. */
export const RESULT_CHECK_AFTER_MIN = 105;

const RESULT: Record<SettlementResult, SelectionResult | null> = {
  win: "win",
  lose: "lose",
  half_win: "half_win",
  half_lose: "half_lose",
  push: "push",
  cancelled: "void",
  undecided: null,
};

/** Effective odds factor of one settled leg. */
export function legFactor(result: SelectionResult, odds: number): number {
  switch (result) {
    case "win":
      return odds;
    case "lose":
      return 0;
    case "half_win":
      return (odds + 1) / 2;
    case "half_lose":
      return 0.5;
    case "push":
    case "void":
      return 1;
    default:
      return Number.NaN; // pending
  }
}

export function betOutcome(stake: bigint, legs: { result: SelectionResult; odds: number }[]): { status: BetStatus; payout: bigint } | null {
  if (legs.some((l) => l.result === "pending")) return null;
  const factor = legs.reduce((a, l) => a * legFactor(l.result, l.odds), 1);
  if (factor === 0) return { status: "lost", payout: 0n };
  const payout = BigInt(Math.floor(Number(stake) * factor + 1e-9));
  const allVoid = legs.every((l) => l.result === "push" || l.result === "void");
  return { status: allVoid ? "void" : "won", payout };
}

/** OddsPapi market 101 = full-time result; outcomes 101 (home), 102 (draw), 103 (away). */
export function oneXTwoFromScore(home: number, away: number): [string, SelectionResult][] {
  const winner = home > away ? "101" : home < away ? "103" : "102";
  return ["101", "102", "103"].map((o) => [`101:${o}`, o === winner ? "win" : "lose"]);
}

export class SettlementService {
  constructor(
    private readonly db: Db,
    private readonly feed: OddsProvider,
    private readonly now: () => Date = () => new Date(),
    private readonly notifier?: Pick<NotificationService, "notify">,
  ) {}

  /** Settles every event that has pending selections and is finished, cancelled, or old enough. */
  async settleDue(): Promise<{ events: number; selections: number; bets: number; errors: number }> {
    const cutoff = new Date(this.now().getTime() - RESULT_CHECK_AFTER_MIN * 60_000);
    const events = await this.db.event.findMany({
      where: {
        OR: [{ status: { in: ["finished", "cancelled"] } }, { startAt: { lte: cutoff } }],
        id: { in: (await this.db.betSelection.findMany({ where: { result: "pending" }, distinct: ["eventId"], select: { eventId: true } })).map((s) => s.eventId) },
      },
      select: { id: true },
    });
    const total = { events: 0, selections: 0, bets: 0, errors: 0 };
    for (const e of events) {
      try {
        const r = await this.settleEvent(e.id);
        total.events++;
        total.selections += r.selections;
        total.bets += r.bets;
      } catch {
        // one event's feed failure must not block settling the others; it is retried next run
        total.errors++;
      }
    }
    if (total.errors > 0 && total.events === 0) throw new Error(`settlement feed failed for all ${total.errors} events`);
    return total;
  }

  async settleEvent(eventId: number): Promise<{ selections: number; bets: number }> {
    const event = await this.db.event.findUniqueOrThrow({ where: { id: eventId } });
    const pending = await this.db.betSelection.findMany({ where: { eventId, result: "pending" }, include: { outcome: { include: { market: true } } } });
    if (pending.length === 0) return { selections: 0, bets: 0 };

    let results: Map<string, SelectionResult>;
    if (event.status === "cancelled") {
      results = new Map(pending.map((s) => [`${s.outcome.market.externalId}:${s.outcome.externalId}`, "void" as const]));
    } else {
      let official: Awaited<ReturnType<OddsProvider["getSettlements"]>> = [];
      let feedError: unknown = null;
      try {
        official = await this.feed.getSettlements(event.externalId);
      } catch (e) {
        feedError = e;
      }
      results = new Map();
      for (const s of official) {
        const r = RESULT[s.result];
        if (r) results.set(`${s.marketId}:${s.outcomeId}`, r);
      }
      if (official.length > 0 && event.status !== "finished") {
        await this.db.event.update({ where: { id: eventId }, data: { status: "finished" } });
      }
      // Fallback: OddsPapi often has no (or failing) settlements; a finished event's full-time
      // score is enough to decide the 1X2 market, so those legs are never stuck.
      if (event.status === "finished") {
        const score = await this.finalScore(event);
        if (score) for (const [key, r] of oneXTwoFromScore(score.home, score.away)) if (!results.has(key)) results.set(key, r);
      }
      if (feedError && results.size === 0) throw feedError;
    }

    let selections = 0;
    const touchedBets = new Set<number>();
    for (const s of pending) {
      const r = results.get(`${s.outcome.market.externalId}:${s.outcome.externalId}`);
      if (!r) continue;
      await this.db.betSelection.updateMany({ where: { id: s.id, result: "pending" }, data: { result: r } });
      selections++;
      touchedBets.add(s.betId);
    }

    let bets = 0;
    for (const betId of touchedBets) if (await this.settleBet(betId)) bets++;
    return { selections, bets };
  }

  private async finalScore(event: { id: number; externalId: string; scoreHome: number | null; scoreAway: number | null }) {
    if (event.scoreHome !== null && event.scoreAway !== null) return { home: event.scoreHome, away: event.scoreAway };
    const s = await this.feed.getScore(event.externalId).catch(() => null);
    if (!s) return null;
    await this.db.event.update({ where: { id: event.id }, data: { scoreHome: s.home, scoreAway: s.away } });
    return { home: s.home, away: s.away };
  }

  /** Pays out a bet once all its legs are decided. Idempotent (claims the bet with status=open). */
  async settleBet(betId: number): Promise<boolean> {
    const settled = await this.db.$transaction(async (tx) => {
      const bet = await tx.bet.findUniqueOrThrow({ where: { id: betId }, include: { selections: true } });
      if (bet.status !== "open") return false;
      const result = betOutcome(bet.stake, bet.selections.map((s) => ({ result: s.result, odds: Number(s.odds) })));
      if (!result) return false;
      const claimed = await tx.bet.updateMany({ where: { id: bet.id, status: "open" }, data: { status: result.status, payout: result.payout, settledAt: this.now() } });
      if (claimed.count !== 1) return false;
      if (result.payout > 0n) {
        const w = await lockWallet(tx, bet.userId);
        await post(tx, w.id, result.status === "void" ? "bet_refund" : "bet_win", result.payout, { type: "bet", id: bet.id });
      }
      return { userId: bet.userId, status: result.status, payout: result.payout };
    });
    if (!settled) return false;
    // After commit: the player hears about it only once the money is really there.
    await this.notifier?.notify(settled.userId, messages.betSettled(betId, settled.status, settled.payout));
    return true;
  }
}
