import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { MemorySmsSender } from "../src/auth/sms.js";
import { generateTotpSecret, hashPassword, totp, verifyTotp, base32Decode, base32Encode } from "../src/admin/crypto.js";
import { tehranDayStart } from "../src/admin/routes.js";
import { SyncService } from "../src/sync/sync.service.js";
import { event, freshDb, oneXTwo, StubProvider } from "./helpers.js";
import type { Db } from "../src/db.js";

let db: Db;
let app: FastifyInstance;
const sms = new MemorySmsSender();
const feed = new StubProvider();
const clock = () => new Date();
const uploadDir = mkdtempSync(join(tmpdir(), "onbet-upload-"));
const SECRET = generateTotpSecret();
const PW = "Correct-Horse-9!";
const cookies: Record<string, string> = {};
const ids: Record<string, number> = {};

type Inject = { method?: "GET" | "POST" | "PATCH" | "DELETE"; url: string; payload?: unknown; headers?: Record<string, string> };
const as = (who: string | null, r: Inject) => app.inject({ method: r.method ?? "GET", url: r.url, payload: r.payload as object, headers: r.headers, cookies: who ? { onbet_admin: cookies[who]! } : {} });

async function adminLogin(email: string, code?: string) {
  const r = await app.inject({ method: "POST", url: "/admin/v1/auth/login", payload: { email, password: PW, code: code ?? totp(SECRET) } });
  return r;
}
async function customer(phone: string) {
  await app.inject({ method: "POST", url: "/v1/auth/otp", payload: { phone } });
  const r = await app.inject({ method: "POST", url: "/v1/auth/verify", payload: { phone, code: sms.sent.get(`+98${phone.slice(1)}`)!, acceptTerms: true, confirmAdult: true } });
  return { cookie: r.cookies.find((c) => c.name === "onbet_session")!.value, id: r.json().user.id as number };
}

before(async () => {
  db = await freshDb();
  const hash = await hashPassword(PW);
  for (const [email, role] of [["root@onbet.test", "superadmin"], ["ops@onbet.test", "operator"], ["fin@onbet.test", "finance"], ["cms@onbet.test", "content"]] as const) {
    await db.adminUser.create({ data: { email, name: role, role, passwordHash: hash, totpSecret: SECRET } });
  }
  feed.events = [event("A", "upcoming", new Date(Date.now() + 3_600_000)), event("B", "upcoming", new Date(Date.now() + 3_600_000), "17")];
  feed.markets.set("A", [oneXTwo(2.0, 3.5, 4.0)]);
  feed.markets.set("B", [oneXTwo(1.5, 4.0, 6.0)]);
  const sync = new SyncService(db, feed, { marginPercent: 0 });
  await sync.syncEvents("soccer");
  for (const e of await db.event.findMany()) ids[e.externalId] = e.id;
  await sync.syncOdds([ids.A!, ids.B!]);
  app = await buildApp({ db, staleLiveSeconds: 90, sms, feed, uploadDir, now: clock, require2fa: true, config: { payments: { sandbox: true, minDeposit: 50_000, minWithdrawal: 100_000 } } });
});
after(async () => {
  await app.close();
  await db.$disconnect();
  rmSync(uploadDir, { recursive: true, force: true });
});

test("TOTP and base32 primitives (RFC 6238 vector)", () => {
  const rfcSecret = base32Encode(Buffer.from("12345678901234567890"));
  assert.equal(totp(rfcSecret, 59_000), "287082");
  assert.equal(totp(rfcSecret, 1_111_111_109_000), "081804");
  assert.deepEqual(base32Decode(rfcSecret), Buffer.from("12345678901234567890"));
  assert.ok(verifyTotp(rfcSecret, totp(rfcSecret, 1_000_000_000_000 - 30_000), 1_000_000_000_000), "accepts one step of drift");
  assert.equal(verifyTotp(rfcSecret, "12345"), false);
});

