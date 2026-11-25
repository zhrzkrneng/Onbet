import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import type { Db } from "./db.js";
import { publicRoutes } from "./routes/public.js";

export interface AppOptions {
  db: Db;
  staleLiveSeconds: number;
  logger?: boolean;
  now?: () => Date;
}

export async function buildApp(opts: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: opts.logger ?? false });
  await app.register(cors, { origin: true });
  await app.register(publicRoutes, { db: opts.db, staleLiveSeconds: opts.staleLiveSeconds, now: opts.now });
  return app;
}
