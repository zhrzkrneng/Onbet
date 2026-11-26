import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { MemorySmsSender } from "../src/auth/sms.js";
import { generateTotpSecret, hashPassword, totp } from "../src/admin/crypto.js";
import { HANDOFF_TEXT, normalizeFa, respond } from "../src/support/responder.js";
import { SupportService } from "../src/support/service.js";
import { TelegramApi, TelegramSupportBot, type TgUpdate } from "../src/support/telegram.js";
import { freshDb } from "./helpers.js";
import type { Db } from "../src/db.js";

const TOKEN = "123456789:AAFakeTokenForTestsOnly_abcdefghijklmn";
const OPS = "-1001234567890";

/** Fake Telegram Bot API: records every sendMessage. */
function fakeTelegram() {
  const sent: { chat_id: string | number; text: string; reply?: number; message_id: number }[] = [];
  let nextId = 1000;
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    assert.ok(u.includes(`/bot${TOKEN}/`));
    const body = JSON.parse(String(init?.body ?? "{}"));
    if (u.endsWith("/sendMessage")) {
      const message_id = nextId++;
      sent.push({ chat_id: body.chat_id, text: body.text, reply: body.reply_parameters?.message_id, message_id });
      return new Response(JSON.stringify({ ok: true, result: { message_id } }));
    }
    return new Response(JSON.stringify({ ok: true, result: [] }));
  }) as typeof fetch;
  return { sent, api: new TelegramApi(TOKEN, "https://tg.test", fetchFn) };
}

let db: Db;
let app: FastifyInstance;
const tg = fakeTelegram();
let support: SupportService;
let bot: TelegramSupportBot;
const sms = new MemorySmsSender();
let u = 1;
const update = (m: Partial<NonNullable<TgUpdate["message"]>> & { text: string; chat: NonNullable<TgUpdate["message"]>["chat"] }): TgUpdate => ({ update_id: u++, message: { message_id: 500 + u, from: { id: 42, first_name: "Sara" }, ...m } });

before(async () => {
  db = await freshDb();
  support = new SupportService(db);
  bot = new TelegramSupportBot(tg.api, db, OPS, { info: () => {}, error: () => {} });
  bot.attach(support);
  support.setNotifier(bot);
  app = await buildApp({ db, staleLiveSeconds: 90, sms, support, require2fa: true });
});
after(async () => {
  await app.close();
  await db.$disconnect();
});

test("telegramFromEnv: route selection and proxy validation, token never in the route label", async () => {
  const { telegramFromEnv } = await import("../src/support/telegram-config.js");
  assert.equal(telegramFromEnv({}), null);
  assert.equal(telegramFromEnv({ TELEGRAM_BOT_TOKEN: TOKEN })!.route, "direct api.telegram.org");
  assert.equal(telegramFromEnv({ TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_API_BASE: "https://tg.example.workers.dev" })!.route, "relay tg.example.workers.dev");
  const viaProxy = telegramFromEnv({ TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_PROXY_URL: "http://127.0.0.1:7890" })!;
  assert.equal(viaProxy.route, "proxy 127.0.0.1:7890");
  assert.ok(!viaProxy.route.includes(TOKEN));
  assert.throws(() => telegramFromEnv({ TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_PROXY_URL: "socks5://127.0.0.1:1080" }), /http\(s\) proxy/);
});

test("normalizeFa unifies Arabic letters, digits, half-spaces", () => {
  assert.equal(normalizeFa("كيف پول‌من ۱۲۳"), "کیف پول من 123");
  assert.equal(normalizeFa("  سلام!!!  "), "سلام");
});

test("responder: greetings, FAQ answers, and hand-off to a human", () => {
  const cases: [string, string, boolean][] = [
    ["سلام", "greeting", false],
    ["سلام وقت بخیر", "greeting", false],
    ["مرسی", "thanks", false],
    ["چطوری واریز کنم؟", "deposit", false],
    ["سلام، برای برداشت چیکار کنم", "withdraw", false],
    ["كد ورود نمیاد", "login", false],
    ["حداقل مبلغ شرط چقدره", "how_to_bet", false],
    ["چرا ضریب قفل شده", "odds", false],
    ["میخوام با کارشناس صحبت کنم", "human_request", true],
    ["برداشتم واریز نشده!", "complaint", true],
    ["پولم از حساب کم شده", "complaint", true],
    ["حسابم مسدود شده", "complaint", true],
    ["فکر می‌کنم معتاد شدم", "responsible_gambling", true],
    ["قیمت دلار امروز چنده", "unknown", true],
  ];
  for (const [text, intent, escalate] of cases) {
    const r = respond(text);
    assert.equal(r.intent, intent, text);
    assert.equal(r.escalate, escalate, text);
  }
  assert.ok(respond("سلام برداشت چطوریه").text.startsWith("سلام!"), "greets back when the question starts with a greeting");
  assert.equal(respond("قیمت دلار").text, HANDOFF_TEXT);
});

