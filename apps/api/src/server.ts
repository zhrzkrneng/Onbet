import { createProviderFromEnv } from "@onbet/feed";
import { buildApp } from "./app.js";
import { createDb } from "./db.js";
import { loadRootEnv, readConfig } from "./env.js";
import { SyncService } from "./sync/sync.service.js";
import { startSyncWorker } from "./sync/worker.js";

loadRootEnv();
const cfg = readConfig();
const db = createDb();
const app = await buildApp({ db, staleLiveSeconds: cfg.staleLiveSeconds, logger: true });

let stopWorker: (() => void) | undefined;
if (cfg.sync.enabled) {
  const feed = createProviderFromEnv();
  app.log.info(`sync worker on (provider ${feed.name}, sports ${cfg.sync.sports.join(",")}, odds every ${cfg.sync.oddsIntervalSec}s for ${cfg.sync.oddsMaxEvents} events)`);
  const sync = new SyncService(db, feed, { marginPercent: cfg.marginPercent });
  stopWorker = startSyncWorker(sync, cfg.sync, { info: (m) => app.log.info(m), error: (m) => app.log.error(m) });
} else {
  app.log.info("sync worker off (SYNC_WORKER_ENABLED=false); run `npm run sync:once -w @onbet/api` to sync manually");
}

const shutdown = async () => {
  stopWorker?.();
  await app.close();
  await db.$disconnect();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await app.listen({ port: cfg.port, host: "0.0.0.0" });
