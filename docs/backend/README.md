# آرشیو بک‌اند — Onbet

> مرجع معماری، دیتابیس و API. هر تغییر بک‌اند ابتدا اینجا و در [CHANGELOG.md](CHANGELOG.md) ثبت می‌شود.

## ۱. پشته فناوری (پیشنهادی)

| لایه | فناوری | دلیل |
|---|---|---|
| فرانت مشتری | Next.js 15 (React) + TypeScript + Tailwind | SSR برای سئو، RTL، سرعت |
| پنل ادمین | Next.js (اپ جدا در همان مونوریپو) + TanStack Table | جداسازی امنیتی |
| API | NestJS (Node.js + TypeScript) | ماژولار، مناسب سیستم مالی |
| دیتابیس | PostgreSQL | تراکنش‌های ACID برای کیف پول |
| کش و صف | Redis + BullMQ | ضرایب لحظه‌ای، تسویه شرط‌ها |
| بلادرنگ | WebSocket (Socket.IO) | به‌روزرسانی ضرایب و نتایج زنده |
| فایل‌ها | S3-compatible (MinIO) | تصاویر بنر، لوگو تیم‌ها |
| استقرار | Docker Compose ← بعداً Kubernetes | |

## ۲. ساختار مونوریپو
```
apps/
  web/        سایت مشتری
  admin/      پنل ادمین
  api/        بک‌اند NestJS
packages/
  ui/         کامپوننت‌ها و توکن‌های طراحی مشترک
  types/      تایپ‌های مشترک
docs/         آرشیوها
design/       نمونه‌های بصری
```

## ۳. ماژول‌های بک‌اند
| ماژول | مسئولیت |
|---|---|
| Auth | ثبت‌نام، OTP، JWT + Refresh، نقش‌ها |
| Users | پروفایل، KYC، محدودیت‌های بازی مسئولانه |
| Sports | ورزش، کشور، لیگ، تیم |
| Events | بازی‌ها، وضعیت، نتیجه |
| Markets & Odds | بازارها، گزینه‌ها، ضرایب، تعلیق، تاریخچه ضریب |
| Betslip & Bets | اعتبارسنجی، ثبت شرط تک/ترکیبی/سیستمی، تسویه |
| Wallet | دفتر کل دوطرفه (Ledger)، واریز، برداشت |
| Payments | اتصال درگاه‌ها، callback، تطبیق |
| CMS & Media | بنرها، بخش‌های صفحه، آپلود تصاویر |
| Promotions | بونوس، کد |
| Admin & Audit | لاگ فعالیت ادمین‌ها، گزارش‌ها |
| Realtime | انتشار تغییر ضرایب/نتایج |

## ۴. مدل داده (خلاصه)
```
users(id, phone, email, password_hash, status, kyc_status, created_at)
roles(id, name) · user_roles(user_id, role_id)
sports(id, name, slug, icon) · leagues(id, sport_id, country, name, logo_url)
teams(id, name, logo_url)
events(id, league_id, home_team_id, away_team_id, start_at, status, score_home, score_away, minute)
markets(id, event_id, type, name, status)
outcomes(id, market_id, name, odds, status)
odds_history(id, outcome_id, odds, changed_at)
bets(id, user_id, type, stake, total_odds, potential_win, status, placed_at, settled_at)
bet_selections(id, bet_id, outcome_id, odds_at_placement, result)
wallets(id, user_id, currency, balance)
ledger_entries(id, wallet_id, amount, direction, ref_type, ref_id, created_at)
payments(id, user_id, kind[deposit|withdraw], gateway, amount, status, gateway_ref)
banners(id, image_url, link, position, sort, starts_at, ends_at, active)
media(id, url, mime, size, folder, uploaded_by)
promotions(id, title, type, rules_json, active)
audit_logs(id, admin_id, action, entity, entity_id, payload, created_at)
```

## ۵. API (نمونه)
| متد | مسیر | توضیح |
|---|---|---|
| POST | `/auth/otp` · `/auth/register` · `/auth/login` | احراز هویت |
| GET | `/sports` · `/leagues?sport=` | درخت ورزش |
| GET | `/events?status=live` · `/events/:id` | بازی‌ها |
| POST | `/bets` | ثبت شرط (اعتبارسنجی ضریب و موجودی در تراکنش) |
| GET | `/me/bets` · `/me/wallet` | حساب کاربر |
| POST | `/wallet/deposit` · `/wallet/withdraw` | مالی |
| WS | `odds:update`, `event:score` | بلادرنگ |
| — | `/admin/*` | CRUD تمام ماژول‌ها (نیازمند نقش) |

## ۶. امنیت و انطباق
- رمزها با Argon2، ورود دومرحله‌ای برای ادمین.
- همه عملیات مالی داخل تراکنش دیتابیس و با Idempotency-Key.
- Rate limit روی ورود و ثبت شرط؛ لاگ ممیزی برای ادمین‌ها.
- بررسی سن ۱۸+ و KYC پیش از برداشت.
- **مهم:** راه‌اندازی عملیاتی شرط‌بندی با پول واقعی نیازمند مجوز قانونی در حوزه قضایی محل فعالیت است و درگاه پرداخت باید متناسب با آن انتخاب شود.
