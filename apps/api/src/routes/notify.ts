import type { FastifyInstance } from "fastify";
import type { AuthService } from "../auth/service.js";
import { CATEGORIES, type Category, type NotificationService, type PushSender } from "../notify/service.js";
import { requireUser } from "./auth.js";

const notificationDto = (n: { id: number; category: string; type: string; title: string; body: string; url: string | null; readAt: Date | null; createdAt: Date }) => ({
  id: n.id,
  category: n.category,
  type: n.type,
  title: n.title,
  body: n.body,
  url: n.url,
  read: n.readAt !== null,
  createdAt: n.createdAt.toISOString(),
});

/** Bell, push subscriptions and notification preferences (logged-in players). */
export async function notifyRoutes(app: FastifyInstance, opts: { auth: AuthService; notify: NotificationService }) {
  const { notify } = opts;
  app.addHook("onRequest", requireUser(opts.auth));

  app.get("/v1/notifications", async (req) => {
    const r = await notify.list(req.user!.id);
    return { unread: r.unread, items: r.items.map(notificationDto) };
  });

  app.post<{ Body: { ids?: number[]; all?: boolean } }>(
    "/v1/notifications/read",
    { schema: { body: { type: "object", additionalProperties: false, properties: { ids: { type: "array", maxItems: 100, items: { type: "integer" } }, all: { type: "boolean" } } } } },
    async (req) => {
      await notify.markRead(req.user!.id, req.body.all ? "all" : (req.body.ids ?? []));
      return { unread: (await notify.list(req.user!.id, 0)).unread };
    },
  );

  // `enabled` is about browser (Web Push) delivery; the app always registers and the server relays via Expo.
  app.get("/v1/push/config", async () => {
    const p = notify.push as PushSender & { webEnabled?: boolean };
    return { enabled: p.webEnabled ?? p.enabled, publicKey: p.publicKey, app: true };
  });

  app.post<{ Body: { token: string; platform: "android" | "ios"; appVersion?: string } }>(
    "/v1/push/subscribe-app",
    {
      schema: {
        body: {
          type: "object",
          required: ["token", "platform"],
          additionalProperties: false,
          properties: { token: { type: "string", maxLength: 250 }, platform: { type: "string", enum: ["android", "ios"] }, appVersion: { type: "string", maxLength: 20 } },
        },
      },
    },
    async (req) => {
      const d = await notify.subscribeApp(req.user!.id, req.body, { userAgent: req.headers["user-agent"] });
      return { id: d.id, platform: d.platform, endpoint: d.endpoint };
    },
  );

  app.post<{ Body: { endpoint: string; keys: { p256dh: string; auth: string } } }>(
    "/v1/push/subscribe",
    {
      schema: {
        body: {
          type: "object",
          required: ["endpoint", "keys"],
          properties: {
            endpoint: { type: "string", maxLength: 1000 },
            keys: { type: "object", required: ["p256dh", "auth"], properties: { p256dh: { type: "string", maxLength: 200 }, auth: { type: "string", maxLength: 100 } } },
          },
        },
      },
    },
    async (req) => {
      const d = await notify.subscribe(req.user!.id, { endpoint: req.body.endpoint, p256dh: req.body.keys.p256dh, auth: req.body.keys.auth }, { userAgent: req.headers["user-agent"] });
      return { id: d.id, platform: d.platform };
    },
  );

  app.post<{ Body: { endpoint: string } }>(
    "/v1/push/unsubscribe",
    { schema: { body: { type: "object", required: ["endpoint"], properties: { endpoint: { type: "string", maxLength: 1000 } } } } },
    async (req) => {
      await notify.unsubscribe(req.user!.id, req.body.endpoint);
      return { ok: true };
    },
  );

  const prefProps = Object.fromEntries(CATEGORIES.map((c) => [c, { type: "boolean" }]));
  app.get("/v1/notification-prefs", async (req) => notify.prefs(req.user!.id));
  app.put<{ Body: Partial<Record<Category, boolean>> }>(
    "/v1/notification-prefs",
    { schema: { body: { type: "object", additionalProperties: false, minProperties: 1, properties: prefProps } } },
    async (req) => notify.setPrefs(req.user!.id, req.body),
  );
}

/** Public: lets the mobile app (phase 8b) force an update. */
export async function appVersionRoutes(app: FastifyInstance) {
  app.get("/v1/app/version", async () => ({
    minVersion: process.env.APP_MIN_VERSION || "1.0.0",
    latestVersion: process.env.APP_LATEST_VERSION || "1.0.0",
    apkUrl: process.env.APP_APK_URL || null,
  }));
}
