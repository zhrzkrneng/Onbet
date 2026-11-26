import { randomBytes } from "node:crypto";
import type { AdminRole, AdminUser, Prisma } from "@prisma/client";
import type { FastifyRequest } from "fastify";
import type { Db } from "../db.js";
import { HttpError } from "../http.js";
import { sha256 } from "../auth/service.js";
import { verifyPassword, verifyTotp } from "./crypto.js";

export const ADMIN_COOKIE = "onbet_admin";
export const ADMIN_SESSION_HOURS = 12;
export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;

declare module "fastify" {
  interface FastifyRequest {
    admin?: AdminUser;
  }
}

export type Permission =
  | "catalog"
  | "sync"
  | "users.read"
  | "users.write"
  | "wallet.adjust"
  | "bets.read"
  | "bets.void"
  | "finance"
  | "content"
  | "support"
  | "kyc"
  | "audit";

export const ROLE_PERMISSIONS: Record<AdminRole, Permission[]> = {
  superadmin: ["catalog", "sync", "users.read", "users.write", "wallet.adjust", "bets.read", "bets.void", "finance", "content", "support", "kyc", "audit"],
  operator: ["catalog", "sync", "bets.read", "support", "kyc", "audit"],
  finance: ["users.read", "users.write", "wallet.adjust", "bets.read", "finance", "kyc"],
  content: ["content"],
};

export const can = (role: AdminRole, p: Permission) => ROLE_PERMISSIONS[role].includes(p);

export interface AdminAuthOptions {
  require2fa: boolean;
  now?: () => Date;
}

export class AdminAuthService {
  private readonly now: () => Date;
  constructor(
    private readonly db: Db,
    private readonly opts: AdminAuthOptions,
  ) {
    this.now = opts.now ?? (() => new Date());
  }

  /** Same error for unknown email and wrong password (no account enumeration). */
  async login(email: string, password: string, code: string | undefined, meta: { ip?: string; userAgent?: string }) {
    const now = this.now();
    const admin = await this.db.adminUser.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!admin || !admin.active) throw new HttpError(401, "invalid_credentials");
    if (admin.lockedUntil && admin.lockedUntil > now) {
      throw new HttpError(423, "account_locked", { retryAfter: Math.ceil((admin.lockedUntil.getTime() - now.getTime()) / 1000) });
    }
    const fail = async (err: string) => {
      const failed = admin.failedLogins + 1;
      await this.db.adminUser.update({
        where: { id: admin.id },
        data: failed >= MAX_FAILED_LOGINS ? { failedLogins: 0, lockedUntil: new Date(now.getTime() + LOCK_MINUTES * 60_000) } : { failedLogins: failed },
      });
      throw new HttpError(401, err);
    };
    if (!(await verifyPassword(password, admin.passwordHash))) return fail("invalid_credentials");
    if (!admin.totpSecret) {
      if (this.opts.require2fa) throw new HttpError(403, "totp_not_enrolled");
    } else {
      if (!code) throw new HttpError(401, "totp_required");
      if (!verifyTotp(admin.totpSecret, code, now.getTime())) return fail("invalid_totp");
    }

    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(now.getTime() + ADMIN_SESSION_HOURS * 3_600_000);
    await this.db.$transaction([
      this.db.adminSession.create({ data: { id: sha256(token), adminId: admin.id, expiresAt, ip: meta.ip, userAgent: meta.userAgent?.slice(0, 300) } }),
      this.db.adminUser.update({ where: { id: admin.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: now } }),
    ]);
    return { admin, token, expiresAt };
  }

  async adminForToken(token: string | undefined): Promise<AdminUser | null> {
    if (!token || token.length > 200) return null;
    const s = await this.db.adminSession.findUnique({ where: { id: sha256(token) }, include: { admin: true } });
    if (!s || s.revokedAt || s.expiresAt <= this.now() || !s.admin.active) return null;
    return s.admin;
  }

  async revoke(token: string | undefined) {
    if (token) await this.db.adminSession.updateMany({ where: { id: sha256(token), revokedAt: null }, data: { revokedAt: this.now() } });
  }

  /** onRequest hook: requires an admin session with the given permission. */
  guard(permission?: Permission) {
    return async (req: FastifyRequest) => {
      const admin = await this.adminForToken(req.cookies[ADMIN_COOKIE]);
      if (!admin) throw new HttpError(401, "unauthorized");
      if (permission && !can(admin.role, permission)) throw new HttpError(403, "forbidden");
      req.admin = admin;
    };
  }
}

/** Writes an audit row. Pass the transaction client when inside one. */
export function audit(
  db: Db | Prisma.TransactionClient,
  req: FastifyRequest,
  action: string,
  entity: string,
  entityId: string | number | null,
  payload?: Prisma.InputJsonValue,
) {
  return db.adminAuditLog.create({
    data: { adminId: req.admin!.id, action, entity, entityId: entityId == null ? null : String(entityId), payload, ip: req.ip },
  });
}
