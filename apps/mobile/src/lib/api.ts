/** API client for the app: same endpoints as the website, authenticated with a Bearer session token. */
import Constants from "expo-constants";
import { Platform } from "react-native";

/**
 * Base URL: EXPO_PUBLIC_API_URL (e.g. http://192.168.1.20:4000 for a phone on the same Wi-Fi).
 * Fallback in development: the computer running Metro, port 4000.
 */
function defaultApiUrl(): string {
  const env = process.env.EXPO_PUBLIC_API_URL;
  if (env) return env.replace(/\/$/, "");
  if (Platform.OS === "web") return "http://localhost:4000";
  const host = Constants.expoConfig?.hostUri?.split(":")[0];
  return `http://${host ?? "localhost"}:4000`;
}
export const API_URL = defaultApiUrl();

let authToken: string | null = null;
let onUnauthorized: (() => void) | null = null;
export const setAuthToken = (t: string | null) => {
  authToken = t;
};
export const setUnauthorizedHandler = (f: (() => void) | null) => {
  onUnauthorized = f;
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly data: Record<string, unknown>,
  ) {
    super(code);
  }
}

type Method = "GET" | "POST" | "PUT" | "DELETE";

async function handle<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const code = String(data.error ?? `http_${res.status}`);
    if (res.status === 401 && authToken) onUnauthorized?.();
    throw new ApiError(res.status, code, data);
  }
  return data as T;
}

export async function api<T>(path: string, init: { method?: Method; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (authToken) headers.authorization = `Bearer ${authToken}`;
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(init.timeoutMs ?? 15_000),
    });
  } catch {
    throw new ApiError(0, "network", {});
  }
  return handle<T>(res);
}

/** Multipart upload of one image (field "file"), e.g. KYC documents. */
export async function upload<T>(path: string, file: { uri: string; name: string; type: string }): Promise<T> {
  const body = new FormData();
  if (Platform.OS === "web") {
    const blob = await (await fetch(file.uri)).blob();
    body.append("file", blob, file.name);
  } else {
    // React Native's FormData accepts { uri, name, type } for files.
    body.append("file", file as unknown as Blob);
  }
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { method: "POST", headers: authToken ? { authorization: `Bearer ${authToken}` } : {}, body, signal: AbortSignal.timeout(60_000) });
  } catch {
    throw new ApiError(0, "network", {});
  }
  return handle<T>(res);
}

const MESSAGES: Record<string, string> = {
  network: "اتصال به سرور برقرار نشد. اینترنت خود را بررسی کنید.",
  unauthorized: "لطفاً دوباره وارد حساب شوید.",
  invalid_phone: "شماره موبایل معتبر نیست.",
  otp_too_soon: "کد قبلی هنوز معتبر است؛ کمی بعد دوباره تلاش کنید.",
  otp_hourly_limit: "تعداد درخواست کد بیش از حد مجاز است؛ یک ساعت بعد تلاش کنید.",
  otp_ip_limit: "درخواست‌های زیادی از این شبکه ارسال شده؛ بعداً تلاش کنید.",
  otp_expired: "کد منقضی شده است؛ کد جدید بگیرید.",
  otp_attempts_exceeded: "تعداد تلاش‌ها زیاد بود؛ کد جدید بگیرید.",
  invalid_code: "کد وارد شده درست نیست.",
  terms_required: "برای ساخت حساب، تأیید سن و قوانین لازم است.",
  account_blocked: "حساب شما مسدود شده است. با پشتیبانی تماس بگیرید.",
  insufficient_balance: "موجودی کیف پول کافی نیست.",
  odds_changed: "ضرایب تغییر کرد. ضرایب جدید را بررسی و دوباره ثبت کنید.",
  selection_unavailable: "برخی انتخاب‌ها معلق شده‌اند. آن‌ها را حذف کنید.",
  stake_too_low: "مبلغ شرط کمتر از حداقل مجاز است.",
  stake_too_high: "مبلغ شرط بیشتر از حداکثر مجاز است.",
  max_payout_exceeded: "برد احتمالی بیشتر از سقف مجاز است.",
  same_event_in_multi: "در شرط ترکیبی از هر بازی فقط یک انتخاب مجاز است.",
  multi_needs_two: "شرط ترکیبی حداقل دو انتخاب لازم دارد.",
  invalid_amount: "مبلغ وارد شده معتبر نیست.",
  invalid_iban: "شماره شبا معتبر نیست.",
  payment_gateway_unavailable: "درگاه پرداخت در دسترس نیست.",
  payment_not_found: "پرداخت پیدا نشد.",
  kyc_required: "برای برداشت ابتدا احراز هویت را کامل کنید.",
  invalid_name: "نام و نام خانوادگی را به درستی وارد کنید.",
  invalid_national_id: "کد ملی معتبر نیست.",
  invalid_birth_date: "تاریخ تولد معتبر نیست (مثال: ۱۳۷۵/۰۴/۱۸).",
  underage: "برای استفاده از Onbet باید حداقل ۱۸ سال داشته باشید.",
  national_id_taken: "این کد ملی قبلاً برای حساب دیگری ثبت شده است.",
  kyc_locked: "اطلاعات احراز هویت در حال بررسی یا تأییدشده است و قابل تغییر نیست.",
  kyc_profile_required: "ابتدا اطلاعات هویتی را ثبت کنید.",
  kyc_documents_required: "هر دو تصویر (کارت ملی و سلفی) را بارگذاری کنید.",
  unsupported_image: "فقط تصویر JPG، PNG یا WebP قابل قبول است.",
  file_too_large: "حجم تصویر بیش از ۵ مگابایت است.",
  invalid_limit: "سقف باید حداقل ۱۰,۰۰۰ تومان باشد.",
  cashout_changed: "مبلغ کش‌اوت تغییر کرد؛ مبلغ جدید را بررسی کنید.",
  cashout_unavailable: "کش‌اوت این شرط در حال حاضر ممکن نیست.",
  bet_not_found: "شرط پیدا نشد.",
  self_excluded: "حساب شما در دوره‌ی خودمحرومیت است؛ واریز و شرط تا پایان دوره بسته است.",
  invalid_push_token: "ثبت اعلان روی این گوشی ممکن نشد.",
};

