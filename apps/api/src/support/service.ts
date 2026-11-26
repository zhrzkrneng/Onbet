import type { SupportConversation, SupportMessage } from "@prisma/client";
import type { Db } from "../db.js";
import { HttpError } from "../http.js";
import { maskPhone } from "../auth/phone.js";
import { HANDOFF_TEXT, respond } from "./responder.js";

/** Name customers see on every agent reply (site and Telegram); the real agent name stays internal. */
export const SUPPORT_DISPLAY_NAME = "پشتیبانی Onbet";

export const MAX_MESSAGE_LENGTH = 1000;
export const MAX_MESSAGES_PER_MINUTE = 10;
/** Do not repeat the hand-off notice more often than this while waiting. */
const HANDOFF_REPEAT_MS = 10 * 60_000;
export const CLOSED_TEXT = "این گفتگو توسط پشتیبانی بسته شد. هر زمان سؤالی داشتید، دوباره پیام دهید. 🌹";

/** Where escalations go (the Telegram operators group) and how agent replies reach Telegram users. */
export interface SupportNotifier {
  /** Posts to the operators; returns the posted message id (agents reply to it), or null if not delivered. */
  notifyOps(conv: SupportConversation, text: string): Promise<number | null>;
  /** Sends a message to a customer's private Telegram chat. */
  sendToUser(chatId: bigint, text: string): Promise<void>;
}

export class SupportService {
  private notifier: SupportNotifier | null;
  private readonly now: () => Date;

  constructor(
    private readonly db: Db,
    notifier: SupportNotifier | null = null,
    now?: () => Date,
  ) {
    this.notifier = notifier;
    this.now = now ?? (() => new Date());
  }

  setNotifier(n: SupportNotifier | null) {
    this.notifier = n;
  }

  async webConversation(who: { userId?: number; guestKey?: string }, create: boolean): Promise<SupportConversation | null> {
    if (who.userId) {
      const c = await this.db.supportConversation.findFirst({ where: { channel: "web", userId: who.userId }, orderBy: { id: "desc" } });
      if (c || !create) return c;
      return this.db.supportConversation.create({ data: { channel: "web", userId: who.userId } });
    }
    if (!who.guestKey) return null;
    const c = await this.db.supportConversation.findUnique({ where: { guestKey: who.guestKey } });
    if (c || !create) return c;
    return this.db.supportConversation.create({ data: { channel: "web", guestKey: who.guestKey } });
  }

  async telegramConversation(chatId: bigint, name: string | undefined): Promise<SupportConversation> {
    return this.db.supportConversation.upsert({
      where: { telegramChatId: chatId },
      create: { channel: "telegram", telegramChatId: chatId, telegramName: name?.slice(0, 100) },
      update: { telegramName: name?.slice(0, 100) },
    });
  }