test("site chat (guest): bot answers FAQs, escalates once, forwards to the operators group", async () => {
  const hi = await app.inject({ method: "POST", url: "/v1/support/messages", payload: { text: "سلام" } });
  assert.equal(hi.statusCode, 200);
  const guest = (hi.cookies as { name: string; value: string; httpOnly?: boolean }[]).find((c) => c.name === "onbet_support")!;
  assert.ok(guest.httpOnly);
  const cookies = { onbet_support: guest.value };
  assert.deepEqual(hi.json().messages.map((m: { sender: string }) => m.sender), ["user", "bot"]);
  assert.equal(hi.json().status, "bot");

  const faq = (await app.inject({ method: "POST", url: "/v1/support/messages", payload: { text: "چطور واریز کنم" }, cookies })).json();
  assert.match(faq.messages[1].text, /کیف پول/);
  assert.equal(tg.sent.length, 0, "FAQ answers do not bother the operators");

  const need = (await app.inject({ method: "POST", url: "/v1/support/messages", payload: { text: "پولم واریز نشده" }, cookies })).json();
  assert.equal(need.status, "waiting_agent");
  assert.match(need.messages[1].text, /کارشناسان ما/);
  assert.equal(tg.sent.length, 1);
  assert.equal(String(tg.sent[0]!.chat_id), OPS);
  assert.match(tg.sent[0]!.text, /نیاز به کارشناس/);

  // while waiting, more messages are forwarded but the hand-off notice is not repeated
  const more = (await app.inject({ method: "POST", url: "/v1/support/messages", payload: { text: "شماره پیگیری 1234" }, cookies })).json();
  assert.equal(more.messages.length, 1);
  assert.equal(tg.sent.length, 2);

  // the agent replies in Telegram by replying to the escalation post → appears in the site chat
  const conv = await db.supportConversation.findFirstOrThrow({ where: { guestKey: guest.value } });
  await bot.handleUpdate(update({ text: "سلام، بررسی کردم؛ تا یک ساعت دیگر واریز می‌شود.", chat: { id: Number(OPS), type: "supergroup" }, reply_to_message: { message_id: tg.sent[0]!.message_id } }));
  const poll = (await app.inject({ url: `/v1/support/messages?after=${more.messages[0].id}`, cookies })).json();
  assert.equal(poll.status, "agent");
  assert.equal(poll.messages[0].sender, "agent");
  assert.equal(poll.messages[0].agentName, "پشتیبانی Onbet", "customers see the brand, not the agent");
  assert.equal((await db.supportMessage.findFirstOrThrow({ where: { sender: "agent", conversationId: conv.id } })).agentName, "Sara", "real name kept for admins");
  assert.match(tg.sent.at(-1)!.text, new RegExp(`گفتگوی #${conv.id}`), "operators get a delivery confirmation");

  // with an agent on it, the bot stays quiet
  const after = (await app.inject({ method: "POST", url: "/v1/support/messages", payload: { text: "سلام ممنون" }, cookies })).json();
  assert.equal(after.messages.length, 1);

  // another visitor without the cookie cannot read this conversation
  assert.deepEqual((await app.inject("/v1/support/messages")).json(), { status: null, messages: [] });
});

test("Telegram customers: /start welcome, auto-replies, hand-off, agent reply delivered, /close", async () => {
  const before = tg.sent.length;
  const chat = { id: 777001, type: "private" as const };
  await bot.handleUpdate(update({ text: "/start", chat }));
  assert.match(tg.sent.at(-1)!.text, /خوش آمدید/);
  await bot.handleUpdate(update({ text: "سلام", chat }));
  assert.match(tg.sent.at(-1)!.text, /پشتیبانی Onbet/);
  assert.equal(String(tg.sent.at(-1)!.chat_id), "777001");

  const mark = tg.sent.length;
  await bot.handleUpdate(update({ text: "حسابم مسدود شده", chat }));
  const fresh = tg.sent.slice(mark);
  const handoff = fresh.find((m) => String(m.chat_id) === "777001")!;
  const opsPost = fresh.find((m) => String(m.chat_id) === OPS)!;
  assert.match(handoff.text, /کارشناسان ما/);
  assert.equal(String(opsPost.chat_id), OPS);
  assert.match(opsPost.text, /تلگرام · Sara/);

  await bot.handleUpdate(update({ text: "حساب شما باز شد.", chat: { id: Number(OPS), type: "supergroup" }, from: { id: 9, first_name: "Ali" }, reply_to_message: { message_id: opsPost.message_id } }));
  const toCustomer = tg.sent.find((m, i) => i > before && String(m.chat_id) === "777001" && m.text.includes("حساب شما باز شد"));
  assert.ok(toCustomer, "agent reply reaches the customer");
  assert.match(toCustomer!.text, /پشتیبانی Onbet/);
  assert.doesNotMatch(toCustomer!.text, /Ali/, "agent's personal name stays internal");

  const conv = await db.supportConversation.findUniqueOrThrow({ where: { telegramChatId: 777001n } });
  await bot.handleUpdate(update({ text: `/close ${conv.id}`, chat: { id: Number(OPS), type: "supergroup" } }));
  assert.equal((await db.supportConversation.findUniqueOrThrow({ where: { id: conv.id } })).status, "closed");
  assert.ok(tg.sent.some((m) => String(m.chat_id) === "777001" && /بسته شد/.test(m.text)));

  // /id helps operators find the group id; unrelated groups are ignored
  await bot.handleUpdate(update({ text: "/id", chat: { id: -100555, type: "group" } }));
  assert.match(tg.sent.at(-1)!.text, /-100555/);
  const n = tg.sent.length;
  await bot.handleUpdate(update({ text: "سلام", chat: { id: -100555, type: "group" } }));
  assert.equal(tg.sent.length, n);
});

