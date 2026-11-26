import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { MemorySmsSender } from "../src/auth/sms.js";
import { SyncService } from "../src/sync/sync.service.js";
import { SettlementService, betOutcome } from "../src/settlement/service.js";
import { event, freshDb, oneXTwo, StubProvider, totals } from "./helpers.js";
import type { Db } from "../src/db.js";

let db: Db;
let app: FastifyInstance;
const sms = new MemorySmsSender();
const feed = new StubProvider();
let clock = new Date();
let cookie = "";
const ids: Record<string, number> = {};
const outcome = async (ev: string, market: string, out: string) =>
  (await db.outcome.findFirstOrThrow({ where: { externalId: out, market: { externalId: market, event: { externalId: ev } } } })).id;

async function login(phone: string): Promise<string> {
  await app.inject({ method: "POST", url: "/v1/auth/otp", payload: { phone } });
  const r = await app.inject({ method: "POST", url: "/v1/auth/verify", payload: { phone, code: sms.sent.get(`+98${phone.slice(1)}`)!, acceptTerms: true, confirmAdult: true } });
  return r.cookies.find((c) => c.name === "onbet_session")!.value;
}
const api = (method: "GET" | "POST", url: string, payload?: object, c = cookie) => app.inject({ method, url, payload, cookies: { onbet_session: c } });

async function deposit(amount: number, c = cookie) {
  const p = (await api("POST", "/v1/wallet/deposits", { amount }, c)).json();
  return api("POST", `/v1/payments/${p.id}/sandbox`, { result: "success" }, c);
}
const balance = async (c = cookie) => (await api("GET", "/v1/wallet", undefined, c)).json().balance as number;

before(async () => {
  db = await freshDb();
  const soon = new Date(Date.now() + 3_600_000);
  feed.events = [event("A", "upcoming", soon), event("B", "upcoming", soon, "17"), event("C", "upcoming", soon)];
  feed.markets.set("A", [oneXTwo(2.0, 3.5, 4.0), totals(1.8, 2.0)]);
  feed.markets.set("B", [oneXTwo(1.5, 4.0, 6.0)]);
  feed.markets.set("C", [oneXTwo(3.0, 3.0, 2.5)]);
  const sync = new SyncService(db, feed, { marginPercent: 0 });
  await sync.syncEvents("soccer");
  for (const e of await db.event.findMany()) ids[e.externalId] = e.id;
  await sync.syncOdds(Object.values(ids));
  app = await buildApp({ db, staleLiveSeconds: 90, sms, now: () => clock, config: { payments: { sandbox: true, minDeposit: 50_000, minWithdrawal: 100_000 } } });
  cookie = await login("09121112233");
});
after(async () => {
  await app.close();
  await db.$disconnect();
});

test("sandbox deposit credits once (idempotent) and writes the ledger", async () => {
  assert.equal((await api("POST", "/v1/wallet/deposits", { amount: 1000 })).json().error, "invalid_amount");
  const p = (await api("POST", "/v1/wallet/deposits", { amount: 1_000_000 })).json();
  assert.equal(p.status, "pending");
  assert.equal(p.payUrl, `/pay/sandbox/${p.id}`);
  const r1 = await api("POST", `/v1/payments/${p.id}/sandbox`, { result: "success" });
  assert.equal(r1.json().status, "succeeded");
  const r2 = await api("POST", `/v1/payments/${p.id}/sandbox`, { result: "success" });
  assert.equal(r2.json().status, "succeeded");
  const w = (await api("GET", "/v1/wallet")).json();
  assert.equal(w.balance, 1_000_000);
  assert.equal(w.entries.length, 1);
  assert.equal(w.entries[0].type, "deposit");

  // another user cannot complete or read my payment
  const other = await login("09124445566");
  assert.equal((await api("POST", `/v1/payments/${p.id}/sandbox`, { result: "success" }, other)).statusCode, 404);
  assert.equal((await api("GET", `/v1/payments/${p.id}`, undefined, other)).statusCode, 404);
  assert.equal(await balance(other), 0);

  // cancelled deposit does not credit
  const c = (await api("POST", "/v1/wallet/deposits", { amount: 60_000 })).json();
  assert.equal((await api("POST", `/v1/payments/${c.id}/sandbox`, { result: "cancel" })).json().status, "cancelled");
  assert.equal(await balance(), 1_000_000);
});

