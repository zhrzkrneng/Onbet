"use client";

/** Browser-side API calls through the same-origin /api proxy (session cookie included). */

export class ClientError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly data: Record<string, unknown>,
  ) {
    super(code);
  }
}

export async function apiFetch<T>(path: string, init: { method?: "GET" | "POST"; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: init.method ?? "GET",
      credentials: "same-origin",
      headers: init.body !== undefined ? { "content-type": "application/json" } : undefined,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
    });
  } catch {
    throw new ClientError(0, "network", {});
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new ClientError(res.status, String(data.error ?? `http_${res.status}`), data);
  return data as T;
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
};

export function errorMessage(e: unknown): string {
  if (e instanceof ClientError) {
    const base = MESSAGES[e.code] ?? "خطایی رخ داد. دوباره تلاش کنید.";
    if (e.code === "invalid_code" && typeof e.data.attemptsLeft === "number") return `${base} (${e.data.attemptsLeft} تلاش باقی مانده)`;
    if ((e.code === "invalid_amount" || e.code === "stake_too_low") && typeof e.data.min === "number") return `${base} حداقل: ${new Intl.NumberFormat("en-US").format(e.data.min)} تومان`;
    return base;
  }
  return "خطایی رخ داد. دوباره تلاش کنید.";
}
