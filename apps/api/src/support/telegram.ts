import type { SupportConversation } from "@prisma/client";
import type { Db } from "../db.js";
import type { SupportNotifier, SupportService } from "./service.js";

/** Minimal Telegram Bot API client. The token is never included in thrown errors or logs. */
export class TelegramApi {
  private readonly base: string;
  constructor(
    private readonly token: string,
    base = "https://api.telegram.org",
    private readonly fetchFn: typeof fetch = globalThis.fetch.bind(globalThis),
  ) {
    if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token)) throw new Error("TELEGRAM_BOT_TOKEN has an invalid format");
    this.base = base.replace(/\/$/, "");
  }

  async call<T>(method: string, body: Record<string, unknown>, timeoutMs = 35_000): Promise<T> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await this.fetchFn(`${this.base}/bot${this.token}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string };
      if (!data.ok) throw new Error(`telegram ${method} failed: ${data.description ?? res.status}`);
      return data.result as T;
    } catch (e) {
      const m = (e as Error).message ?? String(e);
      throw new Error(m.split(this.token).join("***"));
    } finally {
      clearTimeout(timer);
    }
  }

  sendMessage(chatId: number | bigint | string, text: string, replyTo?: number) {
    // Plain text only (no parse_mode): customer text can never inject formatting or links markup.
    return this.call<{ message_id: number }>("sendMessage", {
      chat_id: typeof chatId === "bigint" ? chatId.toString() : chatId,
      text: text.slice(0, 4000),
      ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
      link_preview_options: { is_disabled: true },
    });
  }
}

export interface TgUpdate {
  update_id: number;
  message?: {
    message_id: number;
    text?: string;
    chat: { id: number; type: "private" | "group" | "supergroup" | "channel"; title?: string };
    from?: { id: number; first_name?: string; last_name?: string; username?: string; is_bot?: boolean };
    reply_to_message?: { message_id: number };
  };
}

export const WELCOME_TEXT =
  "سلام! 👋 به پشتیبانی Onbet خوش آمدید.\nسؤالتان را بنویسید؛ پاسخ‌گوی خودکار فوراً جواب می‌دهد و در صورت نیاز، کارشناسان ما با شما در ارتباط خواهند بود.";

/**
 * Connects the support system to Telegram:
 * - customers can chat with the bot privately (auto-replies + hand-off),
 * - escalations go to the operators group; agents answer by replying to the bot's post.
 */
export class TelegramSupportBot implements SupportNotifier {
  private service?: SupportService;
  private running = false;
  private offset = 0;

  constructor(
    private readonly api: TelegramApi,
    private readonly db: Db,
    private readonly opsChatId: string | undefined,
    private readonly log: { info: (m: string) => void; error: (m: string) => void } = console,
  ) {}

  attach(service: SupportService) {
    this.service = service;
  }

  async notifyOps(_conv: SupportConversation, text: string): Promise<number | null> {
    if (!this.opsChatId) return null;
    const m = await this.api.sendMessage(this.opsChatId, text);
    return m.message_id;
  }

  async sendToUser(chatId: bigint, text: string): Promise<void> {
    await this.api.sendMessage(chatId, text);
  }

  async handleUpdate(u: TgUpdate): Promise<void> {
    const msg = u.message;
    const service = this.service;
    if (!msg?.text || !service || msg.from?.is_bot) return;
    const text = msg.text.trim();
    const chatId = String(msg.chat.id);

    if (/^\/id(@\w+)?$/.test(text)) {
      await this.api.sendMessage(msg.chat.id, `شناسه‌ی این گفتگو: ${chatId}\nبرای گروه کارشناسان، این عدد را در TELEGRAM_SUPPORT_CHAT_ID بگذارید.`, msg.message_id);
      return;
    }

    if (this.opsChatId && chatId === this.opsChatId) {
      const close = text.match(/^\/close(?:@\w+)?\s+#?(\d+)/);
      if (close) {
        await service.close(Number(close[1])).then(
          () => this.api.sendMessage(msg.chat.id, `✅ گفتگوی #${close[1]} بسته شد.`, msg.message_id),
          () => this.api.sendMessage(msg.chat.id, `گفتگوی #${close[1]} پیدا نشد.`, msg.message_id),
        );
        return;
      }
      if (msg.reply_to_message) {
        const relay = await this.db.supportRelay.findUnique({ where: { opsMessageId: BigInt(msg.reply_to_message.message_id) } });
        if (!relay) return;
        const agent = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(" ") || "کارشناس";
        await service.agentReply(relay.conversationId, text, agent);
        await this.api.sendMessage(msg.chat.id, `✅ برای گفتگوی #${relay.conversationId} ارسال شد.`, msg.message_id);
      }
      return;
    }

    if (msg.chat.type !== "private") return; // ignore other groups
    if (/^\/start/.test(text)) {
      await this.api.sendMessage(msg.chat.id, WELCOME_TEXT);
      return;
    }
    const name = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(" ") || msg.from?.username;
    const conv = await service.telegramConversation(BigInt(msg.chat.id), name);
    try {
      const r = await service.userMessage(conv, text);
      for (const reply of r.replies) await this.api.sendMessage(msg.chat.id, reply.text);
    } catch (e) {
      if ((e as { code?: string }).code === "too_many_messages") await this.api.sendMessage(msg.chat.id, "پیام‌های زیادی فرستادید؛ لطفاً یک دقیقه صبر کنید.");
      else throw e;
    }
  }

  /** Long polling loop (no public URL needed). Returns a stop function. */
  start(): () => void {
    this.running = true;
    let backoff = 2000;
    const loop = async () => {
      const saved = await this.db.setting.findUnique({ where: { key: "telegram.offset" } }).catch(() => null);
      this.offset = Number((saved?.value as number | undefined) ?? 0);
      while (this.running) {
        try {
          const updates = await this.api.call<TgUpdate[]>("getUpdates", { offset: this.offset, timeout: 25, allowed_updates: ["message"] });
          for (const u of updates) {
            this.offset = u.update_id + 1;
            await this.handleUpdate(u).catch((e) => this.log.error(`telegram update ${u.update_id} failed: ${(e as Error).message}`));
          }
          if (updates.length) await this.db.setting.upsert({ where: { key: "telegram.offset" }, create: { key: "telegram.offset", value: this.offset }, update: { value: this.offset } });
          backoff = 2000;
        } catch (e) {
          if (!this.running) break;
          this.log.error(`telegram polling error: ${(e as Error).message} (retry in ${backoff / 1000}s)`);
          await new Promise((r) => setTimeout(r, backoff));
          backoff = Math.min(backoff * 2, 60_000);
        }
      }
    };
    void loop();
    return () => {
      this.running = false;
    };
  }
}