test("rate limit and validation", async () => {
  const first = await app.inject({ method: "POST", url: "/v1/support/messages", payload: { text: "سلام" } });
  const cookies = { onbet_support: (first.cookies as { name: string; value: string }[]).find((c) => c.name === "onbet_support")!.value };
  for (let i = 0; i < 9; i++) await app.inject({ method: "POST", url: "/v1/support/messages", payload: { text: `مرسی ${i}` }, cookies });
  const limited = await app.inject({ method: "POST", url: "/v1/support/messages", payload: { text: "مرسی" }, cookies });
  assert.equal(limited.statusCode, 429);
  assert.equal(limited.json().error, "too_many_messages");
  assert.equal((await app.inject({ method: "POST", url: "/v1/support/messages", payload: { text: "x".repeat(1001) } })).statusCode, 400);
});

test("admin inbox: list waiting first, reply from the panel, close; token never leaks in errors", async () => {
  const secret = generateTotpSecret();
  await db.adminUser.create({ data: { email: "ops@onbet.test", name: "Operator", role: "operator", passwordHash: await hashPassword("Pw-123456789"), totpSecret: secret } });
  await db.adminUser.create({ data: { email: "fin@onbet.test", name: "Fin", role: "finance", passwordHash: await hashPassword("Pw-123456789"), totpSecret: secret } });
  const login = async (email: string) =>
    (await app.inject({ method: "POST", url: "/admin/v1/auth/login", payload: { email, password: "Pw-123456789", code: totp(secret) } })).cookies.find((c) => c.name === "onbet_admin")!.value;
  const ops = await login("ops@onbet.test");
  const fin = await login("fin@onbet.test");
  assert.equal((await app.inject({ url: "/admin/v1/support", cookies: { onbet_admin: fin } })).statusCode, 403);

  const list = (await app.inject({ url: "/admin/v1/support", cookies: { onbet_admin: ops } })).json();
  assert.ok(list.length >= 1);
  const waiting = await db.supportConversation.create({ data: { channel: "web", guestKey: "g".repeat(32), status: "waiting_agent" } });
  const list2 = (await app.inject({ url: "/admin/v1/support", cookies: { onbet_admin: ops } })).json();
  assert.equal(list2[0].id, waiting.id, "waiting conversations come first");

  const r = await app.inject({ method: "POST", url: `/admin/v1/support/${waiting.id}/reply`, payload: { text: "در خدمتم" }, cookies: { onbet_admin: ops } });
  assert.equal(r.json().sender, "agent");
  assert.equal(r.json().agentName, "Operator");
  await app.inject({ method: "POST", url: `/admin/v1/support/${waiting.id}/close`, cookies: { onbet_admin: ops } });
  const detail = (await app.inject({ url: `/admin/v1/support/${waiting.id}`, cookies: { onbet_admin: ops } })).json();
  assert.equal(detail.status, "closed");
  assert.deepEqual(detail.messages.map((m: { sender: string }) => m.sender), ["agent", "bot"]);

  const failing = new TelegramApi(TOKEN, "https://tg.test", (async () => {
    throw new Error(`connect ECONNREFUSED https://tg.test/bot${TOKEN}/sendMessage`);
  }) as typeof fetch);
  await assert.rejects(() => failing.sendMessage(1, "x"), (e: Error) => !e.message.includes(TOKEN) && e.message.includes("***"));
  assert.throws(() => new TelegramApi("not-a-token"), /invalid format/);
});
