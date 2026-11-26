import type { LedgerType, Prisma } from "@prisma/client";
import type { Db } from "../db.js";
import { HttpError } from "../http.js";
import type { ResponsibleGamblingService } from "../rg/service.js";

type Tx = Prisma.TransactionClient;

/** Locks the user's wallet row for the rest of the transaction. */
export async function lockWallet(tx: Tx, userId: number): Promise<{ id: number; balance: bigint }> {
  const rows = await tx.$queryRaw<{ id: number; balance: bigint }[]>`SELECT id, balance FROM "Wallet" WHERE "userId" = ${userId} FOR UPDATE`;
  const w = rows[0];
  if (!w) throw new HttpError(404, "wallet_not_found");
  return { id: w.id, balance: BigInt(w.balance) };
}

/** Applies a signed amount to a (locked) wallet and writes the ledger row. Never lets the balance go negative. */
export async function post(tx: Tx, walletId: number, type: LedgerType, amount: bigint, ref?: { type: string; id: string | number }): Promise<bigint> {
  const w = await tx.wallet.update({ where: { id: walletId }, data: { balance: { increment: amount } } });
  if (w.balance < 0n) throw new HttpError(402, "insufficient_balance");
  await tx.ledgerEntry.create({ data: { walletId, type, amount, balanceAfter: w.balance, refType: ref?.type, refId: ref ? String(ref.id) : undefined } });
  return w.balance;
}

/** Iranian IBAN (شبا): IR + 24 digits with a valid ISO 13616 mod-97 checksum. */
export function normalizeIban(input: string): string | null {
  const s = String(input ?? "")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[\s-]/g, "")
    .toUpperCase();
  const iban = s.startsWith("IR") ? s : `IR${s}`;
  if (!/^IR\d{24}$/.test(iban)) return null;
  const rearranged = iban.slice(4) + "1827" + iban.slice(2, 4); // I=18, R=27
  let rem = 0;
  for (const ch of rearranged) rem = (rem * 10 + Number(ch)) % 97;
  return rem === 1 ? iban : null;
}

export interface WalletOptions {
  sandbox: boolean;
  minDeposit: number;
  minWithdrawal: number;
  /** Withdrawals need a verified KYC profile (default true). */
  requireKyc?: boolean;
}

export class WalletService {
  constructor(
    private readonly db: Db,
    private readonly opts: WalletOptions,
    private readonly rg?: ResponsibleGamblingService,
  ) {}

  async summary(userId: number, limit = 30) {
    const wallet = await this.db.wallet.findUnique({ where: { userId } });
    if (!wallet) throw new HttpError(404, "wallet_not_found");
    const [entries, pendingWithdrawals] = await Promise.all([
      this.db.ledgerEntry.findMany({ where: { walletId: wallet.id }, orderBy: { id: "desc" }, take: limit }),
      this.db.payment.aggregate({ where: { userId, kind: "withdrawal", status: "pending" }, _sum: { amount: true } }),
    ]);
    return { wallet, entries, pendingWithdrawal: pendingWithdrawals._sum.amount ?? 0n };
  }

  /** A payment, only if it belongs to the user. */
  getPayment(userId: number, id: string) {
    return this.db.payment.findFirst({ where: { id, userId } });
  }

  async createDeposit(userId: number, amount: number) {
    if (!this.opts.sandbox) throw new HttpError(503, "payment_gateway_unavailable");
    if (!Number.isSafeInteger(amount) || amount < this.opts.minDeposit) throw new HttpError(400, "invalid_amount", { min: this.opts.minDeposit });
    return this.db.$transaction(async (tx) => {
      // Serialize with other money movements of this user so limits cannot be raced.
      await lockWallet(tx, userId);
      await this.rg?.assertAllowed(tx, userId, "deposit", BigInt(amount));
      return tx.payment.create({ data: { userId, kind: "deposit", amount: BigInt(amount), gateway: "sandbox" } });
    });
  }

  /** Sandbox gateway callback. Idempotent: a payment is credited at most once. */
  async completeSandboxDeposit(userId: number, paymentId: string, success: boolean) {
    if (!this.opts.sandbox) throw new HttpError(503, "payment_gateway_unavailable");
    return this.db.$transaction(async (tx) => {
      const p = await tx.payment.findFirst({ where: { id: paymentId, userId, kind: "deposit", gateway: "sandbox" } });
      if (!p) throw new HttpError(404, "payment_not_found");
      const claimed = await tx.payment.updateMany({
        where: { id: p.id, status: "pending" },
        data: { status: success ? "succeeded" : "cancelled", completedAt: new Date(), gatewayRef: success ? `SBX-${Date.now()}` : null },
      });
      if (claimed.count === 1 && success) {
        const w = await lockWallet(tx, userId);
        await post(tx, w.id, "deposit", p.amount, { type: "payment", id: p.id });
      }
      return tx.payment.findUniqueOrThrow({ where: { id: p.id } });
    });
  }

  async requestWithdrawal(userId: number, amount: number, ibanInput: string) {
    const iban = normalizeIban(ibanInput);
    if (!iban) throw new HttpError(400, "invalid_iban");
    if (!Number.isSafeInteger(amount) || amount < this.opts.minWithdrawal) throw new HttpError(400, "invalid_amount", { min: this.opts.minWithdrawal });
    if (this.opts.requireKyc !== false) {
      const kyc = await this.db.kycProfile.findUnique({ where: { userId }, select: { status: true } });
      if (kyc?.status !== "verified") throw new HttpError(403, "kyc_required", { status: kyc?.status ?? "none" });
    }
    return this.db.$transaction(async (tx) => {
      const w = await lockWallet(tx, userId);
      if (w.balance < BigInt(amount)) throw new HttpError(402, "insufficient_balance", { balance: Number(w.balance) });
      const p = await tx.payment.create({ data: { userId, kind: "withdrawal", amount: BigInt(amount), gateway: "bank_transfer", iban } });
      await post(tx, w.id, "withdraw_hold", -BigInt(amount), { type: "payment", id: p.id });
      return p;
    });
  }
}
