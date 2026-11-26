import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { MemorySmsSender } from "../src/auth/sms.js";
import { generateTotpSecret, hashPassword, totp } from "../src/admin/crypto.js";
import { SyncService } from "../src/sync/sync.service.js";
import { SettlementService } from "../src/settlement/service.js";
import { priceCashout, DEFAULT_CASHOUT } from "../src/cashout/service.js";
import { event, freshDb, oneXTwo, StubProvider } from "./helpers.js";
import type { Db } from "../src/db.js";

let db: Db;
let app: FastifyInstance;
const sms = new MemorySmsSender();
const feed = new StubProvider();
const clock = new Date();
let user = "";
let ops = "";

const api = (method: "GET" | "POST", url: string, payload?: object) => app.inject({ method, url, payload, cookies: { onbet_session: user } });
const admin = (method: "GET" | "PATCH", url: string, payload?: object) => app.inject({ method, url, payload, cookies: { onbet_admin: ops } });
const outcome = async (ev: string, out: string) => (await db.outcome.findFirstOrThrow({ where: { externalId: out, market: { externalId: "101", event: { externalId: ev } } } })).id;
const setOdds = async (ev: string, out: string, odds: number) => db.outcome.update({ where: { id: await outcome(ev, out) }, data: { odds } });
const balance = async () => (await api("GET", "/v1/wallet")).json().balance as number;
const place = async (body: object) => {
  const r = await api("POST", "/v1/bets", body);
  assert.equal(r.statusCode, 201, r.body);
  return r.json().bets[0].id as number;
};

before(async () => {
  db = await freshDb();
  const soon = new Date(clock.getTime() + 6 * 3_600_000);
  feed.events = [event("A", "upcoming", soon), event("B", "upcoming", soon, "17"), event("C", "upcoming", soon)];
  feed.markets.set("A", [oneXTwo(2.0, 3.0, 4.0)]);
  feed.markets.set("B", [oneXTwo(1.5, 4.0, 6.0)]);
  feed.markets.set("C", [oneXTwo(2.5, 3.0, 3.0)]);
  const sync = new SyncService(db, feed, { marginPercent: 0 });
  await sync.syncEvents("soccer");
  await sync.syncOdds((await db.event.findMany()).map((e) => e.id));
  app = await buildApp({ db, staleLiveSeconds: 90, sms, now: () => clock, require2fa: true, config: { payments: { sandbox: true, minDeposit: 50_000, minWithdrawal: 100_000 } } });

  await app.inject({ method: "POST", url: "/v1/auth/otp", payload: { phone: "09127770001" } });
  const v = await app.inject({ method: "POST", url: "/v1/auth/verify", payload: { phone: "09127770001", code: sms.sent.get("+989127770001")!, acceptTerms: true, confirmAdult: true } });
  user = v.cookies.find((c) => c.name === "onbet_session")!.value;
  const p = (await api("POST", "/v1/wallet/deposits", { amount: 1_000_000 })).json();
  await api("POST", `/v1/payments/${p.id}/sandbox`, { result: "success" });

  const secret = generateTotpSecret();
  await db.adminUser.create({ data: { email: "ops7@onbet.test", name: "Ops", role: "operator", passwordHash: await hashPassword("Pw-123456789"), totpSecret: secret } });
  const r = await app.inject({ method: "POST", url: "/admin/v1/auth/login", payload: { email: "ops7@onbet.test", password: "Pw-123456789", code: totp(secret) } });
  ops = r.cookies.find((c) => c.name === "onbet_admin")!.value;
});
after(async () => {
  await app.close();
  await db.$disconnect();
});

