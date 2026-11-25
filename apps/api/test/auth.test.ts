import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { MemorySmsSender } from "../src/auth/sms.js";
import { maskPhone, normalizeIranMobile } from "../src/auth/phone.js";
import { normalizeIban } from "../src/wallet/service.js";
import { freshDb } from "./helpers.js";
import type { Db } from "../src/db.js";

let db: Db;
let app: FastifyInstance;
const sms = new MemorySmsSender();
let clock = new Date("2026-11-26T10:00:00Z");
const tick = (s: number) => (clock = new Date(clock.getTime() + s * 1000));

before(async () => {
  db = await freshDb();
  app = await buildApp({ db, staleLiveSeconds: 90, sms, now: () => clock, config: { auth: { otpSecret: "test-secret-0123456789", otpDevEcho: false, sessionDays: 30 } } });
});
after(async () => {
  await app.close();
  await db.$disconnect();
});

type Cookie = { name: string; value: string; httpOnly?: boolean; sameSite?: string };
const cookieOf = (r: { cookies: unknown[] }) => (r.cookies as Cookie[]).find((c) => c.name === "onbet_session");

test("phone normalization and masking", () => {
  for (const v of ["09121234567", "9121234567", "+989121234567", "00989121234567", "۰۹۱۲۱۲۳۴۵۶۷", "0912-123 4567"]) {
    assert.equal(normalizeIranMobile(v), "+989121234567", v);
  }
  for (const v of ["0812123456", "091212345", "abc", "+19121234567", ""]) assert.equal(normalizeIranMobile(v), null, v);
  assert.equal(maskPhone("+989121234567"), "0912***4567");
});

test("IBAN validation (mod-97)", () => {
  assert.equal(normalizeIban("IR820540102680020817909002"), "IR820540102680020817909002");
  assert.equal(normalizeIban("ir82 0540 1026 8002 0817 9090 02"), "IR820540102680020817909002");
  assert.equal(normalizeIban("IR820540102680020817909003"), null);
  assert.equal(normalizeIban("IR12"), null);
});

test("OTP login: new user must accept terms and 18+, then gets a session cookie", async () => {
  const otp = await app.inject({ method: "POST", url: "/v1/auth/otp", payload: { phone: "09121234567" } });
  assert.equal(otp.statusCode, 200);
  assert.equal(otp.json().phone, "0912***4567");
  assert.equal(otp.json().devCode, undefined, "code is never echoed when OTP_DEV_ECHO is off");
  const code = sms.sent.get("+989121234567")!;
  assert.match(code, /^\d{5}$/);

  const noTerms = await app.inject({ method: "POST", url: "/v1/auth/verify", payload: { phone: "09121234567", code } });
  assert.equal(noTerms.statusCode, 400);
  assert.equal(noTerms.json().error, "terms_required");

  const ok = await app.inject({ method: "POST", url: "/v1/auth/verify", payload: { phone: "09121234567", code, acceptTerms: true, confirmAdult: true } });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.json().isNew, true);
  assert.equal(ok.json().user.balance, 0);
  const c = cookieOf(ok)!;
  assert.ok(c.httpOnly);
  assert.equal(c.sameSite, "Lax");

  const me = await app.inject({ url: "/v1/me", cookies: { onbet_session: c.value } });
  assert.equal(me.statusCode, 200);
  assert.equal(me.json().phone, "0912***4567");
  assert.equal((await db.session.findFirstOrThrow()).id.length, 64, "only the token hash is stored");

  // code is single-use
  const again = await app.inject({ method: "POST", url: "/v1/auth/verify", payload: { phone: "09121234567", code } });
  assert.equal(again.json().error, "otp_expired");

  // logout revokes
  await app.inject({ method: "POST", url: "/v1/auth/logout", cookies: { onbet_session: c.value } });
  assert.equal((await app.inject({ url: "/v1/me", cookies: { onbet_session: c.value } })).statusCode, 401);
});

test("OTP rate limits, attempt limit and expiry", async () => {
  tick(3600);
  const phone = "09351112233";
  assert.equal((await app.inject({ method: "POST", url: "/v1/auth/otp", payload: { phone } })).statusCode, 200);
  const soon = await app.inject({ method: "POST", url: "/v1/auth/otp", payload: { phone } });
  assert.equal(soon.statusCode, 429);
  assert.equal(soon.json().error, "otp_too_soon");
  assert.ok(soon.json().retryAfter > 0);

  for (let i = 0; i < 5; i++) {
    const bad = await app.inject({ method: "POST", url: "/v1/auth/verify", payload: { phone, code: "00000" === sms.sent.get("+989351112233") ? "11111" : "00000" } });
    assert.equal(bad.json().error, "invalid_code");
  }
  const locked = await app.inject({ method: "POST", url: "/v1/auth/verify", payload: { phone, code: sms.sent.get("+989351112233")! } });
  assert.equal(locked.json().error, "otp_attempts_exceeded");

  tick(61);
  await app.inject({ method: "POST", url: "/v1/auth/otp", payload: { phone } });
  tick(121); // expired
  const expired = await app.inject({ method: "POST", url: "/v1/auth/verify", payload: { phone, code: sms.sent.get("+989351112233")! } });
  assert.equal(expired.json().error, "otp_expired");

  for (let i = 0; i < 3; i++) {
    tick(61);
    await app.inject({ method: "POST", url: "/v1/auth/otp", payload: { phone } });
  }
  tick(61);
  const hourly = await app.inject({ method: "POST", url: "/v1/auth/otp", payload: { phone } });
  assert.equal(hourly.json().error, "otp_hourly_limit");

  assert.equal((await app.inject({ method: "POST", url: "/v1/auth/otp", payload: { phone: "123" } })).json().error, "invalid_phone");
});

test("protected routes need a session; forged cookie is rejected", async () => {
  assert.equal((await app.inject("/v1/wallet")).statusCode, 401);
  assert.equal((await app.inject({ url: "/v1/wallet", cookies: { onbet_session: "forged" } })).statusCode, 401);
  assert.equal((await app.inject({ method: "POST", url: "/v1/bets", payload: {} })).statusCode, 401);
});