test("multi bet: debits stake, stores odds at placement, idempotency key", async () => {
  const a1 = await outcome("A", "101", "101");
  const b1 = await outcome("B", "101", "101");
  const body = { type: "multi", stake: 100_000, selections: [{ outcomeId: a1, odds: 2.0 }, { outcomeId: b1, odds: 1.5 }], idempotencyKey: "slip-1" };
  const r = await api("POST", "/v1/bets", body);
  assert.equal(r.statusCode, 201, r.body);
  const bet = r.json().bets[0];
  assert.equal(bet.totalOdds, 3);
  assert.equal(bet.potentialWin, 300_000);
  assert.equal(bet.selections[0].pick, "Home A");
  assert.equal(await balance(), 900_000);

  const replay = await api("POST", "/v1/bets", body);
  assert.equal(replay.statusCode, 200);
  assert.equal(replay.json().replayed, true);
  assert.equal(await balance(), 900_000, "replay does not charge twice");
});

test("single bets: one bet per selection, total stake charged", async () => {
  const a2 = await outcome("A", "1010", "1010");
  const c1 = await outcome("C", "101", "101");
  const r = await api("POST", "/v1/bets", { type: "single", stake: 50_000, selections: [{ outcomeId: a2, odds: 1.8 }, { outcomeId: c1, odds: 3.0 }] });
  assert.equal(r.statusCode, 201);
  assert.equal(r.json().bets.length, 2);
  assert.equal(await balance(), 800_000);
});

test("bet validation: odds changed, accept changes, insufficient balance, limits, same event", async () => {
  const a1 = await outcome("A", "101", "101");
  const a3 = await outcome("A", "101", "103");
  const b1 = await outcome("B", "101", "101");

  const changed = await api("POST", "/v1/bets", { type: "single", stake: 20_000, selections: [{ outcomeId: a1, odds: 2.2 }] });
  assert.equal(changed.statusCode, 409);
  assert.deepEqual(changed.json(), { error: "odds_changed", changes: [{ outcomeId: a1, odds: 2 }] });

  const accepted = await api("POST", "/v1/bets", { type: "single", stake: 20_000, selections: [{ outcomeId: a1, odds: 2.2 }], acceptOddsChanges: true });
  assert.equal(accepted.statusCode, 201);
  assert.equal(accepted.json().bets[0].totalOdds, 2, "placed at the server's current odds");

  const poor = await api("POST", "/v1/bets", { type: "single", stake: 10_000_000, selections: [{ outcomeId: b1, odds: 1.5 }] });
  assert.equal(poor.statusCode, 402);
  assert.equal(poor.json().error, "insufficient_balance");

  assert.equal((await api("POST", "/v1/bets", { type: "single", stake: 5_000, selections: [{ outcomeId: b1, odds: 1.5 }] })).json().error, "stake_too_low");
  assert.equal((await api("POST", "/v1/bets", { type: "multi", stake: 20_000, selections: [{ outcomeId: a1, odds: 2 }, { outcomeId: a3, odds: 4 }] })).json().error, "same_event_in_multi");
  assert.equal((await api("POST", "/v1/bets", { type: "multi", stake: 20_000, selections: [{ outcomeId: a1, odds: 2 }] })).json().error, "multi_needs_two");
  assert.equal(await balance(), 780_000);
});