test("pricing: stake × placed/current odds × (1 − margin), settled legs keep their factor", () => {
  const ev = { hidden: false, status: "upcoming", startAt: new Date(clock.getTime() + 3_600_000), suspended: false, league: { enabled: true }, sport: { enabled: true } };
  const o = (id: number, odds: number) => [id, { id, odds, active: true, market: { suspended: false, syncedAt: clock, event: ev } }] as const;
  const outcomes = new Map([o(1, 1.6), o(2, 2.5)]) as never;
  const bet = (legs: { outcomeId: number; odds: number; result: string }[]) => ({ id: 1, status: "open", stake: 100_000n, selections: legs });
  assert.deepEqual(priceCashout(bet([{ outcomeId: 1, odds: 2, result: "pending" }]), outcomes, DEFAULT_CASHOUT, clock, 90), { available: true, amount: 118_700 });
  assert.deepEqual(priceCashout(bet([{ outcomeId: 9, odds: 1.5, result: "win" }, { outcomeId: 2, odds: 2.5, result: "pending" }]), outcomes, { enabled: true, marginPercent: 0 }, clock, 90), { available: true, amount: 150_000 });
  assert.deepEqual(priceCashout(bet([{ outcomeId: 9, odds: 1.5, result: "lose" }, { outcomeId: 2, odds: 2.5, result: "pending" }]), outcomes, DEFAULT_CASHOUT, clock, 90), { available: false, reason: "lost" });
  assert.deepEqual(priceCashout(bet([{ outcomeId: 9, odds: 1.5, result: "win" }]), outcomes, DEFAULT_CASHOUT, clock, 90), { available: false, reason: "settling" });
  assert.deepEqual(priceCashout(bet([{ outcomeId: 1, odds: 2, result: "pending" }]), outcomes, { enabled: false, marginPercent: 5 }, clock, 90), { available: false, reason: "disabled" });
});

test("quote follows live odds; cash-out pays once, refuses a lower value, settlement never pays again", async () => {
  const a1 = await outcome("A", "101");
  const id = await place({ type: "single", stake: 100_000, selections: [{ outcomeId: a1, odds: 2 }] });
  assert.equal(await balance(), 900_000);

  assert.deepEqual((await api("GET", `/v1/bets/${id}/cashout`)).json(), { available: true, amount: 95_000 }, "unchanged odds: stake minus 5% margin");
  await setOdds("A", "101", 1.6); // home side now more likely -> value goes up
  assert.deepEqual((await api("GET", `/v1/bets/${id}/cashout`)).json(), { available: true, amount: 118_700 });
  const open = (await api("GET", "/v1/bets?status=open")).json();
  assert.deepEqual(open.find((b: { id: number }) => b.id === id).cashout, { available: true, amount: 118_700 });

  const tooHigh = await api("POST", `/v1/bets/${id}/cashout`, { amount: 120_000 });
  assert.equal(tooHigh.statusCode, 409);
  assert.deepEqual(tooHigh.json(), { error: "cashout_changed", amount: 118_700 });

  // a lower expectation gets the (higher) current value
  const ok = await api("POST", `/v1/bets/${id}/cashout`, { amount: 110_000 });
  assert.equal(ok.statusCode, 200, ok.body);
  assert.deepEqual(ok.json(), { amount: 118_700, balance: 1_018_700 });
  const bet = await db.bet.findUniqueOrThrow({ where: { id } });
  assert.deepEqual([bet.status, Number(bet.payout)], ["cashed_out", 118_700]);
  const entry = await db.ledgerEntry.findFirstOrThrow({ where: { type: "bet_cashout" } });
  assert.deepEqual([Number(entry.amount), entry.refId], [118_700, String(id)]);

  const again = await api("POST", `/v1/bets/${id}/cashout`, { amount: 1_000 });
  assert.deepEqual(again.json(), { error: "cashout_unavailable", reason: "not_open" });

  // the match then finishes as a home win: settlement must not pay the cashed-out bet
  feed.settlements.set("A", [{ marketId: "101", outcomeId: "101", result: "win" }]);
  await db.event.updateMany({ where: { externalId: "A" }, data: { status: "finished" } });
  await new SettlementService(db, feed).settleDue();
  assert.equal(await balance(), 1_018_700);
  assert.equal((await db.bet.findUniqueOrThrow({ where: { id } })).status, "cashed_out");
  const settled = (await api("GET", "/v1/bets?status=settled")).json();
  assert.equal(settled.find((b: { id: number }) => b.id === id).status, "cashed_out");
});

