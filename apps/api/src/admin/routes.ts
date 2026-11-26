import { randomUUID } from "node:crypto";
import { MAX_UPLOAD_BYTES, sniffImage } from "../media.js";
import { messages, type NotificationService } from "../notify/service.js";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import type { EventStatus, Prisma } from "@prisma/client";
import { applyMargin, type OddsProvider } from "@onbet/feed";
import type { Db } from "../db.js";
import { HttpError, n } from "../http.js";
import { betDto } from "../routes/bets.js";
import { SettlementService } from "../settlement/service.js";
import { SyncService } from "../sync/sync.service.js";
import { lockWallet, post } from "../wallet/service.js";
import { tehranDayStart } from "../time.js";
import { ADMIN_COOKIE, AdminAuthService, audit, ROLE_PERMISSIONS } from "./auth.js";

export interface AdminRoutesOptions {
  db: Db;
  adminAuth: AdminAuthService;
  secureCookies: boolean;
  uploadDir: string;
  marginPercent: number;
  /** Lazily created so the admin API works without a feed key. */
  feed: () => OddsProvider;
  now?: () => Date;
  notifier?: Pick<NotificationService, "notify">;
}

const page = (q: { page?: string; pageSize?: string }) => {
  const size = Math.min(Math.max(Number(q.pageSize ?? 25) || 25, 1), 100);
  const p = Math.max(Number(q.page ?? 1) || 1, 1);
  return { take: size, skip: (p - 1) * size, page: p, pageSize: size };
};
const pageQs = { page: { type: "string", pattern: "^[0-9]+$" }, pageSize: { type: "string", pattern: "^[0-9]+$" } } as const;
const idParams = { type: "object", required: ["id"], properties: { id: { type: "string", pattern: "^[0-9]+$" } } } as const;
const uuidParams = { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } as const;

export { tehranDayStart };

export { MAX_UPLOAD_BYTES };

