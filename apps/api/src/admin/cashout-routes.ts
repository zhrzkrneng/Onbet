import type { FastifyInstance } from "fastify";
import type { CashoutService } from "../cashout/service.js";
import type { Db } from "../db.js";
import { audit, type AdminAuthService } from "./auth.js";

/** Cash-out switch and margin (permission: catalog, like league margins). */
export async function adminCashoutRoutes(app: FastifyInstance, opts: { db: Db; adminAuth: AdminAuthService; cashout: CashoutService }) {
  const { db, adminAuth: aa, cashout } = opts;
  const P = "/admin/v1";

  app.get(`${P}/settings/cashout`, { onRequest: aa.guard("catalog") }, async () => {
    const [settings, today] = await Promise.all([
      cashout.settings(),
      db.bet.aggregate({ where: { status: "cashed_out", settledAt: { gte: new Date(Date.now() - 86_400_000) } }, _count: true, _sum: { payout: true, stake: true } }),
    ]);
    return { ...settings, last24h: { count: today._count, paid: Number(today._sum.payout ?? 0n), stakes: Number(today._sum.stake ?? 0n) } };
  });

  app.patch<{ Body: { enabled?: boolean; marginPercent?: number } }>(
    `${P}/settings/cashout`,
    {
      onRequest: aa.guard("catalog"),
      schema: { body: { type: "object", additionalProperties: false, minProperties: 1, properties: { enabled: { type: "boolean" }, marginPercent: { type: "number", minimum: 0, maximum: 30 } } } },
    },
    async (req) => {
      const next = await cashout.saveSettings(req.body);
      await audit(db, req, "cashout.settings", "setting", "cashout", { ...next });
      return next;
    },
  );
}
