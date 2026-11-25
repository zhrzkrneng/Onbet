import { createProviderFromEnv } from "@onbet/feed";
import { buildApp } from "./app.js";
import { createDb } from "./db.js";
import { loadRootEnv, readConfig } from "./env.js";
import { SyncService } from "./sync/sync.service.js";
import { startSyncWorker } from "./sync/worker.js";
import { SupportService } from "./support/service.js";
import { TelegramSupportBot } from "./support/telegram.js";
import { telegramFromEnv } from "./support/telegram-config.js";

loadRootEnv();
const cfg = readConfig();
const db = createDb();

// Support: Telegram bot when TELEGRAM_BOT_TOKEN is set (customers chat with the bot; escalations go to the operators group).
const support = new SupportService(db);
let stopTelegram: (() => void) | undefined;
const app = await buildApp({ db, staleLiveSeconds: cfg.staleLiveSeconds, logger: true, support });
if (process.env.TELEGRAM_BOT_TOKEN?.trim()) {
  try {
    const { api, route } = telegramFromEnv()!;
    app.log.info(`telegram route: ${route}`);
    const bot = new TelegramSupportBot(api, db, process.env.TELEGRAM_SUPPORT_CHAT_ID?.trim() || undefined, { info: (m) => app.log.info(m), error: (m) => app.log.warn(m) });
    bot.attach(support);
    support.setNotifier(bot);
    if (process.env.TELEGRAM_POLLING !== "false") stopTelegram = bot.start();
    app.log.info(`telegram support bot on (operators group ${process.env.TELEGRAM_SUPPORT_CHAT_ID ? "set" : "NOT set — escalations only in the admin inbox"})`);
  } catch (e) {
    app.log.error(`telegram support bot disabled: ${(e as Error).message}`);
  }
} else {
  app.log.info("telegram support bot off (TELEGRAM_BOT_TOKEN not set); site chat still works");
}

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
  stopTelegram?.();
  await app.close();
  await db.$disconnect();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await app.listen({ port: cfg.port, host: "0.0.0.0" });
