import webpush from "web-push";
import type { Device } from "@prisma/client";
import type { Db } from "../db.js";
import { HttpError } from "../http.js";

export const CATEGORIES = ["bets", "payments", "account"] as const;
export type Category = (typeof CATEGORIES)[number];

export interface NotificationInput {
  category: Category;
  type: string;
  title: string;
  body: string;
  url?: string;
}

/** Delivers one message to one device. Returns "gone" when the subscription no longer exists. */
export interface PushSender {
  readonly enabled: boolean;
  readonly publicKey: string | null;
  send(device: Device, payload: { title: string; body: string; url?: string; tag: string }): Promise<"ok" | "gone" | "error">;
}

export class WebPushSender implements PushSender {
  readonly enabled: boolean;
  constructor(
    readonly publicKey: string | null,
    privateKey: string | null,
    subject: string,
    private readonly log: (m: string) => void = () => {},
  ) {
    this.enabled = !!(publicKey && privateKey);
    if (this.enabled) webpush.setVapidDetails(subject, publicKey!, privateKey!);
  }

  async send(device: Device, payload: { title: string; body: string; url?: string; tag: string }) {
    if (!this.enabled || device.platform !== "web" || !device.p256dh || !device.auth) return "error" as const;
    try {
      await webpush.sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, JSON.stringify(payload), { TTL: 3600, timeout: 8000 });
      return "ok" as const;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) return "gone" as const;
      this.log(`web push failed (${status ?? "network"}): ${(e as Error).message}`);
      return "error" as const;
    }
  }
}

export function pushSenderFromEnv(log?: (m: string) => void): PushSender {
  return new WebPushSender(process.env.VAPID_PUBLIC_KEY || null, process.env.VAPID_PRIVATE_KEY || null, process.env.VAPID_SUBJECT || "mailto:support@onbet.local", log);
}

/** Only https push services; blocks SSRF to internal hosts via forged endpoints. */
export function isValidPushEndpoint(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    const h = u.hostname;
    return !(h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || /^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(":"));
  } catch {
    return false;
  }
}

export type Prefs = Record<Category, boolean>;
export const readPrefs = (raw: unknown): Prefs => {
  const o = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<Category, unknown>>;
  return Object.fromEntries(CATEGORIES.map((c) => [c, o[c] !== false])) as Prefs;
};

export class NotificationService {
  constructor(
    private readonly db: Db,
    readonly push: PushSender,
    private readonly log: (m: string) => void = () => {},
  ) {}

  /**
   * Stores the notification (bell) and pushes it to the user's devices if that category is on.
   * Never throws: a notification problem must not break a payout or a review.
   */
  async notify(userId: number, n: NotificationInput): Promise<void> {
    try {
      const row = await this.db.notification.create({ data: { userId, ...n } });
      const user = await this.db.user.findUnique({ where: { id: userId }, select: { notificationPrefs: true, devices: true } });
      if (!user || !readPrefs(user.notificationPrefs)[n.category] || !this.push.enabled) return;
      const payload = { title: n.title, body: n.body, url: n.url, tag: `onbet-${row.id}` };
      const results = await Promise.all(user.devices.map(async (d) => [d.id, await this.push.send(d, payload)] as const));
      const gone = results.filter(([, r]) => r === "gone").map(([id]) => id);
      if (gone.length) await this.db.device.deleteMany({ where: { id: { in: gone } } });
    } catch (e) {
      this.log(`notify failed: ${(e as Error).message}`);
    }
  }

  async list(userId: number, limit = 20) {
    const [items, unread] = await Promise.all([
      this.db.notification.findMany({ where: { userId }, orderBy: { id: "desc" }, take: limit }),
      this.db.notification.count({ where: { userId, readAt: null } }),
    ]);
    return { unread, items };
  }

  async markRead(userId: number, ids: number[] | "all") {
    await this.db.notification.updateMany({ where: { userId, readAt: null, ...(ids === "all" ? {} : { id: { in: ids } }) }, data: { readAt: new Date() } });
  }

  async subscribe(userId: number, sub: { endpoint: string; p256dh: string; auth: string }, meta: { userAgent?: string }) {
    if (!isValidPushEndpoint(sub.endpoint)) throw new HttpError(400, "invalid_endpoint");
    // An endpoint belongs to one browser; re-subscribing on a shared device moves it to the new user.
    return this.db.device.upsert({
      where: { endpoint: sub.endpoint },
      create: { userId, platform: "web", endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth, userAgent: meta.userAgent?.slice(0, 300) },
      update: { userId, p256dh: sub.p256dh, auth: sub.auth, userAgent: meta.userAgent?.slice(0, 300), lastSeenAt: new Date() },
    });
  }

  async unsubscribe(userId: number, endpoint: string) {
    await this.db.device.deleteMany({ where: { userId, endpoint } });
  }

  async prefs(userId: number): Promise<Prefs> {
    const u = await this.db.user.findUniqueOrThrow({ where: { id: userId }, select: { notificationPrefs: true } });
    return readPrefs(u.notificationPrefs);
  }

  async setPrefs(userId: number, patch: Partial<Prefs>): Promise<Prefs> {
    const next = { ...(await this.prefs(userId)), ...patch };
    await this.db.user.update({ where: { id: userId }, data: { notificationPrefs: next } });
    return next;
  }
}

const fmt = (n: bigint | number) => new Intl.NumberFormat("en-US").format(Number(n));

/** Persian texts for each event (one place, so the bell and push say the same). */
export const messages = {
  betSettled: (betId: number, status: string, payout: bigint): NotificationInput =>
    status === "won"
      ? { category: "bets", type: "bet_won", title: "🏆 شرط شما برد!", body: `شرط #${betId}: ${fmt(payout)} تومان به کیف پول اضافه شد.`, url: "/bets" }
      : status === "void"
        ? { category: "bets", type: "bet_void", title: "↩ برگشت مبلغ شرط", body: `شرط #${betId} باطل شد و ${fmt(payout)} تومان برگشت داده شد.`, url: "/bets" }
        : { category: "bets", type: "bet_lost", title: "شرط شما نبرد", body: `شرط #${betId} باخت. شانس بعدی!`, url: "/bets" },
  withdrawal: (approved: boolean, amount: bigint, note?: string | null): NotificationInput =>
    approved
      ? { category: "payments", type: "withdrawal_approved", title: "✅ برداشت تأیید شد", body: `${fmt(amount)} تومان به حساب بانکی شما واریز شد.`, url: "/wallet" }
      : { category: "payments", type: "withdrawal_rejected", title: "⛔ برداشت رد شد", body: `${fmt(amount)} تومان به کیف پول برگشت.${note ? ` دلیل: ${note}` : ""}`, url: "/wallet" },
  kyc: (verified: boolean, reason?: string | null): NotificationInput =>
    verified
      ? { category: "account", type: "kyc_verified", title: "🆔 احراز هویت تأیید شد", body: "اکنون می‌توانید برداشت کنید.", url: "/wallet" }
      : { category: "account", type: "kyc_rejected", title: "🆔 احراز هویت رد شد", body: `${reason ?? ""} — اطلاعات را اصلاح و دوباره ارسال کنید.`, url: "/account#kyc" },
};
