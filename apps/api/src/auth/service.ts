import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import type { User } from "@prisma/client";
import type { Db } from "../db.js";
import { HttpError } from "../http.js";
import { normalizeIranMobile } from "./phone.js";
import type { SmsSender } from "./sms.js";

export const OTP_TTL_SECONDS = 120;
export const OTP_RESEND_SECONDS = 60;
export const OTP_MAX_PER_HOUR = 5;
export const OTP_MAX_PER_IP_HOUR = 20;
export const OTP_MAX_ATTEMPTS = 5;
const HOUR = 3_600_000;

export interface AuthOptions {
  otpSecret: string;
  otpDevEcho: boolean;
  sessionDays: number;
  now?: () => Date;
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export class AuthService {
  private readonly now: () => Date;

  constructor(
    private readonly db: Db,
    private readonly sms: SmsSender,
    private readonly opts: AuthOptions,
  ) {
    this.now = opts.now ?? (() => new Date());
  }

  private hashCode(phone: string, code: string): string {
    return createHmac("sha256", this.opts.otpSecret).update(`${phone}:${code}`).digest("hex");
  }

  async requestOtp(rawPhone: string, ip?: string): Promise<{ phone: string; expiresIn: number; devCode?: string }> {
    const phone = normalizeIranMobile(rawPhone);
    if (!phone) throw new HttpError(400, "invalid_phone");
    const now = this.now();
    const hourAgo = new Date(now.getTime() - HOUR);

    const last = await this.db.otpCode.findFirst({ where: { phone }, orderBy: { createdAt: "desc" } });
    if (last) {
      const wait = OTP_RESEND_SECONDS - Math.floor((now.getTime() - last.createdAt.getTime()) / 1000);
      if (wait > 0) throw new HttpError(429, "otp_too_soon", { retryAfter: wait });
    }
    if ((await this.db.otpCode.count({ where: { phone, createdAt: { gte: hourAgo } } })) >= OTP_MAX_PER_HOUR) {
      throw new HttpError(429, "otp_hourly_limit");
    }
    if (ip && (await this.db.otpCode.count({ where: { ip, createdAt: { gte: hourAgo } } })) >= OTP_MAX_PER_IP_HOUR) {
      throw new HttpError(429, "otp_ip_limit");
    }

    const code = String(randomInt(0, 100_000)).padStart(5, "0");
    await this.db.otpCode.create({
      // createdAt from the same clock as the rate-limit checks (not the DB default).
      data: { phone, ip, codeHash: this.hashCode(phone, code), createdAt: now, expiresAt: new Date(now.getTime() + OTP_TTL_SECONDS * 1000) },
    });
    await this.sms.sendOtp(phone, code);
    return { phone, expiresIn: OTP_TTL_SECONDS, ...(this.opts.otpDevEcho ? { devCode: code } : {}) };
  }

  /**
   * Checks the code and returns the user (creating it on first login).
   * New users must accept the terms and confirm they are 18+.
   */
  async verifyOtp(input: { phone: string; code: string; acceptTerms?: boolean; confirmAdult?: boolean }): Promise<{ user: User; isNew: boolean }> {
    const phone = normalizeIranMobile(input.phone);
    if (!phone) throw new HttpError(400, "invalid_phone");
    const code = String(input.code ?? "").trim();
    const now = this.now();

    const otp = await this.db.otpCode.findFirst({
      where: { phone, consumedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: "desc" },
    });
    if (!otp) throw new HttpError(400, "otp_expired");
    if (otp.attempts >= OTP_MAX_ATTEMPTS) throw new HttpError(429, "otp_attempts_exceeded");

    const a = Buffer.from(otp.codeHash, "hex");
    const b = Buffer.from(this.hashCode(phone, code), "hex");
    if (!/^\d{5}$/.test(code) || a.length !== b.length || !timingSafeEqual(a, b)) {
      await this.db.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
      throw new HttpError(400, "invalid_code", { attemptsLeft: Math.max(0, OTP_MAX_ATTEMPTS - otp.attempts - 1) });
    }

    const existing = await this.db.user.findUnique({ where: { phone } });
    if (existing) {
      if (existing.status !== "active") throw new HttpError(403, "account_blocked");
      await this.db.otpCode.update({ where: { id: otp.id }, data: { consumedAt: now } });
      const user = await this.db.user.update({ where: { id: existing.id }, data: { lastLoginAt: now } });
      return { user, isNew: false };
    }
    // Do not consume the code yet, so the client can resend with the checkboxes ticked.
    if (input.acceptTerms !== true || input.confirmAdult !== true) throw new HttpError(400, "terms_required");

    const user = await this.db.$transaction(async (tx) => {
      await tx.otpCode.update({ where: { id: otp.id }, data: { consumedAt: now } });
      return tx.user.create({
        data: { phone, termsAcceptedAt: now, adultConfirmedAt: now, lastLoginAt: now, wallet: { create: {} } },
      });
    });
    return { user, isNew: true };
  }

  /** Creates a session; returns the raw token for the cookie (only its hash is stored). */
  async createSession(userId: number, meta: { ip?: string; userAgent?: string } = {}): Promise<{ token: string; expiresAt: Date }> {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(this.now().getTime() + this.opts.sessionDays * 24 * HOUR);
    await this.db.session.create({ data: { id: sha256(token), userId, expiresAt, ip: meta.ip, userAgent: meta.userAgent?.slice(0, 300) } });
    return { token, expiresAt };
  }

  async userForToken(token: string | undefined): Promise<User | null> {
    if (!token || token.length > 200) return null;
    const s = await this.db.session.findUnique({ where: { id: sha256(token) }, include: { user: true } });
    if (!s || s.revokedAt || s.expiresAt <= this.now() || s.user.status !== "active") return null;
    return s.user;
  }

  async revoke(token: string | undefined): Promise<void> {
    if (!token) return;
    await this.db.session.updateMany({ where: { id: sha256(token), revokedAt: null }, data: { revokedAt: this.now() } });
  }
}
