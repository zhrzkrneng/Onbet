import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { SyncService } from "../src/sync/sync.service.js";
import { event, freshDb, oneXTwo, StubProvider, totals } from "./helpers.js";
import type { Db } from "../src/db.js";

let db: Db;
let app: FastifyInstance;
let clock = new Date();
const ids: Record<string, number> = {};

before(async () => {
  db = await freshDb();
  const feed = new StubProvider();
  const soon = new Date(Date.now() + 3_600_000);
  feed.events = [event("live1", "live", new Date()), event("up1", "upcoming", soon), event("up2", "upcoming", soon, "17"), event("fin1", "finished", new Date(Date.now() - 9e6))];
  feed.markets.set("live1", [oneXTwo(2.0, 3.5, 4.0), totals(1.8, 2.0)]);
  feed.markets.set("up1", [oneXTwo(1.5, 4.0, 6.0)]);
  const sync = new SyncService(db, feed, { marginPercent: 0 });
  await sync.syncEvents("soccer");
  for (const e of await db.event.findMany()) ids[e.externalId] = e.id;
  await sync.syncOdds([ids.live1!, ids.up1!]);
  await db.event.update({ where: { id: ids.live1! }, data: { scoreHome: 2, scoreAway: 1 } });
  clock = new Date();
  app = await buildApp({ db, staleLiveSeconds: 90, now: () => clock });
});
after(async () => {
  await app.close();
  await db.$disconnect();
});

test("GET /health", async () => {
  const r = await app.inject("/health");
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.json(), { ok: true });
});

test("GET /v1/sports returns live/upcoming counts", async () => {
  const body = (await app.inject("/v1/sports")).json();
  const soccer = body.find((s: { slug: string }) => s.slug === "soccer");
  assert.equal(soccer.live, 1);
  assert.equal(soccer.upcoming, 2);
});

test("GET /v1/sports/:slug/leagues and 404", async () => {
  const leagues = (await app.inject("/v1/sports/soccer/leagues")).json();
  assert.equal(leagues.length, 2);
  assert.equal((await app.inject("/v1/sports/curling/leagues")).statusCode, 404);
});

test("GET /v1/events lists live first with main 1X2 market and score", async () => {
  const body = (await app.inject("/v1/events?sport=soccer")).json();
  assert.equal(body.total, 3); // finished excluded by default
  const first = body.items[0];
  assert.equal(first.status, "live");
  assert.deepEqual(first.score, { home: 2, away: 1 });
  assert.equal(first.marketsCount, 2);
  assert.deepEqual(first.mainMarket.outcomes.map((o: { name: string; odds: number }) => [o.name, o.odds]), [["1", 2], ["X", 3.5], ["2", 4]]);
  const noOdds = body.items.find((e: { id: number }) => e.id === ids.up2);
  assert.equal(noOdds.mainMarket, null);
});

test("GET /v1/events filters by status and league, validates input", async () => {
  const live = (await app.inject("/v1/events?status=live")).json();
  assert.deepEqual(live.items.map((e: { id: number }) => e.id), [ids.live1]);
  const fin = (await app.inject("/v1/events?status=finished")).json();
  assert.equal(fin.total, 1);
  const pl = await db.league.findFirstOrThrow({ where: { externalId: "17" } });
  const byLeague = (await app.inject(`/v1/events?league=${pl.id}`)).json();
  assert.deepEqual(byLeague.items.map((e: { id: number }) => e.id), [ids.up2]);
  assert.equal((await app.inject("/v1/events?status=bogus")).statusCode, 400);
  assert.equal((await app.inject("/v1/events?limit=abc")).statusCode, 400);
});

test("GET /v1/events/:id returns all markets, main first; hidden event is 404", async () => {
  const body = (await app.inject(`/v1/events/${ids.live1}`)).json();
  assert.deepEqual(body.markets.map((m: { key: string }) => m.key), ["101", "1010"]);
  assert.equal(body.markets[1].line, 2.5);
  assert.equal(body.markets[0].suspended, false);

  await db.event.update({ where: { id: ids.up1! }, data: { hidden: true } });
  assert.equal((await app.inject(`/v1/events/${ids.up1}`)).statusCode, 404);
  await db.event.update({ where: { id: ids.up1! }, data: { hidden: false } });
  assert.equal((await app.inject("/v1/events/999999")).statusCode, 404);
});

test("live markets become suspended when odds are stale", async () => {
  clock = new Date(Date.now() + 120_000); // 2 minutes later, no new sync
  const body = (await app.inject(`/v1/events/${ids.live1}`)).json();
  assert.ok(body.markets.every((m: { suspended: boolean; outcomes: { active: boolean }[] }) => m.suspended && m.outcomes.every((o) => !o.active)));
  // upcoming events are not affected by the live staleness rule
  const up = (await app.inject(`/v1/events/${ids.up1}`)).json();
  assert.equal(up.markets[0].suspended, false);
  clock = new Date();
});

test("upcoming event past its kick-off time is suspended until confirmed live", async () => {
  clock = new Date(Date.now() + 2 * 3_600_000); // up1 kicks off in 1h; jump 2h ahead
  const body = (await app.inject(`/v1/events/${ids.up1}`)).json();
  assert.equal(body.status, "upcoming");
  assert.ok(body.markets.every((m: { suspended: boolean; outcomes: { active: boolean }[] }) => m.suspended && m.outcomes.every((o) => !o.active)));
  const list = (await app.inject("/v1/events?status=upcoming")).json();
  const row = list.items.find((e: { id: number }) => e.id === ids.up1);
  assert.equal(row.mainMarket.suspended, true);
  clock = new Date();
});
