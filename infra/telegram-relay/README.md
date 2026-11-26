# اتصال بات تلگرام از ایران

`api.telegram.org` از داخل ایران مسدود است. یکی از این سه راه را انتخاب کنید و بعد این دستور را بزنید:

```bash
npm run telegram:check -w @onbet/api
```

## راه ۱: پروکسی محلی (ساده‌ترین برای توسعه)
اگر Clash، v2rayN، Nekoray یا مشابه روی سیستم دارید، آن را روشن کنید و پورت **HTTP** آن را در `.env` بگذارید:
```
TELEGRAM_PROXY_URL=http://127.0.0.1:7890
```
پورت‌های رایج: Clash `7890` · v2rayN `10809` · Nekoray `2080`. فقط پروکسی HTTP پشتیبانی می‌شود (نه SOCKS).

## راه ۲: relay رایگان روی Cloudflare Workers
1. در [dash.cloudflare.com](https://dash.cloudflare.com) وارد شوید ← **Workers & Pages** ← **Create** ← **Create Worker**.
2. محتوای فایل [worker.js](worker.js) را جای کد پیش‌فرض بگذارید و **Deploy** کنید.
3. (اختیاری، توصیه‌شده) در **Settings → Variables** یک متغیر `ALLOWED_BOT_ID` بسازید با عددِ قبل از `:` در توکن بات.
   - **روش جایگزین (اتصال به GitHub):** اگر Worker را با «Import a repository» ساخته‌اید، در **Settings → Build** مقدار **Root directory** را `infra/telegram-relay` بگذارید. تنظیمات Worker در [wrangler.jsonc](wrangler.jsonc) است و `name` آن باید با اسم Worker در داشبورد یکی باشد. بدون این کار، build با خطای «run in the root of a workspace» شکست می‌خورد.
4. آدرس Worker را در `.env` بگذارید:
```
TELEGRAM_API_BASE=https://onbet-tg.<your-subdomain>.workers.dev
```
5. اگر `TELEGRAM_PROXY_URL` را قبلاً گذاشته‌اید، جلویش `#` بگذارید؛ وگرنه درخواست‌ها به relay هم از پروکسی رد می‌شوند و اگر پروکسی کار نکند، relay هم کار نمی‌کند.

اگر دامنه‌ی `workers.dev` هم از اینترنت شما باز نشد، Worker را به یک دامنه‌ی شخصی روی Cloudflare وصل کنید.

## راه ۳: سرور خارج از ایران
روی سرور production (خارج از ایران) هیچ تنظیمی لازم نیست؛ بات مستقیم وصل می‌شود.

## گروه کارشناسان
بعد از برقراری اتصال: یک گروه تلگرام بسازید ← بات را عضو کنید ← در گروه `/id` بفرستید ← عدد را در `.env` بگذارید:
```
TELEGRAM_SUPPORT_CHAT_ID=-100xxxxxxxxxx
```
سپس سرور API را دوباره اجرا کنید.
