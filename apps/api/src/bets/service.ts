import type { Bet, BetSelection, Prisma } from "@prisma/client";
import type { Db } from "../db.js";
import { HttpError } from "../http.js";
import { isMarketSuspended } from "../rules.js";
import { lockWallet, post } from "../wallet/service.js";
import type { ResponsibleGamblingService } from "../rg/service.js";

export const MAX_SELECTIONS = 20;

export interface PlaceBetInput {
  type: "single" | "multi";
  stake: number;
  selections: { outcomeId: number; odds: number }[];
  acceptOddsChanges?: boolean;
  idempotencyKey?: string;
}

export interface BetOptions {
  minStake: number;
  maxStake: number;
  maxPayout: number;
  staleLiveSeconds: number;
  now?: () => Date;
}

export type BetWithSelections = Bet & { selections: BetSelection[] };

const round2 = (x: number) => Math.round(x * 100) / 100;

const outcomeInclude = {
  market: { include: { event: { include: { league: true, sport: true, homeTeam: true, awayTeam: true } } } },
} satisfies Prisma.OutcomeInclude;

export class BetService {
  private readonly now: () => Date;

  constructor(
    private readonly db: Db,
    private readonly opts: BetOptions,
    private readonly rg?: ResponsibleGamblingService,
  ) {
    this.now = opts.now ?? (() => new Date());
  }

  async place(userId: number, input: PlaceBetInput): Promise<{ bets: BetWithSelections[]; replayed: boolean }> {
    const { stake, type } = input;
    const ids = input.selections.map((s) => s.outcomeId);
    if (ids.length === 0 || ids.length > MAX_SELECTIONS) throw new HttpError(400, "invalid_selections");
    if (new Set(ids).size !== ids.length) throw new HttpError(400, "duplicate_selection");
    if (type === "multi" && ids.length < 2) throw new HttpError(400, "multi_needs_two");
    if (!Number.isSafeInteger(stake) || stake < this.opts.minStake) throw new HttpError(400, "stake_too_low", { min: this.opts.minStake });
    if (stake > this.opts.maxStake) throw new HttpError(400, "stake_too_high", { max: this.opts.maxStake });

    const key = input.idempotencyKey?.slice(0, 64);
    const keys = type === "multi" ? [key] : ids.map((_, i) => (key ? `${key}:${i}` : undefined));
    if (key) {
      const prior = await this.db.bet.findMany({ where: { userId, idempotencyKey: { in: keys as string[] } }, include: { selections: true }, orderBy: { id: "asc" } });
      if (prior.length > 0) return { bets: prior, replayed: true };
    }

    const bets = await this.db.$transaction(async (tx) => {
      // Lock the wallet first so concurrent bets of the same user are serialized.
      const wallet = await lockWallet(tx, userId);
      const now = this.now();
      const outcomes = await tx.outcome.findMany({ where: { id: { in: ids } }, include: outcomeInclude });
      const byId = new Map(outcomes.map((o) => [o.id, o]));

      const unavailable: number[] = [];
      const changes: { outcomeId: number; odds: number }[] = [];
      for (const s of input.selections) {
        const o = byId.get(s.outcomeId);
        const ev = o?.market.event;
        if (!o || !ev || ev.hidden || !ev.league.enabled || !ev.sport.enabled || !o.active || isMarketSuspended(o.market, ev, now, this.opts.staleLiveSeconds)) {
          unavailable.push(s.outcomeId);
          continue;
        }
        const current = Number(o.odds);
        if (Math.abs(current - s.odds) >= 0.005) changes.push({ outcomeId: o.id, odds: current });
      }
      if (unavailable.length) throw new HttpError(409, "selection_unavailable", { outcomeIds: unavailable });
      if (changes.length && !input.acceptOddsChanges) throw new HttpError(409, "odds_changed", { changes });
      if (type === "multi") {
        const events = outcomes.map((o) => o.market.eventId);
        if (new Set(events).size !== events.length) throw new HttpError(400, "same_event_in_multi");
      }

      const legs = input.selections.map((s) => {
        const o = byId.get(s.outcomeId)!;
        const ev = o.market.event;
        const pick = o.name === "1" ? ev.homeTeam.name : o.name === "2" ? ev.awayTeam.name : o.name === "X" ? "Draw" : o.name;
        return {
          outcomeId: o.id,
          eventId: ev.id,
          odds: Number(o.odds),
          eventName: `${ev.homeTeam.name} - ${ev.awayTeam.name}`,
          marketName: o.market.line != null && Number(o.market.line) !== 0 ? `${o.market.name} ${Number(o.market.line)}` : o.market.name,
          pick,
        };
      });

      const slips =
        type === "multi"
          ? [{ legs, totalOdds: round2(legs.reduce((a, l) => a * l.odds, 1)), key: keys[0] }]
          : legs.map((l, i) => ({ legs: [l], totalOdds: l.odds, key: keys[i] }));
      for (const s of slips) {
        if (Math.floor(stake * s.totalOdds) > this.opts.maxPayout) throw new HttpError(400, "max_payout_exceeded", { maxPayout: this.opts.maxPayout });
      }
      const totalStake = BigInt(stake) * BigInt(slips.length);
      await this.rg?.assertAllowed(tx, userId, "stake", totalStake);
      if (wallet.balance < totalStake) throw new HttpError(402, "insufficient_balance", { balance: Number(wallet.balance), required: Number(totalStake) });

      const created: BetWithSelections[] = [];
      for (const s of slips) {
        const bet = await tx.bet.create({
          data: {
            userId,
            type,
            stake: BigInt(stake),
            totalOdds: s.totalOdds,
            potentialWin: BigInt(Math.floor(stake * s.totalOdds)),
            idempotencyKey: s.key,
            selections: { create: s.legs },
          },
          include: { selections: true },
        });
        await post(tx, wallet.id, "bet_stake", -BigInt(stake), { type: "bet", id: bet.id });
        created.push(bet);
      }
      return created;
    });
    return { bets, replayed: false };
  }

  list(userId: number, filter: "open" | "settled", limit = 50) {
    return this.db.bet.findMany({
      where: { userId, status: filter === "open" ? "open" : { not: "open" } },
      include: { selections: { orderBy: { id: "asc" } } },
      orderBy: { placedAt: "desc" },
      take: limit,
    });
  }
}