const PERIOD_FA: Record<string, string> = { day: "روزانه", week: "هفتگی", month: "ماهانه" };
const KIND_FA: Record<string, string> = { deposit: "واریز", stake: "مبلغ شرط" };
const money = (n: unknown) => new Intl.NumberFormat("en-US").format(Number(n));
const dtf = new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tehran" });

export function errorMessage(e: unknown): string {
  if (!(e instanceof ApiError)) return "خطایی رخ داد. دوباره تلاش کنید.";
  const base = MESSAGES[e.code] ?? "خطایی رخ داد. دوباره تلاش کنید.";
  if (e.code === "invalid_code" && typeof e.data.attemptsLeft === "number") return `${base} (${e.data.attemptsLeft} تلاش باقی مانده)`;
  if (e.code === "limit_exceeded")
    return `سقف ${KIND_FA[String(e.data.kind)] ?? ""} ${PERIOD_FA[String(e.data.period)] ?? ""} شما ${money(e.data.limit)} تومان است؛ در این بازه ${money(e.data.remaining)} تومان دیگر مجاز است.`;
  if (e.code === "self_excluded" && typeof e.data.until === "string") return `${base} (تا ${dtf.format(new Date(e.data.until))})`;
  if ((e.code === "invalid_amount" || e.code === "stake_too_low") && typeof e.data.min === "number") return `${base} حداقل: ${money(e.data.min)} تومان`;
  return base;
}

// ------------------------------------------------------------------ types (same shapes as the website)

export type EventStatus = "upcoming" | "live" | "finished" | "cancelled";
export interface Sport { id: number; slug: string; name: string; live: number; upcoming: number }
export interface Team { id: number; name: string; abbr: string | null; logoUrl: string | null }
export interface Outcome { id: number; name: string; odds: number; active: boolean }
export interface Market { id: number; key: string; name: string; type: string | null; line: number | null; suspended: boolean; outcomes: Outcome[] }
export interface EventBase {
  id: number;
  sport: { slug: string; name: string };
  league: { id: number; name: string; country: string | null };
  home: Team;
  away: Team;
  startAt: string;
  status: EventStatus;
  score: { home: number; away: number } | null;
}
export interface EventItem extends EventBase { mainMarket: Market | null; marketsCount: number }
export interface EventDetail extends EventBase { markets: Market[] }
export interface Page<T> { total: number; items: T[] }

export interface Me {
  id: number;
  phone: string;
  balance: number;
  currency: string;
  kycStatus: "none" | "pending" | "verified" | "rejected" | null;
  excludedUntil: string | null;
  realityCheckMinutes: number | null;
}

export type CashoutQuote = { available: true; amount: number } | { available: false; reason: string };
export interface Bet {
  id: number;
  type: "single" | "multi";
  stake: number;
  totalOdds: number;
  potentialWin: number;
  status: "open" | "won" | "lost" | "void" | "cashed_out";
  payout: number | null;
  placedAt: string;
  cashout?: CashoutQuote | null;
  selections: { id: number; eventId: number; odds: number; result: string; eventName: string; marketName: string; pick: string }[];
}

export interface Wallet {
  balance: number;
  pendingWithdrawal: number;
  entries: { id: string; type: string; amount: number; balanceAfter: number; createdAt: string }[];
}

export type KycStatus = "none" | "pending" | "verified" | "rejected";
export interface Limit { kind: "deposit" | "stake"; period: "day" | "week" | "month"; amount: number | null; used: number; pendingAmount: number | null; pendingRemove: boolean; pendingAt: string | null }
export interface Account {
  kyc: {
    level: 0 | 1 | 2;
    status: KycStatus;
    firstName: string | null;
    lastName: string | null;
    nationalId: string | null;
    birthDate: string | null;
    age: number | null;
    documents: { idCard: boolean; selfie: boolean };
    rejectReason: string | null;
    submittedAt: string | null;
  };
  limits: Limit[];
  excludedUntil: string | null;
  realityCheckMinutes: number | null;
}

export interface NotificationItem { id: number; category: string; type: string; title: string; body: string; url: string | null; read: boolean; createdAt: string }
export interface SupportMessage { id: number; sender: "user" | "bot" | "agent"; text: string; agentName: string | null; createdAt: string }
