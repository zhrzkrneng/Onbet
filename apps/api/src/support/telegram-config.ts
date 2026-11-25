import { fetch as undiciFetch, ProxyAgent } from "undici";
import { TelegramApi } from "./telegram.js";

/**
 * Builds the Telegram client from env:
 * - TELEGRAM_BOT_TOKEN (required)
 * - TELEGRAM_API_BASE  (optional relay, e.g. a Cloudflare Worker; default https://api.telegram.org)
 * - TELEGRAM_PROXY_URL (optional local HTTP proxy, e.g. http://127.0.0.1:7890 from Clash / v2rayN)
 */
export function telegramFromEnv(env: Record<string, string | undefined> = process.env): { api: TelegramApi; route: string } | null {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return null;
  const base = env.TELEGRAM_API_BASE?.trim() || undefined;
  const proxy = env.TELEGRAM_PROXY_URL?.trim();
  let fetchFn: typeof fetch | undefined;
  if (proxy) {
    if (!/^https?:\/\/[^\s]+$/i.test(proxy)) throw new Error("TELEGRAM_PROXY_URL must be an http(s) proxy URL, e.g. http://127.0.0.1:7890");
    const dispatcher = new ProxyAgent(proxy);
    fetchFn = ((url: string | URL, init?: RequestInit) => undiciFetch(url, { ...(init as object), dispatcher } as Parameters<typeof undiciFetch>[1])) as unknown as typeof fetch;
  }
  const route = proxy ? `proxy ${new URL(proxy).host}` : base ? `relay ${new URL(base).host}` : "direct api.telegram.org";
  return { api: new TelegramApi(token, base, fetchFn), route };
}