export async function adminRoutes(app: FastifyInstance, opts: AdminRoutesOptions) {
  const { db, adminAuth: aa } = opts;
  const now = opts.now ?? (() => new Date());
  const P = "/admin/v1";

  // ------------------------------------------------------------ auth
  app.post<{ Body: { email: string; password: string; code?: string } }>(
    `${P}/auth/login`,
    { schema: { body: { type: "object", required: ["email", "password"], properties: { email: { type: "string", maxLength: 200 }, password: { type: "string", maxLength: 200 }, code: { type: "string", maxLength: 10 } } } } },
    async (req, reply) => {
      const r = await aa.login(req.body.email, req.body.password, req.body.code, { ip: req.ip, userAgent: req.headers["user-agent"] });
      reply.setCookie(ADMIN_COOKIE, r.token, { httpOnly: true, sameSite: "strict", secure: opts.secureCookies, path: "/", expires: r.expiresAt });
      await db.adminAuditLog.create({ data: { adminId: r.admin.id, action: "login", entity: "admin", entityId: String(r.admin.id), ip: req.ip } });
      return { id: r.admin.id, email: r.admin.email, name: r.admin.name, role: r.admin.role, permissions: ROLE_PERMISSIONS[r.admin.role] };
    },
  );

  app.post(`${P}/auth/logout`, async (req, reply) => {
    await aa.revoke(req.cookies[ADMIN_COOKIE]);
    reply.clearCookie(ADMIN_COOKIE, { path: "/" });
    return { ok: true };
  });

  app.get(`${P}/me`, { onRequest: aa.guard() }, async (req) => {
    const a = req.admin!;
    return { id: a.id, email: a.email, name: a.name, role: a.role, permissions: ROLE_PERMISSIONS[a.role] };
  });

  // ------------------------------------------------------------ dashboard
  app.get(`${P}/dashboard`, { onRequest: aa.guard() }, async () => {
    const t = now();
    const today = tehranDayStart(t);
    const weekStart = tehranDayStart(t, 6);
    const [users, newUsers, active, betsToday, payoutsToday, deposits, pendingW, open, balances, series] = await Promise.all([
      db.user.count(),
      db.user.count({ where: { createdAt: { gte: today } } }),
      db.user.count({ where: { lastLoginAt: { gte: new Date(t.getTime() - 86_400_000) } } }),
      db.bet.aggregate({ where: { placedAt: { gte: today } }, _count: true, _sum: { stake: true } }),
      db.bet.aggregate({ where: { settledAt: { gte: today } }, _sum: { payout: true } }),
      db.payment.aggregate({ where: { kind: "deposit", status: "succeeded", completedAt: { gte: today } }, _sum: { amount: true }, _count: true }),
      db.payment.aggregate({ where: { kind: "withdrawal", status: "pending" }, _sum: { amount: true }, _count: true }),
      db.bet.aggregate({ where: { status: "open" }, _sum: { stake: true, potentialWin: true }, _count: true }),
      db.wallet.aggregate({ _sum: { balance: true } }),
      db.$queryRaw<{ day: Date; stakes: bigint; payouts: bigint }[]>`
        SELECT d.day,
          COALESCE((SELECT SUM(stake) FROM "Bet" WHERE "placedAt" >= d.day AND "placedAt" < d.day + interval '1 day'), 0)::bigint AS stakes,
          COALESCE((SELECT SUM(payout) FROM "Bet" WHERE "settledAt" >= d.day AND "settledAt" < d.day + interval '1 day'), 0)::bigint AS payouts
        FROM generate_series(${weekStart}::timestamp, ${today}::timestamp, interval '1 day') AS d(day)
        ORDER BY d.day`,
    ]);
    const stakesToday = n(betsToday._sum.stake ?? 0n)!;
    const paidToday = n(payoutsToday._sum.payout ?? 0n)!;
    return {
      users: { total: users, newToday: newUsers, active24h: active },
      today: { bets: betsToday._count, stakes: stakesToday, payouts: paidToday, ggr: stakesToday - paidToday, deposits: n(deposits._sum.amount ?? 0n), depositCount: deposits._count },
      pendingWithdrawals: { count: pendingW._count, amount: n(pendingW._sum.amount ?? 0n) },
      open: { bets: open._count, stakes: n(open._sum.stake ?? 0n), liability: n(open._sum.potentialWin ?? 0n) },
      customerBalances: n(balances._sum.balance ?? 0n),
      series: series.map((s) => ({ day: new Date(s.day).toISOString(), stakes: Number(s.stakes), payouts: Number(s.payouts) })),
    };
  });

  // ------------------------------------------------------------ catalog
  app.get<{ Querystring: { status?: EventStatus; q?: string; hidden?: string; page?: string; pageSize?: string } }>(
    `${P}/events`,
    { onRequest: aa.guard("catalog"), schema: { querystring: { type: "object", properties: { status: { type: "string", enum: ["upcoming", "live", "finished", "cancelled"] }, q: { type: "string", maxLength: 100 }, hidden: { type: "string", enum: ["true", "false"] }, ...pageQs } } } },
    async (req) => {
      const { take, skip, page: pg, pageSize } = page(req.query);
      const q = req.query.q?.trim();
      const where: Prisma.EventWhereInput = {
        ...(req.query.status ? { status: req.query.status } : {}),
        ...(req.query.hidden ? { hidden: req.query.hidden === "true" } : {}),
        ...(q ? { OR: [{ homeTeam: { name: { contains: q, mode: "insensitive" } } }, { awayTeam: { name: { contains: q, mode: "insensitive" } } }, { league: { name: { contains: q, mode: "insensitive" } } }] } : {}),
      };
      const [total, rows] = await Promise.all([
        db.event.count({ where }),
        db.event.findMany({ where, include: { league: true, sport: true, homeTeam: true, awayTeam: true, _count: { select: { markets: true } } }, orderBy: [{ status: "desc" }, { startAt: "asc" }], take, skip }),
      ]);
      const exposure = await db.betSelection.groupBy({ by: ["eventId"], where: { eventId: { in: rows.map((r) => r.id) }, result: "pending" }, _count: true });
      return {
        total,
        page: pg,
        pageSize,
        items: rows.map((e) => ({
          id: e.id,
          name: `${e.homeTeam.name} - ${e.awayTeam.name}`,
          league: e.league.name,
          country: e.league.country,
          sport: e.sport.slug,
          startAt: e.startAt.toISOString(),
          status: e.status,
          hidden: e.hidden,
          suspended: e.suspended,
          markets: e._count.markets,
          openSelections: exposure.find((x) => x.eventId === e.id)?._count ?? 0,
          oddsSyncedAt: e.oddsSyncedAt?.toISOString() ?? null,
        })),
      };
    },
  );

  app.patch<{ Params: { id: string }; Body: { hidden?: boolean; suspended?: boolean } }>(
    `${P}/events/:id`,
    { onRequest: aa.guard("catalog"), schema: { params: idParams, body: { type: "object", minProperties: 1, additionalProperties: false, properties: { hidden: { type: "boolean" }, suspended: { type: "boolean" } } } } },
    async (req) => {
      const id = Number(req.params.id);
      const e = await db.event.update({ where: { id }, data: req.body }).catch(() => {
        throw new HttpError(404, "event_not_found");
      });
      await audit(db, req, "event.update", "event", id, req.body);
      return { id: e.id, hidden: e.hidden, suspended: e.suspended };
    },
  );

  app.get<{ Querystring: { q?: string; sport?: string; page?: string; pageSize?: string } }>(
    `${P}/leagues`,
    { onRequest: aa.guard("catalog"), schema: { querystring: { type: "object", properties: { q: { type: "string", maxLength: 100 }, sport: { type: "string", maxLength: 64 }, ...pageQs } } } },
    async (req) => {
      const { take, skip, page: pg, pageSize } = page(req.query);
      const q = req.query.q?.trim();
      const where: Prisma.LeagueWhereInput = {
        ...(req.query.sport ? { sport: { slug: req.query.sport } } : {}),
        ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { country: { contains: q, mode: "insensitive" } }] } : {}),
      };
      const [total, rows] = await Promise.all([
        db.league.count({ where }),
        db.league.findMany({ where, include: { sport: true, _count: { select: { events: true } } }, orderBy: [{ enabled: "desc" }, { name: "asc" }], take, skip }),
      ]);
      return {
        total,
        page: pg,
        pageSize,
        globalMarginPercent: opts.marginPercent,
        items: rows.map((l) => ({ id: l.id, name: l.name, country: l.country, sport: l.sport.slug, enabled: l.enabled, marginPercent: l.marginPercent == null ? null : Number(l.marginPercent), events: l._count.events })),
      };
    },
  );

  app.patch<{ Params: { id: string }; Body: { enabled?: boolean; marginPercent?: number | null } }>(
    `${P}/leagues/:id`,
    {
      onRequest: aa.guard("catalog"),
      schema: { params: idParams, body: { type: "object", minProperties: 1, additionalProperties: false, properties: { enabled: { type: "boolean" }, marginPercent: { anyOf: [{ type: "number", minimum: 0, maximum: 30 }, { type: "null" }] } } } },
    },
    async (req) => {
      const id = Number(req.params.id);
      const league = await db.$transaction(async (tx) => {
        const l = await tx.league.update({ where: { id }, data: req.body }).catch(() => {
          throw new HttpError(404, "league_not_found");
        });
        if (req.body.marginPercent !== undefined) {
          // Re-price this league's odds now (source odds are kept, so this is exact and reversible).
          const margin = l.marginPercent == null ? opts.marginPercent : Number(l.marginPercent);
          const outcomes = await tx.outcome.findMany({ where: { market: { event: { leagueId: id, status: { in: ["upcoming", "live"] } } } }, select: { id: true, sourceOdds: true, odds: true } });
          for (const o of outcomes) {
            const odds = applyMargin(Number(o.sourceOdds), margin);
            if (odds !== Number(o.odds)) {
              await tx.outcome.update({ where: { id: o.id }, data: { odds } });
              await tx.oddsHistory.create({ data: { outcomeId: o.id, sourceOdds: o.sourceOdds, odds } });
            }
          }
        }
        await audit(tx, req, "league.update", "league", id, req.body as Prisma.InputJsonValue);
        return l;
      });
      return { id: league.id, enabled: league.enabled, marginPercent: league.marginPercent == null ? null : Number(league.marginPercent) };
    },
  );

  app.get(`${P}/sports`, { onRequest: aa.guard("catalog") }, async () => {
    const rows = await db.sport.findMany({ orderBy: { sortOrder: "asc" }, include: { _count: { select: { events: true } } } });
    return rows.map((s) => ({ id: s.id, slug: s.slug, name: s.name, enabled: s.enabled, events: s._count.events }));
  });

  app.patch<{ Params: { id: string }; Body: { enabled: boolean } }>(
    `${P}/sports/:id`,
    { onRequest: aa.guard("catalog"), schema: { params: idParams, body: { type: "object", required: ["enabled"], additionalProperties: false, properties: { enabled: { type: "boolean" } } } } },
    async (req) => {
      const id = Number(req.params.id);
      const s = await db.sport.update({ where: { id }, data: { enabled: req.body.enabled } }).catch(() => {
        throw new HttpError(404, "sport_not_found");
      });
      await audit(db, req, "sport.update", "sport", id, req.body);
      return { id: s.id, enabled: s.enabled };
    },
  );

  // ------------------------------------------------------------ users
  app.get<{ Querystring: { q?: string; status?: "active" | "blocked"; page?: string; pageSize?: string } }>(
    `${P}/users`,
    { onRequest: aa.guard("users.read"), schema: { querystring: { type: "object", properties: { q: { type: "string", maxLength: 32 }, status: { type: "string", enum: ["active", "blocked"] }, ...pageQs } } } },
    async (req) => {
      const { take, skip, page: pg, pageSize } = page(req.query);
      const digits = (req.query.q ?? "").replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/\D/g, "").replace(/^0/, "");
      const where: Prisma.UserWhereInput = { ...(req.query.status ? { status: req.query.status } : {}), ...(digits ? { OR: [{ phone: { contains: digits } }, ...(digits.length < 9 ? [{ id: Number(digits) }] : [])] } : {}) };
      const [total, rows] = await Promise.all([
        db.user.count({ where }),
        db.user.findMany({ where, include: { wallet: true, _count: { select: { bets: true } } }, orderBy: { id: "desc" }, take, skip }),
      ]);
      return {
        total,
        page: pg,
        pageSize,
        items: rows.map((u) => ({ id: u.id, phone: u.phone, status: u.status, balance: n(u.wallet?.balance ?? 0n), bets: u._count.bets, createdAt: u.createdAt.toISOString(), lastLoginAt: u.lastLoginAt?.toISOString() ?? null })),
      };
    },
  );

  app.get<{ Params: { id: string } }>(`${P}/users/:id`, { onRequest: aa.guard("users.read"), schema: { params: idParams } }, async (req) => {
    const id = Number(req.params.id);
    const u = await db.user.findUnique({ where: { id }, include: { wallet: true } });
    if (!u) throw new HttpError(404, "user_not_found");
    const [ledger, stats, payments] = await Promise.all([
      u.wallet ? db.ledgerEntry.findMany({ where: { walletId: u.wallet.id }, orderBy: { id: "desc" }, take: 50 }) : [],
      db.bet.groupBy({ by: ["status"], where: { userId: id }, _count: true, _sum: { stake: true, payout: true } }),
      db.payment.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 20 }),
    ]);
    return {
      id: u.id,
      phone: u.phone,
      status: u.status,
      createdAt: u.createdAt.toISOString(),
      lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
      adultConfirmedAt: u.adultConfirmedAt.toISOString(),
      balance: n(u.wallet?.balance ?? 0n),
      betStats: stats.map((s) => ({ status: s.status, count: s._count, stakes: n(s._sum.stake ?? 0n), payouts: n(s._sum.payout ?? 0n) })),
      ledger: ledger.map((e) => ({ id: String(e.id), type: e.type, amount: n(e.amount), balanceAfter: n(e.balanceAfter), refType: e.refType, refId: e.refId, createdAt: e.createdAt.toISOString() })),
      payments: payments.map((p) => ({ id: p.id, kind: p.kind, amount: n(p.amount), status: p.status, createdAt: p.createdAt.toISOString() })),
    };
  });

  app.patch<{ Params: { id: string }; Body: { status: "active" | "blocked" } }>(
    `${P}/users/:id`,
    { onRequest: aa.guard("users.write"), schema: { params: idParams, body: { type: "object", required: ["status"], additionalProperties: false, properties: { status: { type: "string", enum: ["active", "blocked"] } } } } },
    async (req) => {
      const id = Number(req.params.id);
      const u = await db.$transaction(async (tx) => {
        const user = await tx.user.update({ where: { id }, data: { status: req.body.status } }).catch(() => {
          throw new HttpError(404, "user_not_found");
        });
        if (req.body.status === "blocked") await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: now() } });
        await audit(tx, req, "user.status", "user", id, req.body);
        return user;
      });
      return { id: u.id, status: u.status };
    },
  );

  app.post<{ Params: { id: string }; Body: { amount: number; reason: string } }>(
    `${P}/users/:id/adjust`,
    {
      onRequest: aa.guard("wallet.adjust"),
      schema: { params: idParams, body: { type: "object", required: ["amount", "reason"], additionalProperties: false, properties: { amount: { type: "integer", minimum: -1_000_000_000, maximum: 1_000_000_000 }, reason: { type: "string", minLength: 3, maxLength: 300 } } } },
    },
    async (req) => {
      const id = Number(req.params.id);
      if (req.body.amount === 0) throw new HttpError(400, "invalid_amount");
      const balance = await db.$transaction(async (tx) => {
        const w = await lockWallet(tx, id);
        const b = await post(tx, w.id, "adjust", BigInt(req.body.amount), { type: "admin", id: req.admin!.id });
        await audit(tx, req, "wallet.adjust", "user", id, req.body);
        return b;
      });
      return { balance: n(balance) };
    },
  );

  // ------------------------------------------------------------ bets
  app.get<{ Querystring: { status?: "open" | "won" | "lost" | "void" | "cashed_out"; userId?: string; page?: string; pageSize?: string } }>(
    `${P}/bets`,
    { onRequest: aa.guard("bets.read"), schema: { querystring: { type: "object", properties: { status: { type: "string", enum: ["open", "won", "lost", "void", "cashed_out"] }, userId: { type: "string", pattern: "^[0-9]+$" }, ...pageQs } } } },
    async (req) => {
      const { take, skip, page: pg, pageSize } = page(req.query);
      const where: Prisma.BetWhereInput = { ...(req.query.status ? { status: req.query.status } : {}), ...(req.query.userId ? { userId: Number(req.query.userId) } : {}) };
      const [total, rows] = await Promise.all([
        db.bet.count({ where }),
        db.bet.findMany({ where, include: { selections: { orderBy: { id: "asc" } }, user: { select: { phone: true } } }, orderBy: { placedAt: "desc" }, take, skip }),
      ]);
      return { total, page: pg, pageSize, items: rows.map((b) => ({ ...betDto(b), userId: b.userId, phone: b.user.phone })) };
    },
  );

  app.post<{ Params: { id: string }; Body: { reason: string } }>(
    `${P}/bets/:id/void`,
    { onRequest: aa.guard("bets.void"), schema: { params: idParams, body: { type: "object", required: ["reason"], properties: { reason: { type: "string", minLength: 3, maxLength: 300 } } } } },
    async (req) => {
      const id = Number(req.params.id);
      const r = await db.$transaction(async (tx) => {
        const bet = await tx.bet.findUnique({ where: { id } });
        if (!bet) throw new HttpError(404, "bet_not_found");
        const claimed = await tx.bet.updateMany({ where: { id, status: "open" }, data: { status: "void", payout: bet.stake, settledAt: now() } });
        if (claimed.count !== 1) throw new HttpError(409, "bet_not_open");
        await tx.betSelection.updateMany({ where: { betId: id, result: "pending" }, data: { result: "void" } });
        const w = await lockWallet(tx, bet.userId);
        await post(tx, w.id, "bet_refund", bet.stake, { type: "bet", id });
        await audit(tx, req, "bet.void", "bet", id, req.body);
        return { id, status: "void" as const, refunded: n(bet.stake), userId: bet.userId, stake: bet.stake };
      });
      await opts.notifier?.notify(r.userId, messages.betSettled(id, "void", r.stake));
      return { id: r.id, status: r.status, refunded: r.refunded };
    },
  );

  // ------------------------------------------------------------ finance
  app.get<{ Querystring: { kind?: "deposit" | "withdrawal"; status?: "pending" | "succeeded" | "failed" | "cancelled"; page?: string; pageSize?: string } }>(
    `${P}/payments`,
    { onRequest: aa.guard("finance"), schema: { querystring: { type: "object", properties: { kind: { type: "string", enum: ["deposit", "withdrawal"] }, status: { type: "string", enum: ["pending", "succeeded", "failed", "cancelled"] }, ...pageQs } } } },
    async (req) => {
      const { take, skip, page: pg, pageSize } = page(req.query);
      const where: Prisma.PaymentWhereInput = { ...(req.query.kind ? { kind: req.query.kind } : {}), ...(req.query.status ? { status: req.query.status } : {}) };
      const [total, rows] = await Promise.all([
        db.payment.count({ where }),
        db.payment.findMany({ where, include: { user: { select: { phone: true, status: true } } }, orderBy: { createdAt: req.query.status === "pending" ? "asc" : "desc" }, take, skip }),
      ]);
      return {
        total,
        page: pg,
        pageSize,
        items: rows.map((p) => ({
          id: p.id,
          kind: p.kind,
          userId: p.userId,
          phone: p.user.phone,
          userStatus: p.user.status,
          amount: n(p.amount),
          status: p.status,
          gateway: p.gateway,
          gatewayRef: p.gatewayRef,
          iban: p.iban,
          reviewNote: p.reviewNote,
          createdAt: p.createdAt.toISOString(),
          completedAt: p.completedAt?.toISOString() ?? null,
        })),
      };
    },
  );

  app.post<{ Params: { id: string }; Body: { reference: string } }>(
    `${P}/withdrawals/:id/approve`,
    { onRequest: aa.guard("finance"), schema: { params: uuidParams, body: { type: "object", required: ["reference"], properties: { reference: { type: "string", minLength: 3, maxLength: 100 } } } } },
    async (req) => {
      const p = await db.$transaction(async (tx) => {
        // The amount was already held from the wallet when the user requested it.
        const claimed = await tx.payment.updateMany({
          where: { id: req.params.id, kind: "withdrawal", status: "pending" },
          data: { status: "succeeded", gatewayRef: req.body.reference, reviewedById: req.admin!.id, completedAt: now() },
        });
        if (claimed.count !== 1) throw new HttpError(409, "withdrawal_not_pending");
        await audit(tx, req, "withdrawal.approve", "payment", req.params.id, req.body);
        return tx.payment.findUniqueOrThrow({ where: { id: req.params.id } });
      });
      await opts.notifier?.notify(p.userId, messages.withdrawal(true, p.amount));
      return { id: p.id, status: "succeeded" };
    },
  );

  app.post<{ Params: { id: string }; Body: { reason: string } }>(
    `${P}/withdrawals/:id/reject`,
    { onRequest: aa.guard("finance"), schema: { params: uuidParams, body: { type: "object", required: ["reason"], properties: { reason: { type: "string", minLength: 3, maxLength: 300 } } } } },
    async (req) => {
      const p = await db.$transaction(async (tx) => {
        const p = await tx.payment.findFirst({ where: { id: req.params.id, kind: "withdrawal" } });
        if (!p) throw new HttpError(404, "payment_not_found");
        const claimed = await tx.payment.updateMany({
          where: { id: p.id, status: "pending" },
          data: { status: "failed", reviewNote: req.body.reason, reviewedById: req.admin!.id, completedAt: now() },
        });
        if (claimed.count !== 1) throw new HttpError(409, "withdrawal_not_pending");
        const w = await lockWallet(tx, p.userId);
        await post(tx, w.id, "withdraw_release", p.amount, { type: "payment", id: p.id });
        await audit(tx, req, "withdrawal.reject", "payment", p.id, req.body);
        return p;
      });
      await opts.notifier?.notify(p.userId, messages.withdrawal(false, p.amount, req.body.reason));
      return { id: p.id, status: "failed", released: n(p.amount) };
    },
  );

  // ------------------------------------------------------------ content (CMS)
  type BannerBody = { title?: string; subtitle?: string | null; tag?: string | null; ctaText?: string | null; linkUrl?: string | null; imageUrl?: string | null; sort?: number; active?: boolean; startsAt?: string | null; endsAt?: string | null };
  const str = (max: number) => ({ anyOf: [{ type: "string", maxLength: max }, { type: "null" }] });
  const bannerProps = {
    title: { type: "string", minLength: 1, maxLength: 120 },
    subtitle: str(240),
    tag: str(40),
    ctaText: str(40),
    // Only site-relative links or https links: no javascript: URLs.
    linkUrl: { anyOf: [{ type: "string", maxLength: 300, pattern: "^(/[^/]|https://)" }, { type: "null" }] },
    imageUrl: { anyOf: [{ type: "string", maxLength: 300, pattern: "^/media/[A-Za-z0-9-]+\\.(jpg|png|webp)$" }, { type: "null" }] },
    sort: { type: "integer", minimum: 0, maximum: 1000 },
    active: { type: "boolean" },
    startsAt: { anyOf: [{ type: "string", format: "date-time" }, { type: "null" }] },
    endsAt: { anyOf: [{ type: "string", format: "date-time" }, { type: "null" }] },
  };
  const bannerData = (b: BannerBody) => ({
    ...b,
    startsAt: b.startsAt === undefined ? undefined : b.startsAt ? new Date(b.startsAt) : null,
    endsAt: b.endsAt === undefined ? undefined : b.endsAt ? new Date(b.endsAt) : null,
  });
  const bannerDto = (b: Prisma.BannerGetPayload<object>) => ({ ...b, startsAt: b.startsAt?.toISOString() ?? null, endsAt: b.endsAt?.toISOString() ?? null, createdAt: b.createdAt.toISOString(), updatedAt: b.updatedAt.toISOString() });

  app.get(`${P}/banners`, { onRequest: aa.guard("content") }, async () => (await db.banner.findMany({ orderBy: [{ sort: "asc" }, { id: "desc" }] })).map(bannerDto));

  // Promotions share the banner validation rules (safe links, local images only, schedule).
  type PromoBody = { title?: string; tag?: string | null; description?: string; terms?: string | null; imageUrl?: string | null; ctaText?: string | null; linkUrl?: string | null; sort?: number; active?: boolean; startsAt?: string | null; endsAt?: string | null };
  const promoProps = {
    title: bannerProps.title,
    tag: bannerProps.tag,
    description: { type: "string", minLength: 1, maxLength: 1000 },
    terms: str(3000),
    imageUrl: bannerProps.imageUrl,
    ctaText: bannerProps.ctaText,
    linkUrl: bannerProps.linkUrl,
    sort: bannerProps.sort,
    active: bannerProps.active,
    startsAt: bannerProps.startsAt,
    endsAt: bannerProps.endsAt,
  };
  const promoDto = (p: Prisma.PromotionGetPayload<object>) => ({ ...p, startsAt: p.startsAt?.toISOString() ?? null, endsAt: p.endsAt?.toISOString() ?? null, createdAt: p.createdAt.toISOString(), updatedAt: p.updatedAt.toISOString() });

  app.get(`${P}/promotions`, { onRequest: aa.guard("content") }, async () => (await db.promotion.findMany({ orderBy: [{ sort: "asc" }, { id: "desc" }] })).map(promoDto));

  app.post<{ Body: PromoBody & { title: string; description: string } }>(
    `${P}/promotions`,
    { onRequest: aa.guard("content"), schema: { body: { type: "object", required: ["title", "description"], additionalProperties: false, properties: promoProps } } },
    async (req, reply) => {
      const p = await db.promotion.create({ data: bannerData(req.body) as Prisma.PromotionCreateInput });
      await audit(db, req, "promotion.create", "promotion", p.id, { title: p.title });
      reply.code(201);
      return promoDto(p);
    },
  );

  app.patch<{ Params: { id: string }; Body: PromoBody }>(
    `${P}/promotions/:id`,
    { onRequest: aa.guard("content"), schema: { params: idParams, body: { type: "object", minProperties: 1, additionalProperties: false, properties: promoProps } } },
    async (req) => {
      const id = Number(req.params.id);
      const p = await db.promotion.update({ where: { id }, data: bannerData(req.body) }).catch(() => {
        throw new HttpError(404, "promotion_not_found");
      });
      await audit(db, req, "promotion.update", "promotion", id, req.body as Prisma.InputJsonValue);
      return promoDto(p);
    },
  );

  app.delete<{ Params: { id: string } }>(`${P}/promotions/:id`, { onRequest: aa.guard("content"), schema: { params: idParams } }, async (req) => {
    const id = Number(req.params.id);
    await db.promotion.delete({ where: { id } }).catch(() => {
      throw new HttpError(404, "promotion_not_found");
    });
    await audit(db, req, "promotion.delete", "promotion", id);
    return { ok: true };
  });

  app.post<{ Body: BannerBody & { title: string } }>(
    `${P}/banners`,
    { onRequest: aa.guard("content"), schema: { body: { type: "object", required: ["title"], additionalProperties: false, properties: bannerProps } } },
    async (req, reply) => {
      const b = await db.banner.create({ data: bannerData(req.body) as Prisma.BannerCreateInput });
      await audit(db, req, "banner.create", "banner", b.id, req.body as Prisma.InputJsonValue);
      reply.code(201);
      return bannerDto(b);
    },
  );

  app.patch<{ Params: { id: string }; Body: BannerBody }>(
    `${P}/banners/:id`,
    { onRequest: aa.guard("content"), schema: { params: idParams, body: { type: "object", minProperties: 1, additionalProperties: false, properties: bannerProps } } },
    async (req) => {
      const id = Number(req.params.id);
      const b = await db.banner.update({ where: { id }, data: bannerData(req.body) }).catch(() => {
        throw new HttpError(404, "banner_not_found");
      });
      await audit(db, req, "banner.update", "banner", id, req.body as Prisma.InputJsonValue);
      return bannerDto(b);
    },
  );

  app.delete<{ Params: { id: string } }>(`${P}/banners/:id`, { onRequest: aa.guard("content"), schema: { params: idParams } }, async (req) => {
    const id = Number(req.params.id);
    await db.banner.delete({ where: { id } }).catch(() => {
      throw new HttpError(404, "banner_not_found");
    });
    await audit(db, req, "banner.delete", "banner", id);
    return { ok: true };
  });

  app.get(`${P}/media`, { onRequest: aa.guard("content") }, async () =>
    (await db.media.findMany({ orderBy: { createdAt: "desc" }, take: 60 })).map((m) => ({ id: m.id, fileName: m.fileName, url: m.url, mime: m.mime, size: m.size, createdAt: m.createdAt.toISOString() })),
  );

  app.post(`${P}/media`, { onRequest: aa.guard("content") }, async (req, reply) => {
    const file = await req.file({ limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });
    if (!file) throw new HttpError(400, "file_required");
    const buf = await file.toBuffer().catch(() => {
      throw new HttpError(413, "file_too_large", { max: MAX_UPLOAD_BYTES });
    });
    if (file.file.truncated) throw new HttpError(413, "file_too_large", { max: MAX_UPLOAD_BYTES });
    const kind = sniffImage(buf);
    if (!kind) throw new HttpError(415, "unsupported_image", { allowed: ["jpg", "png", "webp"] });
    const id = randomUUID();
    const name = `${id}.${kind.ext}`;
    await mkdir(opts.uploadDir, { recursive: true });
    await writeFile(join(opts.uploadDir, name), buf, { flag: "wx" });
    const m = await db.media.create({ data: { id, fileName: file.filename.slice(0, 200), url: `/media/${name}`, mime: kind.mime, size: buf.length, uploadedById: req.admin!.id } });
    await audit(db, req, "media.upload", "media", m.id, { fileName: m.fileName, size: m.size, mime: m.mime });
    reply.code(201);
    return { id: m.id, url: m.url, mime: m.mime, size: m.size, fileName: m.fileName };
  });

  // ------------------------------------------------------------ activity & operations
  app.get<{ Querystring: { entity?: string; page?: string; pageSize?: string } }>(
    `${P}/audit`,
    { onRequest: aa.guard("audit"), schema: { querystring: { type: "object", properties: { entity: { type: "string", maxLength: 40 }, ...pageQs } } } },
    async (req) => {
      const { take, skip, page: pg, pageSize } = page(req.query);
      const where = req.query.entity ? { entity: req.query.entity } : {};
      const [total, rows] = await Promise.all([db.adminAuditLog.count({ where }), db.adminAuditLog.findMany({ where, include: { admin: { select: { email: true, name: true } } }, orderBy: { id: "desc" }, take, skip })]);
      return { total, page: pg, pageSize, items: rows.map((r) => ({ id: String(r.id), admin: r.admin.name, email: r.admin.email, action: r.action, entity: r.entity, entityId: r.entityId, payload: r.payload, ip: r.ip, createdAt: r.createdAt.toISOString() })) };
    },
  );

  app.get(`${P}/sync/runs`, { onRequest: aa.guard("sync") }, async () =>
    (await db.syncRun.findMany({ orderBy: { id: "desc" }, take: 50 })).map((r) => ({ ...r, startedAt: r.startedAt.toISOString(), finishedAt: r.finishedAt?.toISOString() ?? null })),
  );

  app.post<{ Body: { sport?: string; oddsEvents?: number; resultScores?: number } }>(
    `${P}/sync/run`,
    {
      onRequest: aa.guard("sync"),
      schema: { body: { type: "object", properties: { sport: { type: "string", maxLength: 64 }, oddsEvents: { type: "integer", minimum: 0, maximum: 20 }, resultScores: { type: "integer", minimum: 0, maximum: 20 } } } },
    },
    async (req) => {
      const sync = new SyncService(db, opts.feed(), { marginPercent: opts.marginPercent });
      const sport = req.body?.sport ?? "soccer";
      const feedCall = <T>(p: Promise<T>) => p.catch((e: Error) => {
        // Network / provider problems are not server bugs: tell the admin clearly (the SyncRun row keeps the details).
        throw e instanceof HttpError ? e : new HttpError(502, "feed_unavailable", { detail: String(e.message).slice(0, 200) });
      });
      const events = await feedCall(sync.syncEvents(sport));
      const results = await feedCall(sync.syncResults(sport, req.body?.resultScores ?? 3));
      const targets = await sync.pickOddsTargets(req.body?.oddsEvents ?? 3);
      const odds = await feedCall(sync.syncOdds(targets));
      const requests = events.requests + results.requests + odds.requests;
      await audit(db, req, "sync.run", "sync", null, { sport, events: events.items, results: results.items, odds: odds.items, requests });
      return { events: events.items, results: results.items, oddsEvents: targets.length, outcomes: odds.items, requests };
    },
  );

  app.post(`${P}/settlement/run`, { onRequest: aa.guard("sync") }, async (req) => {
    const r = await new SettlementService(db, opts.feed(), now, opts.notifier).settleDue().catch((e: Error) => {
      throw new HttpError(502, "feed_unavailable", { detail: String(e.message).slice(0, 200) });
    });
    await audit(db, req, "settlement.run", "settlement", null, r);
    return r;
  });
}
