import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { MemorySmsSender } from "../src/auth/sms.js";
import { generateTotpSecret, hashPassword, totp } from "../src/admin/crypto.js";
import { SyncService } from "../src/sync/sync.service.js";
import { ageAt, formatJalali, jalaliToGregorian, normalizeNationalId, parseJalaliDate } from "../src/kyc/identity.js";
import { event, freshDb, oneXTwo, StubProvider } from "./helpers.js";
import type { Db } from "../src/db.js";

let db: Db;
let app: FastifyInstance;
const sms = new MemorySmsSender();
const feed = new StubProvider();
let clock = new Date();
const kycDir = mkdtempSync(join(tmpdir(), "onbet-kyc-"));
const uploadDir = mkdtempSync(join(tmpdir(), "onbet-media-"));
let ali = "";
let ops = "";
let ipSeq = 1;

async function login(phone: string): Promise<string> {
  const remoteAddress = `10.6.0.${ipSeq++}`;
  await app.inject({ method: "POST", url: "/v1/auth/otp", payload: { phone }, remoteAddress });
  const r = await app.inject({ method: "POST", url: "/v1/auth/verify", payload: { phone, code: sms.sent.get(`+98${phone.slice(1)}`)!, acceptTerms: true, confirmAdult: true }, remoteAddress });
  return r.cookies.find((c) => c.name === "onbet_session")!.value;
}
const api = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object, c = ali) => app.inject({ method, url, payload, cookies: { onbet_session: c } });
const admin = (method: "GET" | "POST", url: string, payload?: object) => app.inject({ method, url, payload, cookies: { onbet_admin: ops } });

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
function upload(kind: string, data: Buffer, c = ali) {
  const boundary = "----onbet6";
  const payload = Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="doc.png"\r\nContent-Type: image/png\r\n\r\n`), data, Buffer.from(`\r\n--${boundary}--\r\n`)]);
  return app.inject({ method: "POST", url: `/v1/kyc/documents/${kind}`, payload, headers: { "content-type": `multipart/form-data; boundary=${boundary}` }, cookies: { onbet_session: c } });
}
async function deposit(amount: number, c = ali) {
  const r = await api("POST", "/v1/wallet/deposits", { amount }, c);
  if (r.statusCode !== 200) return r;
  return api("POST", `/v1/payments/${r.json().id}/sandbox`, { result: "success" }, c);
}

before(async () => {
  db = await freshDb();
  feed.events = [event("K1", "upcoming", new Date(Date.now() + 5 * 86_400_000))];
  feed.markets.set("K1", [oneXTwo(2.0, 3.0, 4.0)]);
  const sync = new SyncService(db, feed, { marginPercent: 0 });
  await sync.syncEvents("soccer");
  await sync.syncOdds((await db.event.findMany()).map((e) => e.id));
  app = await buildApp({ db, staleLiveSeconds: 90, sms, now: () => clock, kycDir, uploadDir, require2fa: true, config: { payments: { sandbox: true, minDeposit: 50_000, minWithdrawal: 100_000 } } });
  ali = await login("09121110001");
  const secret = generateTotpSecret();
  await db.adminUser.create({ data: { email: "ops6@onbet.test", name: "Ops", role: "operator", passwordHash: await hashPassword("Pw-123456789"), totpSecret: secret } });
  const r = await app.inject({ method: "POST", url: "/admin/v1/auth/login", payload: { email: "ops6@onbet.test", password: "Pw-123456789", code: totp(secret) } });
  ops = r.cookies.find((c) => c.name === "onbet_admin")!.value;
});
after(async () => {
  await app.close();
  await db.$disconnect();
  rmSync(kycDir, { recursive: true, force: true });
  rmSync(uploadDir, { recursive: true, force: true });
});

test("identity helpers: national code checksum, Jalali dates, age", () => {
  assert.equal(normalizeNationalId("۰۰۱۲۳۴۵۶۷۹"), "0012345679");
  assert.equal(normalizeNationalId("0012345678"), null);
  assert.equal(normalizeNationalId("1111111111"), null);
  assert.deepEqual(jalaliToGregorian(1403, 1, 1), [2024, 3, 20]);
  assert.equal(parseJalaliDate("1375/04/18")!.toISOString().slice(0, 10), "1996-07-08");
  assert.equal(parseJalaliDate("1402/12/30"), null, "1402 is not a leap year");
  assert.equal(parseJalaliDate("1399/12/30")!.toISOString().slice(0, 10), "2021-03-20");
  assert.equal(formatJalali(new Date(Date.UTC(1996, 6, 8))), "1375/04/18");
  assert.equal(ageAt(new Date(Date.UTC(2008, 10, 27)), new Date(Date.UTC(2026, 10, 26))), 17);
  assert.equal(ageAt(new Date(Date.UTC(2008, 10, 26)), new Date(Date.UTC(2026, 10, 26))), 18);
});

test("KYC: identity details, private documents, review, withdrawal gate", async () => {
  await deposit(500_000);
  const w = await api("POST", "/v1/wallet/withdrawals", { amount: 200_000, iban: "IR820540102680020817909002" });
  assert.equal(w.statusCode, 403);
  assert.deepEqual(w.json(), { error: "kyc_required", status: "none" });

  const profile = (body: object, c = ali) => api("POST", "/v1/kyc/profile", { firstName: "علی", lastName: "رضایی", nationalId: "0012345679", birthDate: "1375/04/18", ...body }, c);
  assert.equal((await profile({ nationalId: "0012345678" })).json().error, "invalid_national_id");
  assert.equal((await profile({ birthDate: "1395/01/01" })).json().error, "underage");
  assert.equal((await profile({ birthDate: "1402/12/30" })).json().error, "invalid_birth_date");
  assert.equal((await profile({ firstName: "<script>" })).json().error, "invalid_name");
  const ok = await profile({});
  assert.equal(ok.statusCode, 200);
  assert.deepEqual([ok.json().kyc.level, ok.json().kyc.nationalId, ok.json().kyc.birthDate, ok.json().kyc.age], [1, "001••••679", "1375/04/18", ageAt(new Date(Date.UTC(1996, 6, 8)), clock)]);

  const bob = await login("09121110002");
  assert.equal((await profile({}, bob)).json().error, "national_id_taken", "one account per national code");

  assert.equal((await upload("idCard", Buffer.from("not an image"))).statusCode, 415);
  assert.equal((await upload("passport", png)).statusCode, 400);
  assert.equal((await upload("idCard", png)).statusCode, 200);
  assert.equal((await api("POST", "/v1/kyc/submit")).json().error, "kyc_documents_required");
  await upload("idCard", png); // replacing a document deletes the old file
  assert.equal(readdirSync(kycDir).length, 1);
  await upload("selfie", png);
  const sub = await api("POST", "/v1/kyc/submit");
  assert.equal(sub.json().kyc.status, "pending");
  assert.equal(sub.json().kyc.level, 2);
  assert.equal((await profile({ firstName: "رضا" })).json().error, "kyc_locked");
  assert.equal((await upload("selfie", png)).json().error, "kyc_locked");

  // documents are private: no public URL, only the kyc permission can read them
  const files = readdirSync(kycDir);
  assert.equal(files.length, 2);
  assert.equal((await app.inject(`/media/${files[0]}`)).statusCode, 404);
  const uid = (await db.user.findUniqueOrThrow({ where: { phone: "+989121110001" } })).id;
  assert.equal((await app.inject(`/admin/v1/kyc/${uid}/files/idCard`)).statusCode, 401);
  const img = await admin("GET", `/admin/v1/kyc/${uid}/files/idCard`);
  assert.equal(img.statusCode, 200);
  assert.equal(img.headers["content-type"], "image/png");
  assert.match(String(img.headers["cache-control"]), /no-store/);

  const queue = (await admin("GET", "/admin/v1/kyc")).json();
  assert.deepEqual(queue.items.map((i: { name: string }) => i.name), ["علی رضایی"]);
  assert.equal(queue.counts.pending, 1);
  const detail = (await admin("GET", `/admin/v1/kyc/${uid}`)).json();
  assert.equal(detail.nationalId, "0012345679");
  assert.equal(detail.birthDate, "1375/04/18");

  assert.equal((await admin("POST", `/admin/v1/kyc/${uid}/review`, { decision: "reject" })).json().error, "reason_required");
  const rej = await admin("POST", `/admin/v1/kyc/${uid}/review`, { decision: "reject", reason: "تصویر ناخوانا است" });
  assert.equal(rej.json().status, "rejected");
  assert.equal((await admin("POST", `/admin/v1/kyc/${uid}/review`, { decision: "approve" })).json().error, "kyc_not_pending");
  const after = (await api("GET", "/v1/account")).json().kyc;
  assert.deepEqual([after.status, after.rejectReason], ["rejected", "تصویر ناخوانا است"]);

  // resubmit after rejection, then approve
  await upload("idCard", png);
  assert.equal((await api("POST", "/v1/kyc/submit")).json().kyc.status, "pending");
  assert.equal((await admin("POST", `/admin/v1/kyc/${uid}/review`, { decision: "approve" })).json().status, "verified");
  assert.equal((await api("GET", "/v1/me")).json().kycStatus, "verified");
  const w2 = await api("POST", "/v1/wallet/withdrawals", { amount: 200_000, iban: "IR820540102680020817909002" });
  assert.equal(w2.statusCode, 200, w2.body);

  const log = await db.adminAuditLog.findMany({ where: { entity: "kyc" }, orderBy: { id: "asc" } });
  assert.deepEqual(log.map((l) => l.action), ["kyc.view", "kyc.reject", "kyc.approve"]);
  assert.equal((await app.inject({ method: "GET", url: "/admin/v1/kyc", cookies: {} })).statusCode, 401);
});

test("limits: lowering is immediate, raising waits 24h; deposits and stakes are capped", async () => {
  const c = await login("09121110003");
  assert.equal((await api("PUT", "/v1/limits", { kind: "deposit", period: "day", amount: 5_000 }, c)).json().error, "invalid_limit");
  const set = (await api("PUT", "/v1/limits", { kind: "deposit", period: "day", amount: 100_000 }, c)).json();
  assert.equal(set.applied, "now");
  assert.equal((await deposit(80_000, c)).statusCode, 200);
  const over = await api("POST", "/v1/wallet/deposits", { amount: 50_000 }, c);
  assert.equal(over.statusCode, 403);
  assert.deepEqual(over.json(), { error: "limit_exceeded", kind: "deposit", period: "day", limit: 100_000, remaining: 20_000 });

  const raise = (await api("PUT", "/v1/limits", { kind: "deposit", period: "day", amount: 500_000 }, c)).json();
  assert.equal(raise.applied, "delayed");
  const lim = raise.limits.find((l: { kind: string }) => l.kind === "deposit");
  assert.deepEqual([lim.amount, lim.pendingAmount, lim.used], [100_000, 500_000, 80_000]);
  assert.equal((await api("POST", "/v1/wallet/deposits", { amount: 50_000 }, c)).statusCode, 403, "raise not active yet");
  // cancel then re-request; 25h later the raise applies
  assert.equal((await api("DELETE", "/v1/limits/pending", { kind: "deposit", period: "day" }, c)).json().limits[0].pendingAmount, null);
  await api("PUT", "/v1/limits", { kind: "deposit", period: "day", amount: 500_000 }, c);
  clock = new Date(clock.getTime() + 25 * 3_600_000);
  try {
    assert.equal((await api("GET", "/v1/account", undefined, c)).json().limits[0].amount, 500_000);
    // removing a limit is also delayed
    const rm = (await api("PUT", "/v1/limits", { kind: "deposit", period: "day", amount: null }, c)).json();
    assert.equal(rm.applied, "delayed");
    assert.equal(rm.limits[0].pendingRemove, true);

    // stake limit (weekly): two singles count as 2 x stake
    await deposit(200_000, c);
    await api("PUT", "/v1/limits", { kind: "stake", period: "week", amount: 50_000 }, c);
    const o = (await db.outcome.findFirstOrThrow({ where: { externalId: "101", market: { event: { externalId: "K1" } } } })).id;
    const bet = (stake: number) => api("POST", "/v1/bets", { type: "single", stake, selections: [{ outcomeId: o, odds: 2 }] }, c);
    assert.equal((await bet(40_000)).statusCode, 201);
    const no = await bet(20_000);
    assert.equal(no.statusCode, 403);
    assert.equal(no.json().remaining, 10_000);
    assert.equal((await bet(10_000)).statusCode, 201);
  } finally {
    clock = new Date();
  }
});

test("self-exclusion blocks deposits and bets (not withdrawals), cannot be shortened; reality check", async () => {
  const before = (await api("GET", "/v1/account")).json();
  assert.equal(before.excludedUntil, null);
  assert.equal((await api("POST", "/v1/self-exclusion", { days: 3 })).statusCode, 400);
  const ex = (await api("POST", "/v1/self-exclusion", { days: 7 })).json();
  const until = new Date(ex.excludedUntil).getTime();
  assert.ok(Math.abs(until - (clock.getTime() + 7 * 86_400_000)) < 5_000);
  const shorter = (await api("POST", "/v1/self-exclusion", { days: 1 })).json();
  assert.equal(shorter.excludedUntil, ex.excludedUntil, "a shorter request never shortens it");

  const d = await api("POST", "/v1/wallet/deposits", { amount: 50_000 });
  assert.equal(d.statusCode, 403);
  assert.equal(d.json().error, "self_excluded");
  const o = (await db.outcome.findFirstOrThrow({ where: { externalId: "101", market: { event: { externalId: "K1" } } } })).id;
  assert.equal((await api("POST", "/v1/bets", { type: "single", stake: 20_000, selections: [{ outcomeId: o, odds: 2 }] })).json().error, "self_excluded");
  assert.equal((await api("POST", "/v1/wallet/withdrawals", { amount: 100_000, iban: "IR820540102680020817909002" })).statusCode, 200, "withdrawals stay open");
  assert.equal((await api("GET", "/v1/me")).json().excludedUntil, ex.excludedUntil);

  const uid = (await db.user.findUniqueOrThrow({ where: { phone: "+989121110001" } })).id;
  const rgView = (await admin("GET", `/admin/v1/users/${uid}/responsible`)).json();
  assert.equal(rgView.error, "forbidden", "operator lacks users.read");

  assert.equal((await api("PUT", "/v1/reality-check", { minutes: 45 })).statusCode, 400);
  assert.equal((await api("PUT", "/v1/reality-check", { minutes: 60 })).json().realityCheckMinutes, 60);
  assert.equal((await api("GET", "/v1/me")).json().realityCheckMinutes, 60);
  assert.equal((await api("PUT", "/v1/reality-check", { minutes: null })).json().realityCheckMinutes, null);

  clock = new Date(clock.getTime() + 8 * 86_400_000);
  try {
    assert.equal((await api("POST", "/v1/wallet/deposits", { amount: 50_000 })).statusCode, 200, "exclusion ended");
  } finally {
    clock = new Date();
  }
});
