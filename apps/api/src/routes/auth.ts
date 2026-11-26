import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { User } from "@prisma/client";
import { AuthService } from "../auth/service.js";
import { maskPhone } from "../auth/phone.js";
import type { Db } from "../db.js";
import { HttpError, n } from "../http.js";

export const SESSION_COOKIE = "onbet_session";

declare module "fastify" {
  interface FastifyRequest {
    user?: User;
  }
}

export interface AuthRoutesOptions {
  db: Db;
  auth: AuthService;
  secureCookies: boolean;
}

/**
 * Session token of the request: the web's httpOnly cookie, or `Authorization: Bearer <token>` from the mobile app.
 * The cookie wins when both are present.
 */
export function sessionToken(req: FastifyRequest): string | undefined {
  const cookie = req.cookies[SESSION_COOKIE];
  if (cookie) return cookie;
  const h = req.headers.authorization;
  const m = typeof h === "string" ? /^Bearer\s+([A-Za-z0-9_-]{20,200})$/.exec(h.trim()) : null;
  return m?.[1];
}

/** onRequest hook: 401 unless a valid session (cookie or bearer) is present (runs before body validation); sets req.user. */
export function requireUser(auth: AuthService) {
  return async (req: FastifyRequest) => {
    const user = await auth.userForToken(sessionToken(req));
    if (!user) throw new HttpError(401, "unauthorized");
    req.user = user;
  };
}

export async function authRoutes(app: FastifyInstance, opts: AuthRoutesOptions) {
  const { auth, db } = opts;

  const setCookie = (reply: FastifyReply, token: string, expires: Date) =>
    reply.setCookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: opts.secureCookies, path: "/", expires });

  app.post<{ Body: { phone: string } }>(
    "/v1/auth/otp",
    { schema: { body: { type: "object", required: ["phone"], properties: { phone: { type: "string", maxLength: 32 } } } } },
    async (req) => {
      const r = await auth.requestOtp(req.body.phone, req.ip);
      return { sent: true, phone: maskPhone(r.phone), expiresIn: r.expiresIn, ...(r.devCode ? { devCode: r.devCode } : {}) };
    },
  );

  app.post<{ Body: { phone: string; code: string; acceptTerms?: boolean; confirmAdult?: boolean; client?: "web" | "app" } }>(
    "/v1/auth/verify",
    {
      schema: {
        body: {
          type: "object",
          required: ["phone", "code"],
          properties: {
            phone: { type: "string", maxLength: 32 },
            code: { type: "string", maxLength: 10 },
            acceptTerms: { type: "boolean" },
            confirmAdult: { type: "boolean" },
            client: { type: "string", enum: ["web", "app"] },
          },
        },
      },
    },
    async (req, reply) => {
      const { client, ...body } = req.body;
      const { user, isNew } = await auth.verifyOtp(body);
      const s = await auth.createSession(user.id, { ip: req.ip, userAgent: req.headers["user-agent"] });
      // The app keeps the token in the phone's secure storage; the web gets an httpOnly cookie it can't read.
      if (client === "app") return { isNew, user: await meDto(db, user), token: s.token, expiresAt: s.expiresAt.toISOString() };
      setCookie(reply, s.token, s.expiresAt);
      return { isNew, user: await meDto(db, user) };
    },
  );

  app.post("/v1/auth/logout", async (req, reply) => {
    await auth.revoke(sessionToken(req));
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  });

  app.get("/v1/me", { onRequest: requireUser(auth) }, async (req) => meDto(db, req.user!));
}

async function meDto(db: Db, user: User) {
  const [wallet, kyc] = await Promise.all([db.wallet.findUnique({ where: { userId: user.id } }), db.kycProfile.findUnique({ where: { userId: user.id }, select: { status: true } })]);
  const excluded = user.excludedUntil && user.excludedUntil > new Date() ? user.excludedUntil.toISOString() : null;
  return {
    id: user.id,
    phone: maskPhone(user.phone),
    createdAt: user.createdAt.toISOString(),
    balance: n(wallet?.balance ?? 0n),
    currency: wallet?.currency ?? "IRT",
    kycStatus: kyc?.status ?? null,
    excludedUntil: excluded,
    realityCheckMinutes: user.realityCheckMinutes,
  };
}
