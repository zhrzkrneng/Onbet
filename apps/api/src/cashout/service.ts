import type { Prisma } from "@prisma/client";
import type { Db } from "../db.js";
import { HttpError } from "../http.js";
import { isMarketSuspended } from "../rules.js";
import { legFactor } from "../settlement/service.js";
import { lockWallet, post } from "../wallet/service.js";

type Tx = Prisma.TransactionClient | Db;

export const CASHOUT_SETTING_KEY = "cashout";
export const MIN_CASHOUT = 1_000;
/** Offers are rounded down to this many Toman. */
export const CASHOUT_STEP = 100;

export interface CashoutSettings {
  enabled: boolean;
  /** House margin taken from the fair cash-out value, in percent (0–30). */
  marginPercent: number;
}
export const DEFAULT_CASHOUT: CashoutSettings = { enabled: true, marginPercent: 5 };

export type CashoutReason = "disabled" | "not_open" | "lost" | "suspended" | "settling" | "too_small";
export type CashoutQuote = { available: true; amount: number } | { available: false; reason: CashoutReason };

interface Leg {
  outcomeId: number;
  odds: Prisma.Decimal | number;
  result: string;
}
interface QuotableBet {
  id: number;
  status: string;
  stake: bigint;
  selections: Leg[];
}

const outcomeInclude = { market: { include: { event: { include: { league: true, sport: true } } } } } satisfies Prisma.OutcomeInclude;
type PricedOutcome = Prisma.OutcomeGetPayload<{ include: typeof outcomeInclude }>;

/**
 * Fair value of an open bet right now:
 *   stake × Π(settled legs' factor) × Π(placed odds ÷ current odds of open legs) × (1 − margin)
 * Offered only while every open leg can still be bet on (same rule as placing a bet).
 */
export function priceCashout(bet: QuotableBet, outcomes: Map<number, PricedOutcome>, settings: CashoutSettings, now: Date, staleLiveSeconds: number): CashoutQuote {
  if (!settings.enabled) return { available: false, reason: "disabled" };
  if (bet.status !== "open") return { available: false, reason: "not_open" };
  let factor = 1;
  let open = 0;
  for (const s of bet.selections) {
    const placed = Number(s.odds);
    if (s.result === "lose") return { available: false, reason: "lost" };
    if (s.result !== "pending") {
      factor *= legFactor(s.result as Parameters<typeof legFactor>[0], placed);
      continue;
    }
    open++;
    const o = outcomes.get(s.outcomeId);
    const ev = o?.market.event;
    if (!o || !ev || ev.hidden || !ev.league.enabled || !ev.sport.enabled || !o.active || isMarketSuspended(o.market, ev, now, staleLiveSeconds)) {
      return { available: false, reason: "suspended" };
    }
    const current = Number(o.odds);
    if (!(current > 1)) return { available: false, reason: "suspended" };
    factor *= placed / current;
  }
  if (open === 0) return { available: false, reason: "settling" };
  const raw = Number(bet.stake) * factor * (1 - settings.marginPercent / 100);
  const amount = Math.floor(raw / CASHOUT_STEP) * CASHOUT_STEP;
  if (amount < MIN_CASHOUT) return { available: false, reason: "too_small" };
  return { available: true, amount };
}

export class CashoutService {
  constructor(
    private readonly db: Db,
    private readonly staleLiveSeconds: number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async settings(tx: Tx = this.db): Promise<CashoutSettings> {
    const row = await tx.setting.findUnique({ where: { key: CASHOUT_SETTING_KEY } });
    const v = (row?.value ?? {}) as Partial<CashoutSettings>;
    return {
      enabled: typeof v.enabled === "boolean" ? v.enabled : DEFAULT_CASHOUT.enabled,
      marginPercent: typeof v.marginPercent === "number" ? v.marginPercent : DEFAULT_CASHOUT.marginPercent,
    };
  }

  async saveSettings(patch: Partial<CashoutSettings>): Promise<CashoutSettings> {
    if (patch.marginPercent !== undefined && (!(patch.marginPercent >= 0) || patch.marginPercent > 30)) throw new HttpError(400, "invalid_margin", { max: 30 });
    const next = { ...(await this.settings()), ...patch };
    await this.db.setting.upsert({ where: { key: CASHOUT_SETTING_KEY }, create: { key: CASHOUT_SETTING_KEY, value: next }, update: { value: next } });
    return next;
  }

  private async outcomesFor(tx: Tx, bets: QuotableBet[]) {
    const ids = [...new Set(bets.flatMap((b) => b.selections.filter((s) => s.result === "pending").map((s) => s.outcomeId)))];
    const rows = ids.length ? await tx.outcome.findMany({ where: { id: { in: ids } }, include: outcomeInclude }) : [];
    return new Map(rows.map((o) => [o.id, o]));
  }

  /** Quotes for several bets with one outcomes query (for "my bets"). */
  async quotes(bets: QuotableBet[]): Promise<Map<number, CashoutQuote>> {
    const [settings, outcomes] = await Promise.all([this.settings(), this.outcomesFor(this.db, bets)]);
    const now = this.now();
    return new Map(bets.map((b) => [b.id, priceCashout(b, outcomes, settings, now, this.staleLiveSeconds)]));
  }

  async quote(userId: number, betId: number): Promise<CashoutQuote> {
    const bet = await this.db.bet.findFirst({ where: { id: betId, userId }, include: { selections: true } });
    if (!bet) throw new HttpError(404, "bet_not_found");
    return (await this.quotes([bet])).get(bet.id)!;
  }

  /**
   * Cashes a bet out. `expected` is the amount the player saw: if the live value dropped below it we
   * refuse with the new amount (409 cashout_changed); if it rose, the player gets the higher value.
   * Serialized with bets/settlement through the wallet lock and the status=open claim.
   */
  async cashOut(userId: number, betId: number, expected: number): Promise<{ amount: number; balance: bigint }> {
    return this.db.$transaction(async (tx) => {
      const wallet = await lockWallet(tx, userId);
      const bet = await tx.bet.findFirst({ where: { id: betId, userId }, include: { selections: true } });
      if (!bet) throw new HttpError(404, "bet_not_found");
      const [settings, outcomes] = await Promise.all([this.settings(tx), this.outcomesFor(tx, [bet])]);
      const q = priceCashout(bet, outcomes, settings, this.now(), this.staleLiveSeconds);
      if (!q.available) throw new HttpError(409, "cashout_unavailable", { reason: q.reason });
      if (q.amount < expected) throw new HttpError(409, "cashout_changed", { amount: q.amount });
      const claimed = await tx.bet.updateMany({ where: { id: bet.id, status: "open" }, data: { status: "cashed_out", payout: BigInt(q.amount), settledAt: this.now() } });
      if (claimed.count !== 1) throw new HttpError(409, "cashout_unavailable", { reason: "not_open" });
      const balance = await post(tx, wallet.id, "bet_cashout", BigInt(q.amount), { type: "bet", id: bet.id });
      return { amount: q.amount, balance };
    });
  }
}
