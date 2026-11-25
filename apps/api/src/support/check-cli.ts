/**
 * Checks the Telegram connection without printing the token:
 *   npm run telegram:check -w @onbet/api
 * Prints the bot username, the route used (direct / relay / proxy) and whether the operators group is reachable.
 */
import { loadRootEnv } from "../env.js";
import { telegramFromEnv } from "./telegram-config.js";

loadRootEnv();
const tg = (() => {
  try {
    return telegramFromEnv();
  } catch (e) {
    console.error(`❌ ${(e as Error).message}`);
    process.exit(1);
  }
})();
if (!tg) {
  console.error("❌ TELEGRAM_BOT_TOKEN در .env تنظیم نشده است.");
  process.exit(1);
}
console.log(`مسیر اتصال: ${tg.route}`);
try {
  const me = await tg.api.call<{ username: string; first_name: string }>("getMe", {}, 15_000);
  console.log(`✅ اتصال برقرار است — بات: @${me.username} (${me.first_name})`);
} catch (e) {
  console.error(`❌ اتصال به تلگرام برقرار نشد: ${(e as Error).message}`);
  console.error("راه‌حل: VPN/پروکسی را روشن کنید و TELEGRAM_PROXY_URL را تنظیم کنید، یا TELEGRAM_API_BASE را به یک relay بدهید (infra/telegram-relay).");
  process.exit(2);
}
const ops = process.env.TELEGRAM_SUPPORT_CHAT_ID?.trim();
if (!ops) {
  console.log("⚠️ TELEGRAM_SUPPORT_CHAT_ID تنظیم نشده: بات را به گروه کارشناسان اضافه کنید و در گروه /id بفرستید.");
} else {
  try {
    const chat = await tg.api.call<{ title?: string; type: string }>("getChat", { chat_id: ops }, 15_000);
    console.log(`✅ گروه کارشناسان: ${chat.title ?? ops} (${chat.type})`);
  } catch (e) {
    console.error(`❌ گروه کارشناسان در دسترس نیست (آیا بات عضو گروه است؟): ${(e as Error).message}`);
  }
}
