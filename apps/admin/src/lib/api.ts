"use client";

/** Admin API client: /api/* is proxied to the API's /admin/v1/* (same-origin admin cookie). */
export class AdminError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly data: Record<string, unknown>,
  ) {
    super(code);
  }
}

type Method = "GET" | "POST" | "PATCH" | "DELETE";

export async function call<T>(path: string, method: Method = "GET", body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: body !== undefined && !(body instanceof FormData) ? { "content-type": "application/json" } : undefined,
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch {
    throw new AdminError(0, "network", {});
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status === 401 && !path.startsWith("/auth/") && typeof window !== "undefined") {
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
  }
  if (!res.ok) throw new AdminError(res.status, String(data.error ?? `http_${res.status}`), data);
  return data as T;
}

const MESSAGES: Record<string, string> = {
  network: "اتصال به سرور برقرار نشد.",
  invalid_credentials: "ایمیل یا رمز عبور اشتباه است.",
  totp_required: "کد دومرحله‌ای را وارد کنید.",
  invalid_totp: "کد دومرحله‌ای اشتباه است.",
  totp_not_enrolled: "ورود دومرحله‌ای برای این حساب فعال نشده است.",
  account_locked: "به دلیل تلاش‌های ناموفق، حساب موقتاً قفل شده است.",
  forbidden: "به این بخش دسترسی ندارید.",
  insufficient_balance: "موجودی کاربر کافی نیست.",
  withdrawal_not_pending: "این درخواست قبلاً بررسی شده است.",
  bet_not_open: "این شرط باز نیست.",
  unsupported_image: "فقط تصاویر JPG، PNG یا WebP مجاز است.",
  file_too_large: "حجم فایل بیش از ۵ مگابایت است.",
  invalid_request: "اطلاعات وارد شده معتبر نیست.",
  kyc_not_pending: "این درخواست قبلاً بررسی شده است.",
  kyc_not_found: "درخواست احراز هویت پیدا نشد.",
  reason_required: "دلیل رد را انتخاب کنید.",
  invalid_margin: "حاشیه باید بین ۰ تا ۳۰ درصد باشد.",
  feed_unavailable: "منبع داده (OddsPapi) در دسترس نیست؛ اتصال اینترنت سرور را بررسی کنید و دوباره تلاش کنید.",
};

export function msg(e: unknown): string {
  if (e instanceof AdminError) {
    if (e.code === "account_locked" && typeof e.data.retryAfter === "number") return `${MESSAGES.account_locked} (${Math.ceil(e.data.retryAfter / 60)} دقیقه)`;
    return MESSAGES[e.code] ?? `خطا: ${e.code}`;
  }
  return "خطایی رخ داد.";
}

export const money = (n: number | null | undefined) => new Intl.NumberFormat("en-US").format(Math.round(n ?? 0));
const dtf = new Intl.DateTimeFormat("fa-IR", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Tehran" });
export const when = (iso: string | null | undefined) => (iso ? dtf.format(new Date(iso)) : "—");
export const faNum = (n: number) => new Intl.NumberFormat("fa-IR").format(n);
