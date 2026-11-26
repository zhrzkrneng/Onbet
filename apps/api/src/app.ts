import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import type { Db } from "./db.js";
import { HttpError } from "./http.js";
import { AuthService } from "./auth/service.js";
import { ConsoleSmsSender, type SmsSender } from "./auth/sms.js";
import { BetService } from "./bets/service.js";
import { WalletService } from "./wallet/service.js";
import { publicRoutes } from "./routes/public.js";
import { authRoutes } from "./routes/auth.js";
import { walletRoutes } from "./routes/wallet.js";
import { betRoutes } from "./routes/bets.js";
import { readConfig, type Config } from "./env.js";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createProviderFromEnv, type OddsProvider } from "@onbet/feed";
import { AdminAuthService } from "./admin/auth.js";
import { adminRoutes, MAX_UPLOAD_BYTES } from "./admin/routes.js";
import { adminSupportRoutes } from "./admin/support-routes.js";
import { SupportService, type SupportNotifier } from "./support/service.js";
import { supportRoutes } from "./routes/support.js";
import { accountRoutes } from "./routes/account.js";
import { adminKycRoutes } from "./admin/kyc-routes.js";
import { DEFAULT_KYC_DIR, KycService } from "./kyc/service.js";
import { ResponsibleGamblingService } from "./rg/service.js";
import { CashoutService } from "./cashout/service.js";
import { adminCashoutRoutes } from "./admin/cashout-routes.js";
import { NotificationService, pushSenderFromEnv, type PushSender } from "./notify/service.js";
import { appVersionRoutes, notifyRoutes } from "./routes/notify.js";

export const DEFAULT_UPLOAD_DIR = fileURLToPath(new URL("../uploads/", import.meta.url));

export interface AppOptions {
  db: Db;
  staleLiveSeconds: number;
  logger?: boolean;
  now?: () => Date;
  sms?: SmsSender;
  /** Data feed for admin-triggered sync/settlement (defaults to the env provider). */
  feed?: OddsProvider;
  uploadDir?: string;
  /** Push delivery (tests pass a memory sender); defaults to Web Push from VAPID_* env. */
  pushSender?: PushSender;
  /** Private folder for identity documents (never under uploadDir). */
  kycDir?: string;
  require2fa?: boolean;
  /** Support service (server.ts passes one wired to Telegram); created if omitted. */
  support?: SupportService;
  supportNotifier?: SupportNotifier;
  /** Overrides on top of readConfig() (tests). */
  config?: Partial<Pick<Config, "auth" | "bets" | "payments" | "production">>;
}

export async function buildApp(opts: AppOptions): Promise<FastifyInstance> {
  const base = readConfig();
  const cfg = { ...base, ...opts.config, staleLiveSeconds: opts.staleLiveSeconds };
  // The website proxies /api/* to this server from localhost, so trust loopback proxies for req.ip.
  const app = Fastify({ logger: opts.logger ?? false, trustProxy: ["127.0.0.1", "::1"] });
  await app.register(cors, { origin: true, credentials: true });
  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5 } });
  const uploadDir = opts.uploadDir ?? process.env.UPLOAD_DIR ?? DEFAULT_UPLOAD_DIR;
  mkdirSync(uploadDir, { recursive: true });
  // Uploaded images only (random names); no directory listing, long cache.
  await app.register(fastifyStatic, { root: uploadDir, prefix: "/media/", index: false, list: false, dotfiles: "deny", maxAge: "30d", immutable: true });

  app.setErrorHandler((err: FastifyError | HttpError, req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: err.code, ...err.details });
    if ((err as FastifyError).validation) return reply.code(400).send({ error: "invalid_request", message: err.message });
    const status = (err as FastifyError).statusCode;
    if (status && status >= 400 && status < 500) return reply.code(status).send({ error: (err as FastifyError).code ?? "bad_request" });
    req.log.error(err);
    return reply.code(500).send({ error: "internal" });
  });

  const now = opts.now ?? (() => new Date());
  const auth = new AuthService(opts.db, opts.sms ?? new ConsoleSmsSender((m) => app.log.info(m)), { ...cfg.auth, now });
  const notify = new NotificationService(opts.db, opts.pushSender ?? pushSenderFromEnv((m) => app.log.warn(m)), (m) => app.log.warn(m));
  const rg = new ResponsibleGamblingService(opts.db, now);
  const kyc = new KycService(opts.db, opts.kycDir ?? process.env.KYC_DIR ?? DEFAULT_KYC_DIR, now);
  const wallet = new WalletService(opts.db, cfg.payments, rg);
  const bets = new BetService(opts.db, { ...cfg.bets, staleLiveSeconds: cfg.staleLiveSeconds, now }, rg);

  await app.register(publicRoutes, { db: opts.db, staleLiveSeconds: cfg.staleLiveSeconds, now: opts.now });
  await app.register(authRoutes, { db: opts.db, auth, secureCookies: cfg.production });
  await app.register(walletRoutes, { auth, wallet });
  const cashout = new CashoutService(opts.db, cfg.staleLiveSeconds, now);
  await app.register(betRoutes, { auth, bets, cashout });
  await app.register(accountRoutes, { db: opts.db, auth, kyc, rg, now });
  await app.register(notifyRoutes, { auth, notify });
  await app.register(appVersionRoutes);

  const support = opts.support ?? new SupportService(opts.db, opts.supportNotifier ?? null, now);
  await app.register(supportRoutes, { auth, support, secureCookies: cfg.production });

  const require2fa = opts.require2fa ?? (cfg.production || process.env.ADMIN_REQUIRE_2FA === "true");
  const adminAuth = new AdminAuthService(opts.db, { require2fa, now });
  await app.register(adminSupportRoutes, { db: opts.db, adminAuth, support });
  let feed = opts.feed;
  await app.register(adminRoutes, {
    db: opts.db,
    adminAuth,
    secureCookies: cfg.production,
    uploadDir,
    marginPercent: cfg.marginPercent,
    feed: () => (feed ??= createProviderFromEnv()),
    now,
    notifier: notify,
  });
  await app.register(adminKycRoutes, { db: opts.db, adminAuth, kyc, rg, now, notifier: notify });
  await app.register(adminCashoutRoutes, { db: opts.db, adminAuth, cashout });
  return app;
}
