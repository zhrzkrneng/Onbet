import type { FastifyInstance } from "fastify";
import type { Payment } from "@prisma/client";
import type { AuthService } from "../auth/service.js";
import { n } from "../http.js";
import type { WalletService } from "../wallet/service.js";
import { requireUser } from "./auth.js";

export interface WalletRoutesOptions {
  auth: AuthService;
  wallet: WalletService;
}

const paymentDto = (p: Payment) => ({
  id: p.id,
  kind: p.kind,
  amount: n(p.amount),
  status: p.status,
  gateway: p.gateway,
  iban: p.iban ? `${p.iban.slice(0, 6)}…${p.iban.slice(-4)}` : null,
  createdAt: p.createdAt.toISOString(),
  completedAt: p.completedAt?.toISOString() ?? null,
});

export async function walletRoutes(app: FastifyInstance, opts: WalletRoutesOptions) {
  const { wallet } = opts;
  app.addHook("onRequest", requireUser(opts.auth));

  app.get("/v1/wallet", async (req) => {
    const s = await wallet.summary(req.user!.id);
    return {
      balance: n(s.wallet.balance),
      currency: s.wallet.currency,
      pendingWithdrawal: n(s.pendingWithdrawal),
      entries: s.entries.map((e) => ({ id: String(e.id), type: e.type, amount: n(e.amount), balanceAfter: n(e.balanceAfter), refType: e.refType, refId: e.refId, createdAt: e.createdAt.toISOString() })),
    };
  });

  app.post<{ Body: { amount: number } }>(
    "/v1/wallet/deposits",
    { schema: { body: { type: "object", required: ["amount"], properties: { amount: { type: "integer", minimum: 1 } } } } },
    async (req) => {
      const p = await wallet.createDeposit(req.user!.id, req.body.amount);
      return { ...paymentDto(p), payUrl: `/pay/sandbox/${p.id}` };
    },
  );

  app.get<{ Params: { id: string } }>(
    "/v1/payments/:id",
    { schema: { params: { type: "object", properties: { id: { type: "string", format: "uuid" } }, required: ["id"] } } },
    async (req, reply) => {
      const p = await wallet.getPayment(req.user!.id, req.params.id);
      if (!p) return reply.code(404).send({ error: "payment_not_found" });
      return paymentDto(p);
    },
  );

  app.post<{ Params: { id: string }; Body: { result: "success" | "cancel" } }>(
    "/v1/payments/:id/sandbox",
    {
      schema: {
        params: { type: "object", properties: { id: { type: "string", format: "uuid" } }, required: ["id"] },
        body: { type: "object", required: ["result"], properties: { result: { type: "string", enum: ["success", "cancel"] } } },
      },
    },
    async (req) => paymentDto(await wallet.completeSandboxDeposit(req.user!.id, req.params.id, req.body.result === "success")),
  );

  app.post<{ Body: { amount: number; iban: string } }>(
    "/v1/wallet/withdrawals",
    {
      schema: {
        body: { type: "object", required: ["amount", "iban"], properties: { amount: { type: "integer", minimum: 1 }, iban: { type: "string", maxLength: 40 } } },
      },
    },
    async (req) => paymentDto(await wallet.requestWithdrawal(req.user!.id, req.body.amount, req.body.iban)),
  );
}