test("suspended or started markets cannot be bet on", async () => {
  const b1 = await outcome("B", "101", "101");
  await db.market.updateMany({ where: { event: { externalId: "B" } }, data: { suspended: true } });
  const r = await api("POST", "/v1/bets", { type: "single", stake: 20_000, selections: [{ outcomeId: b1, odds: 1.5 }] });
  assert.equal(r.statusCode, 409);
  assert.deepEqual(r.json(), { error: "selection_unavailable", outcomeIds: [b1] });
  await db.market.updateMany({ where: { event: { externalId: "B" } }, data: { suspended: false } });

  clock = new Date(Date.now() + 2 * 3_600_000); // past kick-off, never confirmed live
  const late = await api("POST", "/v1/bets", { type: "single", stake: 20_000, selections: [{ outcomeId: b1, odds: 1.5 }] });
  assert.equal(late.json().error, "selection_unavailable");
  clock = new Date();
  assert.equal(await balance(), 780_000);
});

test("withdrawal: IBAN check, balance hold", async () => {
  const me = await db.user.findUniqueOrThrow({ where: { phone: "+989121112233" } });
  await db.kycProfile.create({ data: { userId: me.id, firstName: "تست", lastName: "کاربر", nationalId: "0012345679", birthDate: new Date("1990-01-01"), status: "verified" } });
  assert.equal((await api("POST", "/v1/wallet/withdrawals", { amount: 200_000, iban: "IR000000000000000000000000" })).json().error, "invalid_iban");
  assert.equal((await api("POST", "/v1/wallet/withdrawals", { amount: 9_000_000, iban: "IR820540102680020817909002" })).json().error, "insufficient_balance");
  const w = await api("POST", "/v1/wallet/withdrawals", { amount: 200_000, iban: "IR820540102680020817909002" });
  assert.equal(w.statusCode, 200);
  assert.equal(w.json().status, "pending");
  assert.equal(w.json().iban, "IR8205…9002");
  const s = (await api("GET", "/v1/wallet")).json();
  assert.equal(s.balance, 580_000);
  assert.equal(s.pendingWithdrawal, 200_000);
});

test("settlement pays winners once and handles lose/void/half results", async () => {
  // Official results: A home wins, A over 2.5 loses; B home wins; C cancelled -> void
  feed.settlements = new Map([
    ["A", [{ marketId: "101", outcomeId: "101", result: "win" }, { marketId: "101", outcomeId: "103", result: "lose" }, { marketId: "1010", outcomeId: "1010", result: "lose" }]],
    ["B", [{ marketId: "101", outcomeId: "101", result: "win" }]],
  ]);
  await db.event.updateMany({ where: { externalId: { in: ["A", "B"] } }, data: { status: "finished" } });
  await db.event.updateMany({ where: { externalId: "C" }, data: { status: "cancelled" } });

  const before = await balance();
  const svc = new SettlementService(db, feed);
  const r = await svc.settleDue();
  assert.equal(r.events, 3);
  // multi A1*B1 = 3.0 x 100k = 300k; single A1 @2 x 20k = 40k; single A over lost; single C void -> 50k refund
  assert.equal(await balance(), before + 300_000 + 40_000 + 50_000);

  const again = await svc.settleDue();
  assert.equal(again.bets, 0);
  assert.equal(await balance(), before + 390_000, "settling twice does not pay twice");

  const settled = (await api("GET", "/v1/bets?status=settled")).json();
  assert.deepEqual(settled.map((b: { status: string }) => b.status).sort(), ["lost", "void", "won", "won"]);
  assert.equal((await api("GET", "/v1/bets?status=open")).json().length, 0);
});

test("concurrent bets cannot overspend the balance (row lock)", async () => {
  const soon = new Date(Date.now() + 3_600_000);
  feed.events.push(event("D", "upcoming", soon));
  feed.markets.set("D", [oneXTwo(2.0, 3.0, 4.0)]);
  const sync = new SyncService(db, feed, { marginPercent: 0 });
  await sync.syncEvents("soccer");
  const d = await db.event.findFirstOrThrow({ where: { externalId: "D" } });
  await sync.syncOdds([d.id]);
  const d1 = await outcome("D", "101", "101");

  const racer = await login("09127778899");
  await deposit(100_000, racer);
  const place = () => api("POST", "/v1/bets", { type: "single", stake: 60_000, selections: [{ outcomeId: d1, odds: 2 }] }, racer);
  const results = await Promise.all([place(), place(), place()]);
  const codes = results.map((r) => r.statusCode).sort();
  assert.deepEqual(codes, [201, 402, 402]);
  assert.equal(await balance(racer), 40_000);
  const ledgerSum = await db.ledgerEntry.aggregate({ where: { wallet: { user: { phone: "+989127778899" } } }, _sum: { amount: true } });
  assert.equal(Number(ledgerSum._sum.amount), 40_000, "ledger matches balance");
});

