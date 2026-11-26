import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { generateTotpSecret, hashPassword, totp } from "../src/admin/crypto.js";
import { SyncService } from "../src/sync/sync.service.js";
import { tehranDayStart } from "../src/time.js";
import { event, freshDb, oneXTwo, StubProvider } from "./helpers.js";
import type { Db } from "../src/db.js";

let db: Db;
let app: FastifyInstance;
const feed = new StubProvider();
const clock = new Date();
let cms = "";

before(async () => {
  db = await freshDb();
  const soon = new Date(clock.getTime() + 3_600_000);
  const today = tehranDayStart(clock);
  const yesterday = new Date(today.getTime() - 12 * 3_600_000);
  feed.events = [
    { ...event("A", "upcoming", soon), home: { id: "rm", name: "Real Madrid" }, away: { id: "bar", name: "Barcelona" }, leagueName: "LaLiga", leagueId: "8" },
    { ...event("B", "live", new Date(clock.getTime() - 1_800_000)), home: { id: "ars", name: "Arsenal" }, away: { id: "che", name: "Chelsea" }, leagueName: "Premier League", leagueId: "17" },
    { ...event("C", "upcoming", yesterday), home: { id: "juv", name: "Juventus" }, away: { id: "mil", name: "AC Milan" }, leagueName: "Serie A", leagueId: "23" },
    { ...event("D", "upcoming", yesterday), home: { id: "psg", name: "PSG" }, away: { id: "om", name: "Marseille" }, leagueName: "Ligue 1", leagueId: "34" },
  ];
  feed.markets.set("A", [oneXTwo(2.1, 3.4, 3.2)]);
  const sync = new SyncService(db, feed, { marginPercent: 0 });
  await sync.syncEvents("soccer");
  const a = await db.event.findFirstOrThrow({ where: { externalId: "A" } });
  await sync.syncOdds([a.id]);
  app = await buildApp({ db, staleLiveSeconds: 90, now: () => clock, require2fa: true });

  const secret = generateTotpSecret();
  await db.adminUser.create({ data: { email: "cms@onbet.test", name: "CMS", role: "content", passwordHash: await hashPassword("Pw-123456789"), totpSecret: secret } });
  const r = await app.inject({ method: "POST", url: "/admin/v1/auth/login", payload: { email: "cms@onbet.test", password: "Pw-123456789", code: totp(secret) } });
  cms = r.cookies.find((c) => c.name === "onbet_admin")!.value;
});
after(async () => {
  await app.close();
  await db.$disconnect();
});

test("search finds live/upcoming events by team or league (case-insensitive) and leagues", async () => {
  const r = (await app.inject("/v1/search?q=madrid")).json();
  assert.deepEqual(r.events.map((e: { home: { name: string } }) => e.home.name), ["Real Madrid"]);
  assert.deepEqual(r.events[0].mainMarket.outcomes.map((o: { odds: number }) => o.odds), [2.1, 3.4, 3.2]);
  assert.deepEqual((await app.inject("/v1/search?q=CHELSEA")).json().events.map((e: { status: string }) => e.status), ["live"]);
  assert.deepEqual((await app.inject("/v1/search?q=premier")).json().leagues.map((l: { name: string }) => l.name), ["Premier League"]);
  assert.deepEqual((await app.inject("/v1/search?q=m")).json(), { events: [], leagues: [] }, "needs 2+ characters");
  // hidden events are never searchable
  await db.event.updateMany({ where: { externalId: "A" }, data: { hidden: true } });
  assert.equal((await app.inject("/v1/search?q=madrid")).json().events.length, 0);
  await db.event.updateMany({ where: { externalId: "A" }, data: { hidden: false } });
  assert.equal((await app.inject("/v1/search")).statusCode, 400);
});

