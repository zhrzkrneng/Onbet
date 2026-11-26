/** Settles finished events once and exits: `npm run settle:once -w @onbet/api` (1 OddsPapi request per event). */
import { createProviderFromEnv } from "@onbet/feed";
import { createDb } from "../db.js";
import { loadRootEnv } from "../env.js";
import { SettlementService } from "./service.js";
import { NotificationService, pushSenderFromEnv } from "../notify/service.js";

loadRootEnv();
const db = createDb();
try {
  const notify = new NotificationService(db, pushSenderFromEnv(console.warn), console.warn);
  const r = await new SettlementService(db, createProviderFromEnv(), undefined, notify).settleDue();
  console.log(`settled: events=${r.events} selections=${r.selections} bets=${r.bets}`);
} finally {
  await db.$disconnect();
}