test("betOutcome math", () => {
  assert.deepEqual(betOutcome(100_000n, [{ result: "win", odds: 2 }, { result: "half_win", odds: 3 }]), { status: "won", payout: 400_000n });
  assert.deepEqual(betOutcome(100_000n, [{ result: "half_lose", odds: 2 }]), { status: "won", payout: 50_000n });
  assert.deepEqual(betOutcome(100_000n, [{ result: "win", odds: 2 }, { result: "lose", odds: 3 }]), { status: "lost", payout: 0n });
  assert.deepEqual(betOutcome(100_000n, [{ result: "push", odds: 2 }, { result: "void", odds: 3 }]), { status: "void", payout: 100_000n });
  assert.equal(betOutcome(100_000n, [{ result: "win", odds: 2 }, { result: "pending", odds: 3 }]), null);
});

test("settlement falls back to the final score for 1X2 when the feed's settlements fail, and isolates errors", async () => {
  const soon = new Date(Date.now() + 3_600_000);
  feed.events.push(event("E", "upcoming", soon), event("F", "upcoming", soon), event("G", "upcoming", soon));
  for (const id of ["E", "F", "G"]) feed.markets.set(id, [oneXTwo(2.0, 3.0, 4.0)]);
  const sync = new SyncService(db, feed, { marginPercent: 0 });
  await sync.syncEvents("soccer");
  const evs = await db.event.findMany({ where: { externalId: { in: ["E", "F", "G"] } } });
  await sync.syncOdds(evs.map((e) => e.id));

  const punter = cookie;
  const start = await balance(punter);
  const bet = async (ev: string, out: string, odds: number) =>
    (await api("POST", "/v1/bets", { type: "single", stake: 20_000, selections: [{ outcomeId: await outcome(ev, "101", out), odds }] }, punter)).json().bets[0].id as number;
  const eDraw = await bet("E", "102", 3);
  const eHome = await bet("E", "101", 2);
  const fHome = await bet("F", "101", 2);
  const gAway = await bet("G", "103", 4);

  // E: settlements endpoint fails, score known (2-2) -> draw wins via fallback
  // F: settlements fail and no score anywhere -> stays open, counted as error
  // G: no official settlements, score fetched from feed (0-1) -> away wins
  await db.event.updateMany({ where: { externalId: "E" }, data: { status: "finished", scoreHome: 2, scoreAway: 2 } });
  await db.event.updateMany({ where: { externalId: { in: ["F", "G"] } }, data: { status: "finished" } });
  feed.scores.set("G", { eventId: "G", home: 0, away: 1, periods: [] });
  const down = new StubProvider();
  Object.assign(down, { scores: feed.scores });
  down.getSettlements = async (id: string) => {
    if (id === "G") return [];
    throw new Error("OddsPapi 500 INTERNAL_ERROR");
  };
  const r = await new SettlementService(db, down).settleDue();
  assert.equal(r.errors, 1);
  const status = async (id: number) => (await db.bet.findUniqueOrThrow({ where: { id } })).status;
  assert.deepEqual([await status(eDraw), await status(eHome), await status(fHome), await status(gAway)], ["won", "lost", "open", "won"]);
  assert.equal(await balance(punter), start - 80_000 + 60_000 + 80_000);
  const g = await db.event.findFirstOrThrow({ where: { externalId: "G" } });
  assert.deepEqual([g.scoreHome, g.scoreAway], [0, 1], "fetched score is stored");
});