test("multi with a won leg, suspended and lost legs, concurrent cash-out", async () => {
  const b1 = await outcome("B", "101");
  const c1 = await outcome("C", "101");
  const id = await place({ type: "multi", stake: 50_000, selections: [{ outcomeId: b1, odds: 1.5 }, { outcomeId: c1, odds: 2.5 }] });
  await db.betSelection.updateMany({ where: { betId: id, outcomeId: b1 }, data: { result: "win" } });
  await setOdds("C", "101", 2.0);
  // 50,000 × 1.5 × 2.5/2.0 × 0.95 = 89,062 -> 89,000
  assert.deepEqual((await api("GET", `/v1/bets/${id}/cashout`)).json(), { available: true, amount: 89_000 });

  await db.market.updateMany({ where: { event: { externalId: "C" } }, data: { suspended: true } });
  assert.deepEqual((await api("GET", `/v1/bets/${id}/cashout`)).json(), { available: false, reason: "suspended" });
  assert.equal((await api("POST", `/v1/bets/${id}/cashout`, { amount: 1_000 })).json().reason, "suspended");
  await db.market.updateMany({ where: { event: { externalId: "C" } }, data: { suspended: false } });

  const before = await balance();
  const results = await Promise.all([1, 2, 3].map(() => api("POST", `/v1/bets/${id}/cashout`, { amount: 89_000 })));
  assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 409, 409]);
  assert.equal(await balance(), before + 89_000, "paid exactly once");

  const lostBet = await place({ type: "single", stake: 20_000, selections: [{ outcomeId: c1, odds: 2 }] });
  await db.betSelection.updateMany({ where: { betId: lostBet }, data: { result: "lose" } });
  assert.deepEqual((await api("GET", `/v1/bets/${lostBet}/cashout`)).json(), { available: false, reason: "lost" });
  assert.equal((await api("GET", "/v1/bets/999999/cashout")).statusCode, 404);
});

test("admin: switch cash-out off and change the margin (audited); bets filter", async () => {
  const s = (await admin("GET", "/admin/v1/settings/cashout")).json();
  assert.deepEqual([s.enabled, s.marginPercent, s.last24h.count], [true, 5, 2]);
  assert.equal((await admin("PATCH", "/admin/v1/settings/cashout", { marginPercent: 50 })).statusCode, 400);
  assert.equal((await admin("PATCH", "/admin/v1/settings/cashout", {})).statusCode, 400);

  const c1 = await outcome("C", "101");
  const id = await place({ type: "single", stake: 100_000, selections: [{ outcomeId: c1, odds: 2 }] });
  assert.deepEqual((await admin("PATCH", "/admin/v1/settings/cashout", { marginPercent: 0 })).json(), { enabled: true, marginPercent: 0 });
  assert.deepEqual((await api("GET", `/v1/bets/${id}/cashout`)).json(), { available: true, amount: 100_000 });
  await admin("PATCH", "/admin/v1/settings/cashout", { enabled: false });
  assert.deepEqual((await api("GET", `/v1/bets/${id}/cashout`)).json(), { available: false, reason: "disabled" });
  assert.equal((await api("POST", `/v1/bets/${id}/cashout`, { amount: 1_000 })).json().reason, "disabled");

  const audit = await db.adminAuditLog.findMany({ where: { action: "cashout.settings" } });
  assert.equal(audit.length, 2);
  const list = (await app.inject({ method: "GET", url: "/admin/v1/bets?status=cashed_out", cookies: { onbet_admin: ops } })).json();
  assert.equal(list.items.length, 2);
  assert.equal((await app.inject({ method: "GET", url: "/admin/v1/settings/cashout" })).statusCode, 401);
});
