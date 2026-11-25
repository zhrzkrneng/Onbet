# Onbet

پلتفرم پیش‌بینی و شرط‌بندی ورزشی — سایت مشتری + پنل ادمین.

- آرشیو UI/UX: [docs/ui-ux/README.md](docs/ui-ux/README.md)
- آرشیو بک‌اند: [docs/backend/README.md](docs/backend/README.md)
- نمونه بصری: `design/prototype/index.html` را در مرورگر باز کنید.

وضعیت: **شروع پیاده‌سازی** — لایه‌ی داده (`packages/feed`) آماده است.

## راه‌اندازی
```bash
npm install
cp .env.example .env   # کلید ODDSPAPI_API_KEY را وارد کنید (بدون کلید، داده‌ی آزمایشی استفاده می‌شود)
npm run feed:smoke     # نمایش بازی‌ها و ضرایب 1xbet
npm test
```