  /**
   * Stores a customer message and returns the bot replies (if any).
   * While a human agent handles the conversation, the bot stays quiet and messages are forwarded.
   */
  async userMessage(conv: SupportConversation, raw: string): Promise<{ user: SupportMessage; replies: SupportMessage[]; conversation: SupportConversation }> {
    const text = raw.trim().slice(0, MAX_MESSAGE_LENGTH);
    if (!text) throw new HttpError(400, "empty_message");
    const now = this.now();
    const recent = await this.db.supportMessage.count({ where: { conversationId: conv.id, sender: "user", createdAt: { gte: new Date(now.getTime() - 60_000) } } });
    if (recent >= MAX_MESSAGES_PER_MINUTE) throw new HttpError(429, "too_many_messages");

    const user = await this.db.supportMessage.create({ data: { conversationId: conv.id, sender: "user", text, createdAt: now } });
    const replies: SupportMessage[] = [];
    let status = conv.status === "closed" ? "bot" : conv.status;

    if (status === "agent") {
      await this.forward(conv, `💬 ${this.label(conv)}:\n${text}`);
    } else {
      const r = respond(text);
      if (!r.escalate) {
        replies.push(await this.botSay(conv.id, r.text));
      } else {
        const lastHandoff = await this.db.supportMessage.findFirst({ where: { conversationId: conv.id, sender: "bot", text: { contains: HANDOFF_TEXT } }, orderBy: { id: "desc" } });
        const repeat = status !== "waiting_agent" || !lastHandoff || now.getTime() - lastHandoff.createdAt.getTime() > HANDOFF_REPEAT_MS;
        if (repeat) replies.push(await this.botSay(conv.id, r.text));
        if (status !== "waiting_agent") {
          status = "waiting_agent";
          const history = await this.db.supportMessage.findMany({ where: { conversationId: conv.id }, orderBy: { id: "desc" }, take: 6 });
          const lines = history.reverse().map((m) => `${m.sender === "user" ? "👤" : m.sender === "bot" ? "🤖" : "🧑‍💼"} ${m.text}`);
          await this.forward(conv, `🆘 گفتگوی #${conv.id} نیاز به کارشناس دارد (${this.label(conv)})\n\n${lines.join("\n")}\n\n↩️ برای پاسخ، روی همین پیام Reply کنید. بستن: /close ${conv.id}`);
        } else {
          await this.forward(conv, `💬 ${this.label(conv)}:\n${text}`);
        }
      }
    }
    const conversation = await this.db.supportConversation.update({ where: { id: conv.id }, data: { status, lastMessageAt: now } });
    return { user, replies, conversation };
  }

  /** Agent reply (from Telegram or the admin panel). Delivered to Telegram customers right away; web customers poll. */
  async agentReply(conversationId: number, raw: string, agentName: string): Promise<SupportMessage> {
    const text = raw.trim().slice(0, MAX_MESSAGE_LENGTH);
    if (!text) throw new HttpError(400, "empty_message");
    const conv = await this.db.supportConversation.findUnique({ where: { id: conversationId } });
    if (!conv) throw new HttpError(404, "conversation_not_found");
    const msg = await this.db.supportMessage.create({ data: { conversationId, sender: "agent", text, agentName: agentName.slice(0, 60) } });
    await this.db.supportConversation.update({ where: { id: conversationId }, data: { status: "agent", lastMessageAt: this.now() } });
    if (conv.channel === "telegram" && conv.telegramChatId != null) await this.notifier?.sendToUser(conv.telegramChatId, `🧑‍💼 ${SUPPORT_DISPLAY_NAME}: ${text}`);
    return msg;
  }

  async close(conversationId: number): Promise<void> {
    const conv = await this.db.supportConversation.findUnique({ where: { id: conversationId } });
    if (!conv) throw new HttpError(404, "conversation_not_found");
    if (conv.status === "closed") return;
    await this.botSay(conversationId, CLOSED_TEXT);
    await this.db.supportConversation.update({ where: { id: conversationId }, data: { status: "closed", lastMessageAt: this.now() } });
    if (conv.channel === "telegram" && conv.telegramChatId != null) await this.notifier?.sendToUser(conv.telegramChatId, CLOSED_TEXT);
  }

  messages(conversationId: number, afterId = 0) {
    return this.db.supportMessage.findMany({ where: { conversationId, id: { gt: afterId } }, orderBy: { id: "asc" }, take: 200 });
  }

  private botSay(conversationId: number, text: string) {
    return this.db.supportMessage.create({ data: { conversationId, sender: "bot", text } });
  }

  private label(conv: SupportConversation): string {
    if (conv.channel === "telegram") return `تلگرام · ${conv.telegramName ?? conv.telegramChatId}`;
    return conv.userId ? `سایت · کاربر #${conv.userId}` : "سایت · مهمان";
  }

  private async forward(conv: SupportConversation, text: string) {
    if (!this.notifier) return;
    try {
      const id = await this.notifier.notifyOps(conv, text);
      if (id != null) await this.db.supportRelay.create({ data: { opsMessageId: BigInt(id), conversationId: conv.id } });
    } catch {
      // Telegram being down must never break the customer's chat; the admin inbox still has everything.
    }
  }
}

/** Phone label for a logged-in user's conversation (admin view). */
export const userLabel = (phone: string | null | undefined) => (phone ? maskPhone(phone) : null);
