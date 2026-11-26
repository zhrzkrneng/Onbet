import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Device } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { MemorySmsSender } from "../src/auth/sms.js";
import { CompositePushSender, ExpoPushSender, NotificationService, type PushSender } from "../src/notify/service.js";
import { freshDb } from "./helpers.js";
import type { Db } from "../src/db.js";

class MemoryPush implements PushSender {
  readonly publicKey = null;
  sent: string[] = [];
  constructor(readonly enabled = true) {}
  async send(d: Device) {
    this.sent.push(d.endpoint);
    return "ok" as const;
  }
}

let db: Db;
let app: FastifyInstance;
const sms = new MemorySmsSender();
const web = new MemoryPush(false);
const expo = new MemoryPush();
const TOKEN = "ExponentPushToken[abcDEF123_xyz-7890]";

async function appLogin(phone: string, remoteAddress: string) {
  await app.inject({ method: "POST", url: "/v1/auth/otp", payload: { phone }, remoteAddress });
  return app.inject({ method: "POST", url: "/v1/auth/verify", payload: { phone, code: sms.sent.get(`+98${phone.slice(1)}`)!, acceptTerms: true, confirmAdult: true, client: "app" }, remoteAddress });
}
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

before(async () => {
  db = await freshDb();
  app = await buildApp({ db, staleLiveSeconds: 90, sms, pushSender: new CompositePushSender(web, expo), config: { payments: { sandbox: true, minDeposit: 50_000, minWithdrawal: 100_000 } } });
});
after(async () => {
  await app.close();
  await db.$disconnect();
});

test("app login: token in the body (no cookie); bearer works on customer routes; logout revokes it", async () => {
  const r = await appLogin("09127770001", "10.9.0.1");
  assert.equal(r.statusCode, 200);
  const body = r.json();
  assert.match(body.token, /^[A-Za-z0-9_-]{43}$/);
  assert.ok(Date.parse(body.expiresAt) > Date.now());
  assert.equal(r.cookies.find((c) => c.name === "onbet_session"), undefined, "the app gets no cookie");

  const me = await app.inject({ url: "/v1/me", headers: bearer(body.token) });
  assert.equal(me.statusCode, 200);
  assert.equal(me.json().id, body.user.id);
  assert.equal((await app.inject({ url: "/v1/wallet", headers: bearer(body.token) })).statusCode, 200);
  assert.equal((await app.inject({ url: "/v1/me", headers: bearer("x".repeat(43)) })).statusCode, 401);
  assert.equal((await app.inject({ url: "/v1/me", headers: { authorization: `Basic ${body.token}` } })).statusCode, 401);

  // web login still uses the cookie and never exposes the token
  await app.inject({ method: "POST", url: "/v1/auth/otp", payload: { phone: "09127770002" }, remoteAddress: "10.9.0.2" });
  const w = await app.inject({ method: "POST", url: "/v1/auth/verify", payload: { phone: "09127770002", code: sms.sent.get("+989127770002")!, acceptTerms: true, confirmAdult: true }, remoteAddress: "10.9.0.2" });
  assert.equal(w.json().token, undefined);
  assert.ok(w.cookies.find((c) => c.name === "onbet_session"));

  assert.equal((await app.inject({ method: "POST", url: "/v1/auth/logout", headers: bearer(body.token) })).statusCode, 200);
  assert.equal((await app.inject({ url: "/v1/me", headers: bearer(body.token) })).statusCode, 401, "revoked");
});

test("app push: Expo token registration, validation, routing to the Expo sender", async () => {
  const { token, user } = (await appLogin("09127770003", "10.9.0.3")).json();
  const sub = (payload: object) => app.inject({ method: "POST", url: "/v1/push/subscribe-app", payload, headers: bearer(token) });
  assert.equal((await sub({ token: "not-a-token", platform: "android" })).json().error, "invalid_push_token");
  assert.equal((await sub({ token: TOKEN, platform: "windows" })).statusCode, 400);
  assert.equal((await app.inject({ method: "POST", url: "/v1/push/subscribe-app", payload: { token: TOKEN, platform: "android" } })).statusCode, 401);
  const ok = (await sub({ token: TOKEN, platform: "android", appVersion: "1.0.0" })).json();
  assert.deepEqual([ok.platform, ok.endpoint], ["android", `expo:${TOKEN}`]);
  await sub({ token: TOKEN, platform: "android", appVersion: "1.0.1" });
  assert.equal(await db.device.count({ where: { endpoint: `expo:${TOKEN}` } }), 1, "re-registering updates the same device");
  assert.equal((await db.device.findFirstOrThrow({ where: { endpoint: `expo:${TOKEN}` } })).appVersion, "1.0.1");

  const cfg = (await app.inject({ url: "/v1/push/config", headers: bearer(token) })).json();
  assert.deepEqual(cfg, { enabled: false, publicKey: null, app: true }, "web push off does not hide app push");

  await new NotificationService(db, new CompositePushSender(web, expo)).notify(user.id, { category: "bets", type: "t", title: "🏆", body: "b", url: "/bets" });
  assert.deepEqual(expo.sent, [`expo:${TOKEN}`]);
  assert.deepEqual(web.sent, []);
});

test("Expo sender: ok, DeviceNotRegistered -> gone, network error -> error", async () => {
  const device = { platform: "android", endpoint: `expo:${TOKEN}` } as Device;
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const fake = (reply: unknown, fail = false) =>
    (async (url: string | URL, init?: RequestInit) => {
      if (fail) throw new Error("ECONNRESET");
      calls.push({ url: String(url), body: JSON.parse(String(init!.body)) });
      return new Response(JSON.stringify(reply), { status: 200 });
    }) as typeof fetch;
  const payload = { title: "عنوان", body: "متن", url: "/wallet", tag: "onbet-1" };

  assert.equal(await new ExpoPushSender(null, fake({ data: { status: "ok", id: "x" } })).send(device, payload), "ok");
  assert.equal(calls[0]!.url, "https://exp.host/--/api/v2/push/send");
  assert.deepEqual([calls[0]!.body.to, calls[0]!.body.title, (calls[0]!.body.data as { url: string }).url], [TOKEN, "عنوان", "/wallet"]);
  assert.equal(await new ExpoPushSender(null, fake({ data: { status: "error", details: { error: "DeviceNotRegistered" } } })).send(device, payload), "gone");
  assert.equal(await new ExpoPushSender(null, fake(null, true)).send(device, payload), "error");
  assert.equal(await new ExpoPushSender(null, fake({})).send({ platform: "web", endpoint: "https://x" } as Device, payload), "error", "never sends web devices to Expo");
});
