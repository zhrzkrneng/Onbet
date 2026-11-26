import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { SyncService } from "../src/sync/sync.service.js";
import { event, freshDb, oneXTwo, StubProvider, totals } from "./helpers.js";
import type { Db } from "../src/db.js";

let db: Db;
before(async () => {
  db = await freshDb();
});
after(async () => {
  await db.$disconnect();
});

test("syncEvents creates sport, league, teams and events; is idempotent", async () => {
  const feed = new StubProvider();
  const t0 = new Date(Date.now() + 3_600_000);
  feed.events = [event("e1", "live", new Date()), event("e2", "upcoming", t0), event("e3", "upcoming", t0, "17")];
  const sync = new SyncService(db, feed, { marginPercent: 3 });

  const r = await sync.syncEvents("soccer");
  assert.equal(r.items, 3);
  await sync.syncEvents("soccer");
  assert.equal(await db.event.count(), 3);
  assert.equal(await db.league.count(), 2);
  assert.equal(await db.team.count(), 6);
  assert.equal(await db.sport.count(), 2);
  const runs = await db.syncRun.findMany({ where: { kind: "events:soccer" } });
  assert.ok(runs.length === 2 && runs.every((x) => x.ok));
});

test("syncOdds applies margin (league override wins) and records history only on change", async () => {
  const feed = new StubProvider();
  feed.events = [event("e1", "live", new Date()), event("e3", "upcoming", new Date(Date.now() + 3_600_000), "17")];
  feed.markets.set("e1", [oneXTwo(2.0, 3.5, 4.0), totals(1.8, 2.0)]);
  feed.markets.set("e3", [oneXTwo(2.0, 3.5, 4.0)]);
  const sync = new SyncService(db, feed, { marginPercent: 5 });
  await sync.syncEvents("soccer");
  const pl = await db.league.findFirstOrThrow({ where: { externalId: "17" } });
  await db.league.update({ where: { id: pl.id }, data: { marginPercent: 0 } });

  const e1 = await db.event.findFirstOrThrow({ where: { externalId: "e1" } });
  const e3 = await db.event.findFirstOrThrow({ where: { externalId: "e3" } });
  await sync.syncOdds([e1.id, e3.id]);

  const home1 = await db.outcome.findFirstOrThrow({ where: { externalId: "101", market: { eventId: e1.id } } });
  assert.equal(Number(home1.sourceOdds), 2.0);
  assert.equal(Number(home1.odds), 1.9); // 2.0 / 1.05 = 1.904 -> 1.90
  const home3 = await db.outcome.findFirstOrThrow({ where: { externalId: "101", market: { eventId: e3.id } } });
  assert.equal(Number(home3.odds), 2.0); // league margin 0 overrides global 5

  const histBefore = await db.oddsHistory.count();
  await sync.syncOdds([e1.id]); // unchanged prices
  assert.equal(await db.oddsHistory.count(), histBefore);

  feed.markets.set("e1", [oneXTwo(2.2, 3.5, 4.0)]); // home price moves, totals market disappears
  await sync.syncOdds([e1.id]);
  assert.equal(await db.oddsHistory.count(), histBefore + 1);
  const totalsRow = await db.market.findFirstOrThrow({ where: { eventId: e1.id, externalId: "1010" } });
  assert.equal(totalsRow.suspended, true);
  const ev = await db.event.findUniqueOrThrow({ where: { id: e1.id } });
  assert.ok(ev.oddsSyncedAt);
});

test("pickOddsTargets prefers live, then soonest upcoming; skips hidden and disabled leagues", async () => {
  const feed = new StubProvider();
  const soon = new Date(Date.now() + 3_600_000);
  const later = new Date(Date.now() + 7_200_000);
  feed.events = [event("e1", "live", new Date()), event("e2", "upcoming", later), event("e3", "upcoming", soon, "17"), event("e4", "upcoming", soon)];
  const sync = new SyncService(db, feed, { marginPercent: 3 });
  await sync.syncEvents("soccer");
  const id = async (x: string) => (await db.event.findFirstOrThrow({ where: { externalId: x } })).id;
  await db.event.update({ where: { id: await id("e4") }, data: { hidden: true } });

  const picked = await sync.pickOddsTargets(2);
  assert.deepEqual(picked, [await id("e1"), await id("e3")]);

  await db.league.updateMany({ where: { externalId: "17" }, data: { enabled: false } });
  assert.deepEqual(await sync.pickOddsTargets(2), [await id("e1"), await id("e2")]);
  await db.league.updateMany({ data: { enabled: true } });
  assert.deepEqual(await sync.pickOddsTargets(0), []);
});

test("failed sync is recorded with its error", async () => {
  const feed = new StubProvider();
  const sync = new SyncService(db, feed, { marginPercent: 3 });
  await assert.rejects(() => sync.syncEvents("curling"), /unknown sport/);
  const run = await db.syncRun.findFirstOrThrow({ where: { kind: "events:curling" } });
  assert.equal(run.ok, false);
  assert.match(run.error ?? "", /unknown sport/);
});

test("plans without in-play access: a 403 on a live event is skipped, remembered, and live events are no longer picked", async () => {
  const feed = new StubProvider();
  feed.events = [event("L1", "live", new Date()), event("U1", "upcoming", new Date(Date.now() + 3_600_000))];
  feed.markets.set("U1", [oneXTwo(2, 3, 4)]);
  const orig = feed.getMarkets.bind(feed);
  feed.getMarkets = async (id: string) => {
    if (id === "L1") throw Object.assign(new Error("No bookmakers with live access found."), { status: 403, code: "RESTRICTED_ACCESS" });
    return orig(id);
  };
  const sync = new SyncService(db, feed, { marginPercent: 0 });
  await sync.syncEvents("soccer");
  const id = async (x: string) => (await db.event.findFirstOrThrow({ where: { externalId: x } })).id;
  assert.equal((await sync.pickOddsTargets(5))[0], await id("L1"), "live first while access is unknown");
  const r = await sync.syncOdds([await id("L1"), await id("U1")]);
  assert.equal(r.items, 3, "upcoming event still priced");
  assert.equal(await sync.liveRestricted(), true);
  assert.ok(!(await sync.pickOddsTargets(5)).includes(await id("L1")));
  await sync.setLiveRestricted(false);
  // other feed errors still fail the run
  feed.getMarkets = async () => {
    throw Object.assign(new Error("boom"), { status: 500, code: "INTERNAL_ERROR" });
  };
  const u1 = await id("U1");
  await assert.rejects(() => sync.syncOdds([u1]), /boom/);
});