test("admin login: password + 2FA, generic errors, strict cookie, lockout", async () => {
  assert.equal((await app.inject({ method: "POST", url: "/admin/v1/auth/login", payload: { email: "nobody@onbet.test", password: PW } })).json().error, "invalid_credentials");
  assert.equal((await app.inject({ method: "POST", url: "/admin/v1/auth/login", payload: { email: "root@onbet.test", password: "wrong" } })).json().error, "invalid_credentials");
  assert.equal((await app.inject({ method: "POST", url: "/admin/v1/auth/login", payload: { email: "root@onbet.test", password: PW } })).json().error, "totp_required");
  assert.equal((await adminLogin("root@onbet.test", "000000")).json().error, "invalid_totp");

  for (const who of ["root", "ops", "fin", "cms"]) {
    const r = await adminLogin(`${who}@onbet.test`);
    assert.equal(r.statusCode, 200, r.body);
    const c = (r.cookies as { name: string; value: string; sameSite?: string; httpOnly?: boolean }[]).find((x) => x.name === "onbet_admin")!;
    assert.equal(c.sameSite, "Strict");
    assert.ok(c.httpOnly);
    cookies[who] = c.value;
  }
  assert.deepEqual((await as("cms", { url: "/admin/v1/me" })).json().permissions, ["content"]);

  // 5 failures lock the account, even the right password is refused while locked
  await db.adminUser.create({ data: { email: "lock@onbet.test", name: "x", role: "operator", passwordHash: await hashPassword(PW), totpSecret: SECRET } });
  for (let i = 0; i < 5; i++) await app.inject({ method: "POST", url: "/admin/v1/auth/login", payload: { email: "lock@onbet.test", password: "nope" } });
  const locked = await adminLogin("lock@onbet.test");
  assert.equal(locked.statusCode, 423);
  assert.equal(locked.json().error, "account_locked");

  // 2FA is mandatory when require2fa is on
  await db.adminUser.create({ data: { email: "no2fa@onbet.test", name: "x", role: "operator", passwordHash: await hashPassword(PW) } });
  assert.equal((await app.inject({ method: "POST", url: "/admin/v1/auth/login", payload: { email: "no2fa@onbet.test", password: PW } })).json().error, "totp_not_enrolled");

  // customer session cookie does not open the admin API
  const cust = await customer("09120000011");
  assert.equal((await app.inject({ url: "/admin/v1/me", cookies: { onbet_session: cust.cookie } })).statusCode, 401);
});

test("roles: each admin only reaches its own modules", async () => {
  const matrix: [string, string, number][] = [
    ["cms", "/admin/v1/users", 403],
    ["cms", "/admin/v1/banners", 200],
    ["ops", "/admin/v1/payments", 403],
    ["ops", "/admin/v1/events", 200],
    ["fin", "/admin/v1/events", 403],
    ["fin", "/admin/v1/payments", 200],
    ["root", "/admin/v1/audit", 200],
    ["fin", "/admin/v1/audit", 403],
  ];
  for (const [who, url, code] of matrix) assert.equal((await as(who, { url })).statusCode, code, `${who} ${url}`);
  assert.equal((await as(null, { url: "/admin/v1/dashboard" })).statusCode, 401);
});

test("catalog: suspend/hide event blocks betting; league margin re-prices odds", async () => {
  const cust = await customer("09120000022");
  const p = (await app.inject({ method: "POST", url: "/v1/wallet/deposits", payload: { amount: 1_000_000 }, cookies: { onbet_session: cust.cookie } })).json();
  await app.inject({ method: "POST", url: `/v1/payments/${p.id}/sandbox`, payload: { result: "success" }, cookies: { onbet_session: cust.cookie } });
  const a1 = (await db.outcome.findFirstOrThrow({ where: { externalId: "101", market: { event: { externalId: "A" } } } })).id;
  const bet = (odds: number) => app.inject({ method: "POST", url: "/v1/bets", payload: { type: "single", stake: 20_000, selections: [{ outcomeId: a1, odds }] }, cookies: { onbet_session: cust.cookie } });

  assert.equal((await as("ops", { method: "PATCH", url: `/admin/v1/events/${ids.A}`, payload: { suspended: true } })).statusCode, 200);
  assert.equal((await bet(2)).json().error, "selection_unavailable");
  const pub = (await app.inject(`/v1/events/${ids.A}`)).json();
  assert.ok(pub.markets.every((m: { suspended: boolean }) => m.suspended));
  // a later feed sync must not undo the admin suspension
  await new SyncService(db, feed, { marginPercent: 0 }).syncOdds([ids.A!]);
  assert.equal((await bet(2)).json().error, "selection_unavailable");
  await as("ops", { method: "PATCH", url: `/admin/v1/events/${ids.A}`, payload: { suspended: false } });
  assert.equal((await bet(2)).statusCode, 201);

  await as("ops", { method: "PATCH", url: `/admin/v1/events/${ids.B}`, payload: { hidden: true } });
  assert.equal((await app.inject(`/v1/events/${ids.B}`)).statusCode, 404);
  await as("ops", { method: "PATCH", url: `/admin/v1/events/${ids.B}`, payload: { hidden: false } });

  const league = await db.league.findFirstOrThrow({ where: { externalId: "7" } });
  const r = await as("ops", { method: "PATCH", url: `/admin/v1/leagues/${league.id}`, payload: { marginPercent: 5 } });
  assert.equal(r.json().marginPercent, 5);
  assert.equal(Number((await db.outcome.findUniqueOrThrow({ where: { id: a1 } })).odds), 1.9, "2.00 / 1.05 = 1.90 right away");
  await as("ops", { method: "PATCH", url: `/admin/v1/leagues/${league.id}`, payload: { marginPercent: null } });
  assert.equal(Number((await db.outcome.findUniqueOrThrow({ where: { id: a1 } })).odds), 2, "back to the global margin (0 in this test)");
  assert.equal((await as("ops", { method: "PATCH", url: `/admin/v1/leagues/${league.id}`, payload: { marginPercent: 99 } })).statusCode, 400);
});

