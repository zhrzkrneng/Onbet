import type { LimitKind, LimitPeriod, Prisma, RgLimit } from "@prisma/client";
import type { Db } from "../db.js";
import { HttpError } from "../http.js";
import { tehranDayStart } from "../time.js";

type Tx = Prisma.TransactionClient | Db;

export const LIMIT_KINDS: LimitKind[] = ["deposit", "stake"];
export const LIMIT_PERIODS: LimitPeriod[] = ["day", "week", "month"];
/** Raising or removing a limit only takes effect after this cooling-off period. */
export const LIMIT_INCREASE_DELAY_MS = 24 * 3_600_000;
export const EXCLUSION_DAYS = [1, 7, 30, 180] as const;
export const REALITY_CHECK_MINUTES = [30, 60, 120] as const;
/** Unpaid gateway redirects count against deposit limits only for this long. */
const PENDING_DEPOSIT_TTL_MS = 30 * 60_000;

/** Start of a limit window: Tehran calendar day; rolling 7 / 30 days. */
export function windowStart(period: LimitPeriod, now: Date): Date {
  if (period === "day") return tehranDayStart(now);
  return new Date(now.getTime() - (period === "week" ? 7 : 30) * 86_400_000);
}

export interface LimitView {
  kind: LimitKind;
  period: LimitPeriod;
  amount: number | null;
  used: number;
  pendingAmount: number | null;
  pendingRemove: boolean;
  pendingAt: string | null;
}

export class ResponsibleGamblingService {
  constructor(
    private readonly db: Db,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Effective limits, applying any pending change whose cooling-off has passed. */
  async limits(tx: Tx, userId: number): Promise<RgLimit[]> {
    const now = this.now();
    const rows = await tx.rgLimit.findMany({ where: { userId } });
    const out: RgLimit[] = [];
    for (const r of rows) {
      if (r.pendingAt && r.pendingAt <= now) {
        const applied = await tx.rgLimit.update({ where: { id: r.id }, data: { amount: r.pendingAmount, pendingAmount: null, pendingAt: null } });
        out.push(applied);
      } else out.push(r);
    }
    return out;
  }

  async used(tx: Tx, userId: number, kind: LimitKind, period: LimitPeriod): Promise<bigint> {
    const now = this.now();
    const from = windowStart(period, now);
    if (kind === "stake") {
      const r = await tx.bet.aggregate({ where: { userId, placedAt: { gte: from } }, _sum: { stake: true } });
      return r._sum.stake ?? 0n;
    }
    const pendingSince = new Date(Math.max(from.getTime(), now.getTime() - PENDING_DEPOSIT_TTL_MS));
    const r = await tx.payment.aggregate({
      where: {
        userId,
        kind: "deposit",
        OR: [{ status: "succeeded", createdAt: { gte: from } }, { status: "pending", createdAt: { gte: pendingSince } }],
      },
      _sum: { amount: true },
    });
    return r._sum.amount ?? 0n;
  }

  async view(userId: number): Promise<LimitView[]> {
    const rows = await this.limits(this.db, userId);
    const out: LimitView[] = [];
    for (const r of rows) {
      if (r.amount === null && !r.pendingAt) continue;
      out.push({
        kind: r.kind,
        period: r.period,
        amount: r.amount === null ? null : Number(r.amount),
        used: Number(await this.used(this.db, userId, r.kind, r.period)),
        pendingAmount: r.pendingAmount === null ? null : Number(r.pendingAmount),
        pendingRemove: !!r.pendingAt && r.pendingAmount === null,
        pendingAt: r.pendingAt?.toISOString() ?? null,
      });
    }
    const order = (v: LimitView) => LIMIT_KINDS.indexOf(v.kind) * 3 + LIMIT_PERIODS.indexOf(v.period);
    return out.sort((a, b) => order(a) - order(b));
  }

  /** Lowering (or adding) a limit is immediate; raising or removing waits LIMIT_INCREASE_DELAY_MS. */
  async setLimit(userId: number, kind: LimitKind, period: LimitPeriod, amount: number | null): Promise<{ immediate: boolean; pendingAt: Date | null }> {
    if (amount !== null && (!Number.isSafeInteger(amount) || amount < 10_000)) throw new HttpError(400, "invalid_limit", { min: 10_000 });
    const now = this.now();
    const [current] = (await this.limits(this.db, userId)).filter((l) => l.kind === kind && l.period === period);
    const value = amount === null ? null : BigInt(amount);
    const tighter = value !== null && (current?.amount == null || value <= current.amount);
    const where = { userId_kind_period: { userId, kind, period } };
    if (tighter) {
      await this.db.rgLimit.upsert({ where, create: { userId, kind, period, amount: value }, update: { amount: value, pendingAmount: null, pendingAt: null } });
      return { immediate: true, pendingAt: null };
    }
    if (current?.amount == null) return { immediate: true, pendingAt: null }; // removing a limit that does not exist
    const pendingAt = new Date(now.getTime() + LIMIT_INCREASE_DELAY_MS);
    await this.db.rgLimit.update({ where, data: { pendingAmount: value, pendingAt } });
    return { immediate: false, pendingAt };
  }

  async cancelPending(userId: number, kind: LimitKind, period: LimitPeriod) {
    await this.db.rgLimit.updateMany({ where: { userId, kind, period }, data: { pendingAmount: null, pendingAt: null } });
  }

  /** Extends (never shortens) a self-exclusion. */
  async exclude(userId: number, days: number): Promise<Date> {
    if (!(EXCLUSION_DAYS as readonly number[]).includes(days)) throw new HttpError(400, "invalid_exclusion");
    const user = await this.db.user.findUniqueOrThrow({ where: { id: userId } });
    const until = new Date(this.now().getTime() + days * 86_400_000);
    const next = user.excludedUntil && user.excludedUntil > until ? user.excludedUntil : until;
    await this.db.user.update({ where: { id: userId }, data: { excludedUntil: next } });
    return next;
  }

  async setRealityCheck(userId: number, minutes: number | null) {
    if (minutes !== null && !(REALITY_CHECK_MINUTES as readonly number[]).includes(minutes)) throw new HttpError(400, "invalid_reality_check");
    await this.db.user.update({ where: { id: userId }, data: { realityCheckMinutes: minutes } });
  }

  /** Throws 403 self_excluded / limit_exceeded. Call inside the wallet-locked transaction. */
  async assertAllowed(tx: Tx, userId: number, kind: LimitKind, amount: bigint): Promise<void> {
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { excludedUntil: true } });
    if (user.excludedUntil && user.excludedUntil > this.now()) throw new HttpError(403, "self_excluded", { until: user.excludedUntil.toISOString() });
    for (const l of await this.limits(tx, userId)) {
      if (l.kind !== kind || l.amount === null) continue;
      const used = await this.used(tx, userId, kind, l.period);
      if (used + amount > l.amount) {
        const remaining = l.amount > used ? l.amount - used : 0n;
        throw new HttpError(403, "limit_exceeded", { kind, period: l.period, limit: Number(l.amount), remaining: Number(remaining) });
      }
    }
  }
}