test("syncResults updates statuses from the feed and fetches scores (events with bets first)", async () => {
  feed.events = feed.events.map((e) => (e.id === "C" ? { ...e, status: "finished" } : e.id === "D" ? { ...e, status: "cancelled" } : e));
  feed.scores.set("C", { eventId: "C", home: 2, away: 1, periods: [] });
  const r = await new SyncService(db, feed, { marginPercent: 0 }).syncResults("soccer", 3);
  assert.equal(r.items, 3, "2 status changes + 1 score");
  const c = await db.event.findFirstOrThrow({ where: { externalId: "C" } });
  assert.equal(c.status, "finished");
  assert.deepEqual([c.scoreHome, c.scoreAway], [2, 1]);
  assert.equal((await db.event.findFirstOrThrow({ where: { externalId: "D" } })).status, "cancelled");
});

test("results lists finished/cancelled events of a Tehran day", async () => {
  const yesterday = (await app.inject("/v1/results?day=1")).json();
  const byTeam = Object.fromEntries(yesterday.items.map((e: { home: { name: string }; status: string; score: unknown }) => [e.home.name, [e.status, e.score]]));
  assert.deepEqual(byTeam, { Juventus: ["finished", { home: 2, away: 1 }], PSG: ["cancelled", null] });
  assert.equal((await app.inject("/v1/results?day=0")).json().items.length, 0);
  assert.equal((await app.inject("/v1/results?day=9")).statusCode, 400);
});

test("admin sync run: provider outage returns 502 feed_unavailable instead of 500", async () => {
  const down = new StubProvider();
  down.listEvents = async () => {
    throw new Error("fetch failed: Connect Timeout Error");
  };
  const app2 = await buildApp({ db, staleLiveSeconds: 90, now: () => clock, feed: down, require2fa: true });
  const secret = generateTotpSecret();
  await db.adminUser.create({ data: { email: "ops5@onbet.test", name: "Ops", role: "operator", passwordHash: await hashPassword("Pw-123456789"), totpSecret: secret } });
  const login = await app2.inject({ method: "POST", url: "/admin/v1/auth/login", payload: { email: "ops5@onbet.test", password: "Pw-123456789", code: totp(secret) } });
  const ops = login.cookies.find((c) => c.name === "onbet_admin")!.value;
  const r = await app2.inject({ method: "POST", url: "/admin/v1/sync/run", payload: {}, cookies: { onbet_admin: ops } });
  assert.equal(r.statusCode, 502);
  assert.equal(r.json().error, "feed_unavailable");
  assert.match(r.json().detail, /Connect Timeout/);
  await app2.close();
});

test("promotions: admin CRUD with schedule and safe links; public list shows only active ones", async () => {
  const post = (payload: object) => app.inject({ method: "POST", url: "/admin/v1/promotions", payload, cookies: { onbet_admin: cms } });
  assert.equal((await post({ title: "x", description: "y", linkUrl: "javascript:alert(1)" })).statusCode, 400);
  assert.equal((await post({ title: "x" })).statusCode, 400, "description required");
  const p = (await post({ title: "بونوس خوش‌آمد", tag: "جدید", description: "۱۰۰٪ اولین واریز", terms: "حداقل واریز ۵۰ هزار تومان", linkUrl: "/wallet", sort: 1 })).json();
  await post({ title: "آینده", description: "بعداً", startsAt: new Date(clock.getTime() + 86_400_000).toISOString() });
  await post({ title: "خاموش", description: "غیرفعال", active: false });
  const pub = (await app.inject("/v1/promotions")).json();
  assert.deepEqual(pub.map((x: { title: string }) => x.title), ["بونوس خوش‌آمد"]);
  assert.equal(pub[0].terms, "حداقل واریز ۵۰ هزار تومان");

  const patched = await app.inject({ method: "PATCH", url: `/admin/v1/promotions/${p.id}`, payload: { active: false }, cookies: { onbet_admin: cms } });
  assert.equal(patched.json().active, false);
  assert.equal((await app.inject("/v1/promotions")).json().length, 0);
  assert.equal((await app.inject({ method: "DELETE", url: `/admin/v1/promotions/${p.id}`, cookies: { onbet_admin: cms } })).statusCode, 200);
  assert.equal((await app.inject("/admin/v1/promotions")).statusCode, 401);
  const audit = await db.adminAuditLog.findMany({ where: { entity: "promotion" } });
  assert.ok(audit.some((a) => a.action === "promotion.create") && audit.some((a) => a.action === "promotion.delete"));
});