test("users: search, block revokes sessions, balance adjustment cannot go negative", async () => {
  const cust = await customer("09120000033");
  const list = (await as("fin", { url: "/admin/v1/users?q=0912000003" })).json();
  assert.ok(list.items.some((u: { id: number }) => u.id === cust.id));

  assert.equal((await as("fin", { method: "POST", url: `/admin/v1/users/${cust.id}/adjust`, payload: { amount: 250_000, reason: "compensation" } })).json().balance, 250_000);
  const neg = await as("fin", { method: "POST", url: `/admin/v1/users/${cust.id}/adjust`, payload: { amount: -300_000, reason: "correction" } });
  assert.equal(neg.statusCode, 402);
  assert.equal((await as("fin", { method: "POST", url: `/admin/v1/users/${cust.id}/adjust`, payload: { amount: 10, reason: "x" } })).statusCode, 400, "reason required");

  await as("fin", { method: "PATCH", url: `/admin/v1/users/${cust.id}`, payload: { status: "blocked" } });
  assert.equal((await app.inject({ url: "/v1/me", cookies: { onbet_session: cust.cookie } })).statusCode, 401);
  const detail = (await as("fin", { url: `/admin/v1/users/${cust.id}` })).json();
  assert.equal(detail.status, "blocked");
  assert.equal(detail.balance, 250_000);
  assert.equal(detail.ledger[0].type, "adjust");
});

test("finance: approve and reject withdrawals; reject releases the hold; no double processing", async () => {
  const cust = await customer("09120000044");
  await as("fin", { method: "POST", url: `/admin/v1/users/${cust.id}/adjust`, payload: { amount: 1_000_000, reason: "test funds" } });
  await db.kycProfile.create({ data: { userId: cust.id, firstName: "تست", lastName: "مالی", nationalId: "0499370899", birthDate: new Date("1990-01-01"), status: "verified" } });
  const req = (amount: number) => app.inject({ method: "POST", url: "/v1/wallet/withdrawals", payload: { amount, iban: "IR820540102680020817909002" }, cookies: { onbet_session: cust.cookie } });
  const w1 = (await req(300_000)).json();
  const w2 = (await req(200_000)).json();
  const bal = async () => (await app.inject({ url: "/v1/wallet", cookies: { onbet_session: cust.cookie } })).json().balance;
  assert.equal(await bal(), 500_000);

  const pending = (await as("fin", { url: "/admin/v1/payments?kind=withdrawal&status=pending" })).json();
  assert.ok(pending.items.some((p: { id: string; iban: string }) => p.id === w1.id && p.iban === "IR820540102680020817909002"));

  assert.equal((await as("fin", { method: "POST", url: `/admin/v1/withdrawals/${w1.id}/approve`, payload: { reference: "BANK-123" } })).json().status, "succeeded");
  assert.equal((await as("fin", { method: "POST", url: `/admin/v1/withdrawals/${w1.id}/reject`, payload: { reason: "too late" } })).statusCode, 409);
  assert.equal(await bal(), 500_000, "approval does not move money again");

  assert.equal((await as("fin", { method: "POST", url: `/admin/v1/withdrawals/${w2.id}/reject`, payload: { reason: "IBAN name mismatch" } })).json().released, 200_000);
  assert.equal((await as("fin", { method: "POST", url: `/admin/v1/withdrawals/${w2.id}/reject`, payload: { reason: "again" } })).statusCode, 409);
  assert.equal(await bal(), 700_000);
});

test("bets: superadmin voids an open bet with refund; operator cannot", async () => {
  const cust = await customer("09120000055");
  await as("root", { method: "POST", url: `/admin/v1/users/${cust.id}/adjust`, payload: { amount: 100_000, reason: "test funds" } });
  const b1 = (await db.outcome.findFirstOrThrow({ where: { externalId: "101", market: { event: { externalId: "B" } } } })).id;
  const placed = (await app.inject({ method: "POST", url: "/v1/bets", payload: { type: "single", stake: 40_000, selections: [{ outcomeId: b1, odds: 1.5 }] }, cookies: { onbet_session: cust.cookie } })).json();
  const id = placed.bets[0].id;
  assert.equal((await as("ops", { method: "POST", url: `/admin/v1/bets/${id}/void`, payload: { reason: "palpable error" } })).statusCode, 403);
  assert.equal((await as("root", { method: "POST", url: `/admin/v1/bets/${id}/void`, payload: { reason: "palpable error" } })).json().refunded, 40_000);
  assert.equal((await as("root", { method: "POST", url: `/admin/v1/bets/${id}/void`, payload: { reason: "again" } })).statusCode, 409);
  assert.equal((await app.inject({ url: "/v1/wallet", cookies: { onbet_session: cust.cookie } })).json().balance, 100_000);
});

