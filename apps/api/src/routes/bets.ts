import type { FastifyInstance } from "fastify";
import type { AuthService } from "../auth/service.js";
import type { BetService, BetWithSelections } from "../bets/service.js";
import { n } from "../http.js";
import { requireUser } from "./auth.js";
import type { CashoutService } from "../cashout/service.js";

export const betDto = (b: BetWithSelections) => ({
  id: b.id,
  type: b.type,
  stake: n(b.stake),
  totalOdds: Number(b.totalOdds),
  potentialWin: n(b.potentialWin),
  status: b.status,
  payout: n(b.payout),
  placedAt: b.placedAt.toISOString(),
  settledAt: b.settledAt?.toISOString() ?? null,
  selections: b.selections.map((s) => ({ id: s.id, outcomeId: s.outcomeId, eventId: s.eventId, odds: Number(s.odds), result: s.result, eventName: s.eventName, marketName: s.marketName, pick: s.pick })),
});

export async function betRoutes(app: FastifyInstance, opts: { auth: AuthService; bets: BetService; cashout: CashoutService }) {
  app.addHook("onRequest", requireUser(opts.auth));

  app.post<{ Body: { type: "single" | "multi"; stake: number; selections: { outcomeId: number; odds: number }[]; acceptOddsChanges?: boolean; idempotencyKey?: string } }>(
    "/v1/bets",
    {
      schema: {
        body: {
          type: "object",
          required: ["type", "stake", "selections"],
          properties: {
            type: { type: "string", enum: ["single", "multi"] },
            stake: { type: "integer", minimum: 1 },
            acceptOddsChanges: { type: "boolean" },
            idempotencyKey: { type: "string", maxLength: 64 },
            selections: {
              type: "array",
              minItems: 1,
              maxItems: 20,
              items: { type: "object", required: ["outcomeId", "odds"], properties: { outcomeId: { type: "integer" }, odds: { type: "number", minimum: 1 } } },
            },
          },
        },
      },
    },
    async (req, reply) => {
      const r = await opts.bets.place(req.user!.id, req.body);
      reply.code(r.replayed ? 200 : 201);
      return { replayed: r.replayed, bets: r.bets.map(betDto) };
    },
  );

  app.get<{ Querystring: { status?: "open" | "settled" } }>(
    "/v1/bets",
    { schema: { querystring: { type: "object", properties: { status: { type: "string", enum: ["open", "settled"] } } } } },
    async (req) => {
      const list = await opts.bets.list(req.user!.id, req.query.status ?? "open");
      const quotes = req.query.status === "settled" ? new Map() : await opts.cashout.quotes(list);
      return list.map((b) => ({ ...betDto(b), cashout: quotes.get(b.id) ?? null }));
    },
  );

  const idParams = { type: "object", required: ["id"], properties: { id: { type: "string", pattern: "^[0-9]{1,10}$" } } } as const;

  app.get<{ Params: { id: string } }>("/v1/bets/:id/cashout", { schema: { params: idParams } }, async (req) => opts.cashout.quote(req.user!.id, Number(req.params.id)));

  app.post<{ Params: { id: string }; Body: { amount: number } }>(
    "/v1/bets/:id/cashout",
    { schema: { params: idParams, body: { type: "object", required: ["amount"], additionalProperties: false, properties: { amount: { type: "integer", minimum: 1 } } } } },
    async (req) => {
      const r = await opts.cashout.cashOut(req.user!.id, Number(req.params.id), req.body.amount);
      return { amount: r.amount, balance: n(r.balance) };
    },
  );
}
