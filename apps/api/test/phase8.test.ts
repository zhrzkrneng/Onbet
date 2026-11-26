import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Device } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { MemorySmsSender } from "../src/auth/sms.js";
import { generateTotpSecret, hashPassword, totp } from "../src/admin/crypto.js";
import { SyncService } from "../src/sync/sync.service.js";
import { SettlementService } from "../src/settlement/service.js";
import { isValidPushEndpoint, NotificationService, type PushSender } from "../src/notify/service.js";
import { event, freshDb, oneXTwo, StubProvider } from "./helpers.js";
import type { Db } from "../src/db.js";

class MemoryPush implements PushSender {
  readonly enabled = true;
  readonly publicKey = "BTestPublicKey";
  sent: { endpoint: string; title: string; body: string; url?: string }[] = [];
  reply: "ok" | "gone" | "throw" = "ok";
  async send(d: Device, p: { title: string; body: string; url?: string }) {
    if (this.reply === "throw") throw new Error("push service down");
    this.sent.push({ endpoint: d.endpoint, title: p.title, body: p.body, url: p.url });
    return this.reply;
  }
}

let db: Db;
let app: FastifyInstance;
const sms = new MemorySmsSender();
const feed = new StubProvider();
const push = new MemoryPush();
let ali = "";
let bob = "";
let aliId = 0;
let fin = "";
let ipSeq = 1;

async function login(phone: string) {
  const remoteAddress = `10.8.0.${ipSeq++}`;
  await app.inject({ method: "POST", url: "/v1/auth/otp", payload: { phone }, remoteAddress });
  const r = await app.inject({ method: "POST", url: "/v1/auth/verify", payload: { phone, code: sms.sent.get(`+98${phone.slice(1)}`)!, acceptTerms: true, confirmAdult: true }, remoteAddress });
  return { cookie: r.cookies.find((c) => c.name === "onbet_session")!.value, id: r.json().user.id as number };
}
const api = (method: "GET" | "POST" | "PUT", url: string, payload?: object, c = ali) => app.inject({ method, url, payload, cookies: { onbet_session: c } });
const admin = (url: string, payload: object) => app.inject({ method: "POST", url, payload, cookies: { onbet_admin: fin } });
const ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc123";

before(async () => {
  db = await freshDb();
  const soon = new Date(Date.now() + 6 * 3_600_000);
  feed.events = [event("N1", "upcoming", soon), event("N2", "upcoming", soon)];
  feed.markets.set("N1", [oneXTwo(2.0, 3.0, 4.0)]);
  feed.markets.set("N2", [oneXTwo(1.5, 4.0, 6.0)]);
  const sync = new SyncService(db, feed, { marginPercent: 0 });
  await sync.syncEvents("soccer");
  await sync.syncOdds((await db.event.findMany()).map((e) => e.id));
  app = await buildApp({ db, staleLiveSeconds: 90, sms, pushSender: push, require2fa: true, config: { payments: { sandbox: true, minDeposit: 50_000, minWithdrawal: 100_000 } } });
  const a = await login("09128880001");
  ali = a.cookie;
  aliId = a.id;
  bob = (await login("09128880002")).cookie;
  const p = (await api("POST", "/v1/wallet/deposits", { amount: 1_000_000 })).json();
  await api("POST", `/v1/payments/${p.id}/sandbox`, { result: "success" });

  const secret = generateTotpSecret();
  await db.adminUser.create({ data: { email: "root8@onbet.test", name: "Root", role: "superadmin", passwordHash: await hashPassword("Pw-123456789"), totpSecret: secret } });
  const r = await app.inject({ method: "POST", url: "/admin/v1/auth/login", payload: { email: "root8@onbet.test", password: "Pw-123456789", code: totp(secret) } });
  fin = r.cookies.find((c) => c.name === "onbet_admin")!.value;
});
after(async () => {
  await app.close();
  await db.$disconnect();
});

const outcome = async (ev: string, out: string) => (await db.outcome.findFirstOrThrow({ where: { externalId: out, market: { externalId: "101", event: { externalId: ev } } } })).id;
const bet = async (ev: string, out: string, odds: number) =>
  (await api("POST", "/v1/bets", { type: "single", stake: 100_000, selections: [{ outcomeId: await outcome(ev, out), odds }] })).json().bets[0].id as number;

test("push endpoints: only public https push services are accepted", async () => {
  assert.equal(isValidPushEndpoint(ENDPOINT), true);
  for (const bad of ["http://fcm.googleapis.com/x", "https://localhost/x", "https://10.0.0.5/x", "https://[::1]/x", "https://db.internal/x", "not a url"]) assert.equal(isValidPushEndpoint(bad), false, bad);
  assert.deepEqual((await api("GET", "/v1/push/config")).json(), { enabled: true, publicKey: "BTestPublicKey", app: true });
  assert.equal((await api("POST", "/v1/push/subscribe", { endpoint: "https://127.0.0.1/hook", keys: { p256dh: "k", auth: "a" } })).json().error, "invalid_endpoint");
  const ok = await api("POST", "/v1/push/subscribe", { endpoint: ENDPOINT, keys: { p256dh: "BKey", auth: "Auth" } });
  assert.equal(ok.json().platform, "web");
  assert.equal(await db.device.count(), 1);
  assert.equal((await app.inject({ method: "POST", url: "/v1/push/subscribe", payload: { endpoint: ENDPOINT, keys: { p256dh: "k", auth: "a" } } })).statusCode, 401);
});