test("content: banners CRUD with schedule; unsafe links rejected; image upload checks real bytes", async () => {
  const bad = await as("cms", { method: "POST", url: "/admin/v1/banners", payload: { title: "x", linkUrl: "javascript:alert(1)" } });
  assert.equal(bad.statusCode, 400);
  const b = (await as("cms", { method: "POST", url: "/admin/v1/banners", payload: { title: "Welcome bonus", tag: "Bonus", linkUrl: "/live", sort: 1 } })).json();
  await as("cms", { method: "POST", url: "/admin/v1/banners", payload: { title: "Future", startsAt: new Date(Date.now() + 86_400_000).toISOString() } });
  await as("cms", { method: "POST", url: "/admin/v1/banners", payload: { title: "Off", active: false } });
  assert.deepEqual((await app.inject("/v1/banners")).json().map((x: { title: string }) => x.title), ["Welcome bonus"]);

  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
  const form = (name: string, data: Buffer, type: string) => {
    const boundary = "----onbet";
    const body = Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`), data, Buffer.from(`\r\n--${boundary}--\r\n`)]);
    return { payload: body, headers: { "content-type": `multipart/form-data; boundary=${boundary}` } };
  };
  const up = await app.inject({ method: "POST", url: "/admin/v1/media", ...form("banner.png", png, "image/png"), cookies: { onbet_admin: cookies.cms! } });
  assert.equal(up.statusCode, 201, up.body);
  const url = up.json().url as string;
  assert.match(url, /^\/media\/[0-9a-f-]+\.png$/);
  assert.equal((await app.inject(url)).statusCode, 200, "uploaded file is served");

  const fake = await app.inject({ method: "POST", url: "/admin/v1/media", ...form("evil.png", Buffer.from("<script>alert(1)</script>"), "image/png"), cookies: { onbet_admin: cookies.cms! } });
  assert.equal(fake.statusCode, 415);
  assert.equal((await app.inject({ method: "POST", url: "/admin/v1/media", ...form("a.png", png, "image/png"), cookies: { onbet_admin: cookies.ops! } })).statusCode, 403);

  const patched = (await as("cms", { method: "PATCH", url: `/admin/v1/banners/${b.id}`, payload: { imageUrl: url } })).json();
  assert.equal(patched.imageUrl, url);
  assert.equal((await as("cms", { method: "PATCH", url: `/admin/v1/banners/${b.id}`, payload: { imageUrl: "https://evil.example/x.png" } })).statusCode, 400);
  assert.equal((await as("cms", { method: "DELETE", url: `/admin/v1/banners/${b.id}` })).statusCode, 200);
});

test("dashboard numbers, audit trail and admin-triggered sync", async () => {
  const d = (await as("root", { url: "/admin/v1/dashboard" })).json();
  assert.ok(d.users.total >= 4);
  assert.equal(d.series.length, 7);
  assert.ok(d.today.bets >= 2);
  assert.equal(typeof d.today.ggr, "number");

  const s = (await as("ops", { method: "POST", url: "/admin/v1/sync/run", payload: { sport: "soccer", oddsEvents: 1 } })).json();
  assert.equal(s.events, 2);

  const log = (await as("root", { url: "/admin/v1/audit?pageSize=100" })).json();
  const actions = new Set(log.items.map((x: { action: string }) => x.action));
  for (const a of ["login", "event.update", "league.update", "wallet.adjust", "user.status", "withdrawal.approve", "withdrawal.reject", "bet.void", "banner.create", "media.upload", "sync.run"]) {
    assert.ok(actions.has(a), `audit has ${a}`);
  }
  // logout revokes
  await as("root", { method: "POST", url: "/admin/v1/auth/logout" });
  assert.equal((await as("root", { url: "/admin/v1/me" })).statusCode, 401);
});

test("tehranDayStart is midnight in Tehran (UTC+03:30)", () => {
  assert.equal(tehranDayStart(new Date("2026-11-26T10:00:00Z")).toISOString(), "2026-11-25T20:30:00.000Z");
  assert.equal(tehranDayStart(new Date("2026-11-25T21:00:00Z")).toISOString(), "2026-11-25T20:30:00.000Z");
  assert.equal(tehranDayStart(new Date("2026-11-25T20:00:00Z")).toISOString(), "2026-11-24T20:30:00.000Z");
});
