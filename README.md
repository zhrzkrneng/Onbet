# Onbet

پلتفرم پیش‌بینی و شرط‌بندی ورزشی — سایت مشتری + پنل ادمین.

- آرشیو UI/UX: [docs/ui-ux/README.md](docs/ui-ux/README.md)
- آرشیو بک‌اند: [docs/backend/README.md](docs/backend/README.md)
- نمونه بصری: `design/prototype/index.html` را در مرورگر باز کنید.

وضعیت: **پیاده‌سازی** — لایه‌ی داده (`packages/feed`) و سرور API (`apps/api`) آماده است.

## راه‌اندازی
```bash
npm install
cp .env.example .env   # کلید ODDSPAPI_API_KEY را وارد کنید (بدون کلید، داده‌ی آزمایشی استفاده می‌شود)
npm run db:up          # PostgreSQL در Docker روی پورت 5433
npm run db:push        # ساخت جداول
npm run sync:once      # یک دور همگام‌سازی بازی‌ها و ضرایب 1xbet (~۶ درخواست OddsPapi)
npm run api:dev        # سرور API روی http://localhost:4000
npm run web:dev        # سایت مشتری روی http://localhost:3000 (در ترمینال دوم)
npm test
```

## سایت مشتری (`apps/web`)
Next.js 15، فارسی و راست‌به‌چپ، با همان سیستم طراحی نمونه‌ی تأییدشده. صفحات: خانه (`/`)، زنده (`/live`)، ورزش و لیگ (`/sports/:slug?league=`)، جزئیات بازی (`/match/:id`)، کیف پول (`/wallet`)، شرط‌های من (`/bets`)، درگاه آزمایشی (`/pay/sandbox/:id`).

## پنل ادمین (`apps/admin`) — http://localhost:3001
```bash
npm run admin:create -w @onbet/api -- --email you@example.com --name "نام" --role superadmin
npm run dev -w @onbet/admin
```
دستور اول رمز عبور و کلید ورود دومرحله‌ای را **فقط یک بار** نمایش می‌دهد؛ کلید را در Google Authenticator (یا مشابه) وارد کنید. نقش‌ها: `superadmin`، `operator`، `finance`، `content`.

## حساب، کیف پول و شرط (فاز ۲)
- ورود فقط با موبایل + کد پیامکی. در توسعه کد در لاگ سرور API چاپ می‌شود؛ با `OTP_DEV_ECHO=true` در `.env` در خود مودال هم نمایش داده می‌شود.
- واریز فعلاً فقط با **درگاه آزمایشی** (بدون پول واقعی؛ در production خودکار خاموش است).
- تسویه‌ی شرط‌ها: `npm run settle:once -w @onbet/api`

| مسیر | توضیح |
|---|---|
| `POST /v1/auth/otp` · `POST /v1/auth/verify` · `POST /v1/auth/logout` · `GET /v1/me` | احراز هویت |
| `GET /v1/wallet` · `POST /v1/wallet/deposits` · `POST /v1/wallet/withdrawals` · `GET /v1/payments/:id` | کیف پول |
| `POST /v1/bets` · `GET /v1/bets?status=open\|settled` | شرط |

## API عمومی
| مسیر | توضیح |
|---|---|
| `GET /health` | سلامت سرور و دیتابیس |
| `GET /v1/sports` | ورزش‌ها با تعداد بازی زنده/پیش‌رو |
| `GET /v1/sports/:slug/leagues` | لیگ‌های یک ورزش |
| `GET /v1/events?sport=&league=&status=&limit=&offset=` | لیست بازی‌ها با بازار اصلی ۱X۲ (زنده‌ها اول) |
| `GET /v1/events/:id` | جزئیات بازی با همه‌ی بازارها و ضرایب |