test("settlement notifies after payout: bell + push; prefs and dead subscriptions respected", async () => {
  const won = await bet("N1", "101", 2);
  const lost = await bet("N2", "103", 6);
  feed.settlements.set("N1", [{ marketId: "101", outcomeId: "101", result: "win" }]);
  feed.settlements.set("N2", [{ marketId: "101", outcomeId: "101", result: "win" }, { marketId: "101", outcomeId: "103", result: "lose" }]);
  await db.event.updateMany({ where: { externalId: "N1" }, data: { status: "finished" } });
  const notify = new NotificationService(db, push);
  await new SettlementService(db, feed, undefined, notify).settleDue();

  const bell = (await api("GET", "/v1/notifications")).json();
  assert.equal(bell.unread, 1);
  assert.deepEqual([bell.items[0].type, bell.items[0].title, bell.items[0].url], ["bet_won", "🏆 شرط شما برد!", "/bets"]);
  assert.match(bell.items[0].body, new RegExp(`#${won}.*200,000`));
  assert.deepEqual(push.sent.map((s) => [s.endpoint, s.title]), [[ENDPOINT, "🏆 شرط شما برد!"]]);

  // bets category off: still in the bell, not pushed
  assert.deepEqual((await api("PUT", "/v1/notification-prefs", { bets: false })).json(), { bets: false, payments: true, account: true });
  assert.deepEqual((await api("PUT", "/v1/notification-prefs", { bets: false, promos: true })).json(), { bets: false, payments: true, account: true }, "unknown categories are ignored");
  await db.event.updateMany({ where: { externalId: "N2" }, data: { status: "finished" } });
  await new SettlementService(db, feed, undefined, notify).settleDue();
  const bell2 = (await api("GET", "/v1/notifications")).json();
  assert.equal(bell2.items[0].type, "bet_lost");
  assert.match(bell2.items[0].body, new RegExp(`#${lost}`));
  assert.equal(push.sent.length, 1, "not pushed while bets are off");
  await api("PUT", "/v1/notification-prefs", { bets: true });

  // mark read: only own notifications
  const ids = bell2.items.map((i: { id: number }) => i.id);
  assert.equal((await api("POST", "/v1/notifications/read", { ids }, bob)).json().unread, 0);
  assert.equal((await api("GET", "/v1/notifications")).json().unread, 2, "bob cannot mark ali's as read");
  assert.equal((await api("POST", "/v1/notifications/read", { all: true })).json().unread, 0);

  // a push service that says the subscription is gone -> device removed
  push.reply = "gone";
  await notify.notify(aliId, { category: "bets", type: "test", title: "t", body: "b" });
  assert.equal(await db.device.count(), 0);
  push.reply = "ok";
});

test("admin actions notify: withdrawal approve/reject, KYC review, bet void; a broken push service never breaks them", async () => {
  await api("POST", "/v1/push/subscribe", { endpoint: ENDPOINT, keys: { p256dh: "BKey", auth: "Auth" } });
  await db.kycProfile.create({ data: { userId: aliId, firstName: "علی", lastName: "رضایی", nationalId: "0012345679", birthDate: new Date("1990-01-01"), status: "pending", submittedAt: new Date() } });
  assert.equal((await admin(`/admin/v1/kyc/${aliId}/review`, { decision: "approve" })).statusCode, 200);

  const w = async (amount: number) => (await api("POST", "/v1/wallet/withdrawals", { amount, iban: "IR820540102680020817909002" })).json().id as string;
  const w1 = await w(150_000);
  const w2 = await w(120_000);
  assert.equal((await admin(`/admin/v1/withdrawals/${w1}/approve`, { reference: "BANK-123" })).statusCode, 200);
  push.reply = "throw"; // push provider down: the review must still succeed
  const rej = await admin(`/admin/v1/withdrawals/${w2}/reject`, { reason: "شبا به نام شما نیست" });
  assert.equal(rej.statusCode, 200);
  push.reply = "ok";

  const items = (await api("GET", "/v1/notifications")).json().items as { type: string; body: string }[];
  assert.deepEqual(items.slice(0, 3).map((i) => i.type), ["withdrawal_rejected", "withdrawal_approved", "kyc_verified"]);
  assert.match(items[0]!.body, /120,000.*شبا به نام شما نیست/);
  assert.match(items[1]!.body, /150,000/);
  assert.ok(push.sent.some((s) => s.title === "✅ برداشت تأیید شد"));
});

test("admin void notifies; app version is public", async () => {
  feed.events.push(event("N3", "upcoming", new Date(Date.now() + 6 * 3_600_000)));
  feed.markets.set("N3", [oneXTwo(2.0, 3.0, 4.0)]);
  const sync = new SyncService(db, feed, { marginPercent: 0 });
  await sync.syncEvents("soccer");
  await sync.syncOdds([(await db.event.findFirstOrThrow({ where: { externalId: "N3" } })).id]);
  const id = await bet("N3", "101", 2);
  assert.equal((await admin(`/admin/v1/bets/${id}/void`, { reason: "خطای ضریب" })).statusCode, 200);
  const top = (await api("GET", "/v1/notifications")).json().items[0];
  assert.deepEqual([top.type, top.title], ["bet_void", "↩ برگشت مبلغ شرط"]);
  assert.match(top.body, /100,000/);

  const v = (await app.inject("/v1/app/version")).json();
  assert.deepEqual(Object.keys(v).sort(), ["apkUrl", "latestVersion", "minVersion"]);
});
