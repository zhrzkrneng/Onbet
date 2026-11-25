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

export interface AppOptions {
  db: Db;
  staleLiveSeconds: number;
  logger?: boolean;
  now?: () => Date;
  sms?: SmsSender;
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
  const wallet = new WalletService(opts.db, cfg.payments);
  const bets = new BetService(opts.db, { ...cfg.bets, staleLiveSeconds: cfg.staleLiveSeconds, now });

  await app.register(publicRoutes, { db: opts.db, staleLiveSeconds: cfg.staleLiveSeconds, now: opts.now });
  await app.register(authRoutes, { db: opts.db, auth, secureCookies: cfg.production });
  await app.register(walletRoutes, { auth, wallet });
  await app.register(betRoutes, { auth, bets });
  return app;
}
