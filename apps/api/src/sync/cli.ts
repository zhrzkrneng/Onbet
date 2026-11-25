/**
 * Runs one sync cycle and exits: `npm run sync:once -w @onbet/api`
 * With ODDSPAPI_API_KEY it costs ~1 request per sport + SYNC_ODDS_MAX_EVENTS (+1 markets list).
 */
import { createProviderFromEnv } from "@onbet/feed";
import { createDb } from "../db.js";
import { loadRootEnv, readConfig } from "../env.js";
import { SyncService } from "./sync.service.js";
import { runSyncCycle } from "./worker.js";

loadRootEnv();
const cfg = readConfig();
const db = createDb();
const feed = createProviderFromEnv();
console.log(`provider: ${feed.name}`);
try {
  await runSyncCycle(new SyncService(db, feed, { marginPercent: cfg.marginPercent }), cfg.sync, { info: console.log, error: console.error });
} finally {
  await db.$disconnect();
}
