# آرشیو بک‌اند — Onbet

> مرجع معماری، دیتابیس و API. هر تغییر بک‌اند ابتدا اینجا و در [CHANGELOG.md](CHANGELOG.md) ثبت می‌شود.

## ۱. پشته فناوری (پیشنهادی)

| لایه | فناوری | دلیل |
|---|---|---|
| فرانت مشتری | Next.js 15 (React) + TypeScript + Tailwind | SSR برای سئو، RTL، سرعت |
| پنل ادمین | Next.js (اپ جدا در همان مونوریپو) + TanStack Table | جداسازی امنیتی |
| API | Fastify 5 (Node.js + TypeScript) + Prisma 6 | سبک و سریع؛ ساختار ماژولار در پوشه‌ها (به‌جای NestJS، بند ۶.۵) |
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
  mobile/     اپ موبایل React Native (Expo)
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
| Feed (Providers) | آداپتور منابع داده‌ی خارجی، همگام‌سازی، نگاشت، حاشیه‌ی سود (بند ۶) |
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

## ۶. منبع داده‌ی بازی‌ها و ضرایب (Data Feed)

**نیاز کاربر:** بازی‌ها و ضرایب به‌صورت دستی در سایت تعریف نشوند و از یک منبع خارجی (درخواست اولیه: سایت 1xbet) خوانده و نمایش داده شوند. پرداخت و کیف پول متعلق به خود Onbet است.

### ۶.۱ تصمیم: خواندن از طریق «لایه‌ی تأمین‌کننده» نه اسکرپ مستقیم
اسکرپ کردن (Scrape) مستقیم سایت 1xbet توصیه **نمی‌شود**:
| مشکل | توضیح |
|---|---|
| قوانین استفاده | کپی خودکار محتوا و ضرایب، خلاف قوانین استفاده‌ی آن سایت است و ریسک حقوقی دارد |
| ناپایداری | ساختار صفحه و API داخلی بدون اطلاع تغییر می‌کند؛ ضد ربات (Cloudflare)، محدودیت IP و فیلترینگ جغرافیایی |
| تأخیر ضرایب | در بازی زنده، ضریب کهنه = ضرر مستقیم مالی برای Onbet |
| تسویه | نتیجه‌ی رسمی و قابل استناد برای تسویه‌ی شرط‌ها ندارید |

راه‌حل: یک **رابط مشترک (Adapter)** تعریف می‌کنیم؛ هر منبع داده یک پیاده‌سازی از آن است و از پنل ادمین انتخاب می‌شود:
```ts
interface OddsProvider {
  listSports(): Promise<Sport[]>
  listEvents(q: { sport?: string; live?: boolean; from?: Date }): Promise<ProviderEvent[]>
  getMarkets(eventId: string): Promise<ProviderMarket[]>
  subscribeLive?(onUpdate: (u: OddsUpdate | ScoreUpdate) => void): Unsubscribe
  getResult(eventId: string): Promise<EventResult>   // برای تسویه
}
```
گزینه‌های پیاده‌سازی (به ترتیب پیشنهاد):
1. **فید رسمی و دارای مجوز** — مثل Sportradar / Betradar، Genius Sports، OddsMatrix، The Odds API، API-Football (برای شروع ارزان‌تر).
2. **API همکاری رسمی 1xbet** — فقط در صورت داشتن قرارداد/دسترسی رسمی از آن‌ها (مثلاً از طریق برنامه‌ی همکاری). اگر دسترسی رسمی بدهند، فقط یک Adapter جدید نوشته می‌شود.
3. **منبع دستی (Manual)** — ادمین بازی و ضریب را خودش وارد می‌کند؛ پشتیبان در صورت قطع فید.

### ۶.۲ جریان داده
```
Provider API ──► Sync Worker (BullMQ, هر ۳۰-۶۰ ثانیه برای پیش‌بازی)
             └─► Live Stream (WebSocket/Push از فید) ──► Redis (ضرایب لحظه‌ای)
                                                   └─► PostgreSQL (events/markets/outcomes + odds_history)
Redis ──► Socket.IO ──► سایت مشتری (odds:update, event:score)
Provider.getResult ──► Settlement Job ──► Bets + Wallet Ledger
```
- **نگاشت (Mapping):** جدول‌های `provider_refs(entity, local_id, provider, external_id)` برای اتصال تیم/لیگ/بازی خارجی به رکورد داخلی.
- **حاشیه‌ی سود (Margin):** ضریب نمایش‌داده‌شده = ضریب فید با اعمال حاشیه‌ی تنظیم‌شده در ادمین (کلی، به ازای ورزش یا لیگ).
- **ایمنی ریسک:** اگر آخرین به‌روزرسانی بازار بیش از N ثانیه قدیمی باشد ← بازار خودکار **تعلیق** شود. سقف مبلغ شرط و سقف برد به ازای بازار.
- **کنترل ادمین:** مخفی کردن ورزش/لیگ، override دستی ضریب، تعلیق، وضعیت اتصال فید.

### ۶.۳ تصمیم کاربر و نتیجه‌ی بررسی (۱۴۰۵/۰۹/۰۵)
- **انتخاب کاربر:** خواندن بازی‌ها و ضرایب از «API رسمی 1xbet».
- **نتیجه‌ی بررسی:** 1xbet به‌صورت عمومی **API رسمی فید ضرایب یا سرویس B2B** برای اپراتورهای دیگر ارائه نمی‌دهد. برنامه‌ی شناخته‌شده‌ی آن‌ها (1xPartners) همکاری در فروش (Affiliate) است، یعنی ارجاع کاربر به خود 1xbet؛ نه نمایش ضرایب با درگاه پرداخت مستقل.
- **راه‌های عملی:**
  1. **تجمیع‌کننده‌های ضرایب که ضرایب 1xbet را از طریق API می‌دهند:** مثل OddsPapi (سطح رایگان ۲۵۰ درخواست در ماه) و SportsGameOdds. با فیلتر `bookmaker=1xbet` همان بازی‌ها و ضرایب 1xbet دریافت می‌شود. پیاده‌سازی: `OddsPapiProvider` / `SportsGameOddsProvider`. پیش از استفاده‌ی تجاری، قوانین استفاده و مجوز آن‌ها بررسی شود.
  2. **تماس مستقیم با 1xbet** برای قرارداد اختصاصی؛ در صورت موفقیت فقط `OneXBetProvider` اضافه می‌شود.
- **وضعیت:** ✅ کاربر گزینه‌ی ۱ با **OddsPapi** را تأیید کرد (۱۴۰۵/۰۹/۰۵) و پیاده‌سازی شد.
- **اتصال واقعی تأیید شد (۱۴۰۵/۰۹/۰۵):** با کلید کاربر، ۲۷۵ بازی فوتبال با ضرایب 1xbet برای ۴۸ ساعت آینده دریافت شد؛ هر اجرای `feed:smoke` حدود ۴ درخواست مصرف می‌کند.

### ۶.۳.۱ پیاده‌سازی: پکیج `packages/feed` (`@onbet/feed`)
| فایل | نقش |
|---|---|
| `src/types.ts` | مدل‌های نرمال‌شده: Sport، League، SportEvent، Market، Outcome، Score، Settlement |
| `src/provider.ts` | رابط `OddsProvider` (تمام منابع داده آن را پیاده می‌کنند) |
| `src/oddspapi/client.ts` | کلاینت HTTP: کلید `apiKey` در query، رعایت فاصله‌ی زمانی هر endpoint، تلاش مجدد روی `RATE_LIMITED` با `retryMs`، خطای `QuotaExceededError` |
| `src/oddspapi/provider.ts` | `OddsPapiProvider` با `bookmaker=1xbet`: fixtures ← رویدادها، odds ← بازارها، scores، settlements؛ کش نام بازارها |
| `src/mock/provider.ts` | `MockProvider` برای توسعه بدون مصرف سهمیه |
| `src/margin.ts` | `applyMargin`: ضریب ÷ (۱ + حاشیه)، گرد به پایین، حداقل 1.01 |
| `src/factory.ts` | اگر `ODDSPAPI_API_KEY` ست باشد OddsPapi، وگرنه Mock |
| `src/cli.ts` | تست دود: `npm run feed:smoke` (حدود ۴ درخواست در حالت واقعی) |

**جزئیات OddsPapi v4:** آدرس `https://api.oddspapi.io/v4`، اسلاگ بوکمیکر `1xbet`، شناسه‌ی بازار/نتیجه بین همه‌ی بوکمیکرها ثابت است (مثلاً 101 = نتیجه‌ی نهایی با نتایج 101/102/103)، ضرایب اعشاری در `bookmakerOdds.1xbet.markets.{marketId}.outcomes.{outcomeId}.players.0.price`، وضعیت بازی `statusId` (0 پیش‌رو، 1 زنده، 2 تمام، 3 لغو).

**محدودیت‌ها (مهم):**
- پلن رایگان فقط **۲۵۰ درخواست در ماه** است؛ برای توسعه کافی است، برای سایت واقعی **پلن پولی لازم است**.
- نسخه‌ی v4 **WebSocket ندارد**؛ ضرایب زنده با Polling خوانده می‌شود (حداقل ۰.۵ ثانیه بین درخواست‌های odds). WebSocket در v5 (سازمانی) است.
- طبق قوانین OddsPapi، فروش مجدد داده به‌صورت «محصول مستقل» ممنوع است؛ نمایش در سایت شرط‌بندی صراحتاً ذکر نشده و **پیش از راه‌اندازی تجاری باید از OddsPapi استعلام شود**.

### ۶.۴ پرداخت
درگاه پرداخت، کیف پول، واریز/برداشت و دفتر کل کاملاً داخلی Onbet است و به منبع داده وابسته نیست. **توجه:** چون شرط‌ها در Onbet ثبت می‌شوند، Onbet خودش طرف شرط است و پرداخت برد کاربران از موجودی Onbet انجام می‌شود؛ مدیریت ریسک بند ۶.۲ ضروری است.

## ۶.۵ سرور API — پیاده‌سازی فاز ۱ (`apps/api`)

**تغییر تصمیم فناوری:** به‌جای NestJS از **Fastify 5** استفاده شد (سبک‌تر، سریع‌تر، تست ساده‌تر با `inject`). ساختار ماژولار در پوشه‌ها حفظ می‌شود. ORM: **Prisma 6** روی **PostgreSQL 17** (Docker، پورت 5433).

| بخش | فایل |
|---|---|
| مدل داده | `prisma/schema.prisma`: Sport، League (با `marginPercent` اختصاصی)، Team، Event (`hidden`، امتیاز، `oddsSyncedAt`)، Market (`syncedAt`)، Outcome (`sourceOdds` و `odds` با حاشیه)، OddsHistory، SyncRun، Setting |
| همگام‌سازی | `src/sync/sync.service.ts`: `syncSports` · `syncEvents(sport)` · `syncOdds(eventIds)` (اعمال حاشیه، ثبت تاریخچه فقط هنگام تغییر، تعلیق بازارهای حذف‌شده) · `syncScores` · `pickOddsTargets` (اول زنده، بعد نزدیک‌ترین) |
| زمان‌بند | `src/sync/worker.ts`: دور بازی‌ها هر `SYNC_EVENTS_INTERVAL_SEC`، ضرایب هر `SYNC_ODDS_INTERVAL_SEC` برای `SYNC_ODDS_MAX_EVENTS` بازی. پیش‌فرض **خاموش** (سهمیه‌ی رایگان) |
| API عمومی | `src/routes/public.ts`: `/health`، `/v1/sports`، `/v1/sports/:slug/leagues`، `/v1/events`، `/v1/events/:id` |
| تعلیق ضرایب کهنه | هنگام پاسخ: بازار بازی زنده‌ای که بیش از `STALE_LIVE_SECONDS` همگام نشده، معلق و غیرفعال نمایش داده می‌شود. بازار بازی «پیش‌رو»ای که زمان شروعش گذشته هم تا تأیید وضعیت زنده معلق است |
| اعتبارسنجی ثبت شرط (فاز بعد) | سرور هنگام ثبت شرط باید دوباره وضعیت بازار، فعال بودن نتیجه و ضریب فعلی را چک کند؛ برگه‌ی شرط مرورگر ممکن است انتخاب‌های معلق‌شده را نگه دارد |
| تست | ۱۱ تست یکپارچه روی دیتابیس جداگانه‌ی `onbet_test` |

**آزمایش با داده‌ی واقعی (۱۴۰۵/۰۹/۰۵):** یک دور همگام‌سازی با ۶ درخواست، ۲۷۵ بازی فوتبال و ۱۰۴۹ ضریب برای ۳ بازی را در دیتابیس ذخیره کرد؛ API آن‌ها را با حاشیه‌ی ۳٪ برگرداند.

**مصرف سهمیه:** هر دور = ۱ درخواست به ازای هر ورزش + ۱ درخواست به ازای هر بازی برای ضرایب (+۱ برای لیست بازارها در هر اجرای برنامه). با پلن رایگان (۲۵۰/ماه) فقط همگام‌سازی دستی ممکن است.

**نکات محیط توسعه:** Docker Hub از این شبکه خطای 403 می‌دهد؛ ایمیج رسمی postgres از آینه‌ی `public.ecr.aws/docker/library` گرفته می‌شود. تست‌ها فقط روی دیتابیسی که نامش به `_test` ختم شود اجرا می‌شوند.

## ۶.۶ فاز ۲: حساب کاربری، کیف پول و ثبت شرط

### احراز هویت (فقط موبایل + کد یکبارمصرف)
- `POST /v1/auth/otp {phone}`: کد ۵ رقمی، اعتبار ۲ دقیقه، ذخیره‌ی هش‌شده. محدودیت: ۱ کد در دقیقه و ۵ کد در ساعت برای هر شماره، ۲۰ کد در ساعت برای هر IP.
- `POST /v1/auth/verify {phone, code, acceptTerms, confirmAdult}`: حداکثر ۵ تلاش برای هر کد. کاربر جدید فقط با تأیید قوانین و **سن ۱۸+** ساخته می‌شود.
- نشست: توکن تصادفی ۳۲ بایتی در کوکی `onbet_session` (HttpOnly، SameSite=Lax، Secure در production)، هش آن در جدول `Session`، اعتبار ۳۰ روز، قابل ابطال (`POST /v1/auth/logout`).
- ارسال پیامک: رابط `SmsSender`؛ در توسعه کد در لاگ سرور چاپ می‌شود (و با `OTP_DEV_ECHO=true` در پاسخ برمی‌گردد). سرویس پیامک واقعی بعداً.
- سایت از طریق rewrite در Next.js (`/api/*` ← API) درخواست می‌دهد تا کوکی first-party باشد.

### کیف پول و دفتر کل
- موجودی به **تومان (عدد صحیح)** در `Wallet.balance`؛ هر تغییر یک ردیف `LedgerEntry` با مبلغ علامت‌دار و `balanceAfter`.
- همه‌ی عملیات مالی در تراکنش دیتابیس با قفل ردیف کیف پول (`SELECT … FOR UPDATE`).
- **واریز:** رابط `PaymentGateway`. فعلاً فقط **درگاه آزمایشی (sandbox)** برای توسعه؛ تأیید پرداخت idempotent است (دو بار تأیید = یک بار شارژ). درگاه واقعی پس از انتخاب ارائه‌دهنده و مجوز.
- **برداشت:** درخواست با شماره شبا (اعتبارسنجی IR + ۲۴ رقم و mod-97)؛ مبلغ فوراً بلوکه می‌شود (`withdraw_hold`) و تأیید/رد آن در پنل ادمین انجام می‌شود.

### ثبت شرط — `POST /v1/bets`
ورودی: `type` (single/multi)، `stake`، `selections[{outcomeId, odds}]`، `acceptOddsChanges`، `idempotencyKey`. سرور در یک تراکنش:
1. بررسی بازی (نمایش، وضعیت)، بازار (معلق نبودن، کهنه نبودن، شروع‌نشده بودن) و فعال بودن نتیجه — همان قوانین API عمومی.
2. مقایسه‌ی ضریب ارسالی با ضریب فعلی؛ در صورت تغییر و عدم پذیرش ← `409 odds_changed` با ضرایب جدید.
3. محدودیت‌ها: حداقل ۱۰,۰۰۰، حداکثر مبلغ `BET_MAX_STAKE`، حداکثر برد `BET_MAX_PAYOUT`، یک انتخاب از هر بازی در ترکیبی.
4. کسر از کیف پول با قفل ردیف؛ کمبود موجودی ← `402 insufficient_balance`.
5. ذخیره‌ی شرط و انتخاب‌ها با **ضریب لحظه‌ی ثبت** و برچسب‌های متنی.
6. `idempotencyKey` تکرار درخواست را بی‌اثر می‌کند.

### تسویه
`SettlementService`: برای بازی‌های تمام‌شده‌ی دارای انتخاب باز، نتیجه‌ی رسمی را از فید می‌گیرد (`getSettlements`) و هر انتخاب را win / lose / half_win / half_lose / push / void می‌کند. ضریب مؤثر: برد = ضریب، باخت = ۰، برگشت/لغو = ۱، نیم‌برد = (ضریب+۱)/۲، نیم‌باخت = ۰.۵. وقتی همه‌ی انتخاب‌های یک شرط مشخص شد، مبلغ برد به کیف پول واریز می‌شود (`bet_win` / `bet_refund`). اجرای دستی: `npm run settle:once`.

## ۶.۷ فاز ۳: پنل ادمین

**معماری:** اپ جداگانه‌ی `apps/admin` (Next.js، پورت 3001) که از طریق rewrite به `/admin/v1/*` همان API وصل می‌شود. کوکی نشست ادمین (`onbet_admin`) جدا از کوکی مشتری است و ۱۲ ساعت اعتبار دارد.

**ورود ادمین:** ایمیل + رمز عبور (هش scrypt) + **کد دومرحله‌ای TOTP** (Google Authenticator و مشابه). پس از ۵ تلاش ناموفق، حساب ۱۵ دقیقه قفل می‌شود. در production، 2FA اجباری است. اولین ادمین با دستور `npm run admin:create -w @onbet/api` ساخته می‌شود (رمز و کلید 2FA فقط یک بار نمایش داده می‌شوند).

**نقش‌ها و دسترسی‌ها:**
| نقش | دسترسی |
|---|---|
| `superadmin` | همه‌چیز، از جمله ابطال شرط و اصلاح دستی موجودی |
| `operator` | بازی‌ها، لیگ‌ها، ورزش‌ها، حاشیه‌ی سود، همگام‌سازی، تسویه، مشاهده‌ی شرط‌ها |
| `finance` | کاربران (مشاهده/مسدودسازی)، تأیید/رد برداشت، تراکنش‌ها، اصلاح موجودی، مشاهده‌ی شرط‌ها |
| `content` | بنرها و کتابخانه‌ی تصاویر |

**لاگ ممیزی:** هر عملیات تغییردهنده‌ی ادمین در `AdminAuditLog` با شناسه‌ی ادمین، عمل، موجودیت، جزئیات و IP ثبت می‌شود.

**ماژول‌های API (`/admin/v1`):** داشبورد (KPI امروز + نمودار ۷ روزه) · بازی‌ها (مخفی‌سازی، تعلیق همه‌ی بازارها) · لیگ‌ها/ورزش‌ها (فعال/غیرفعال، حاشیه‌ی اختصاصی) · کاربران (جستجو، جزئیات، مسدودسازی، اصلاح موجودی با دلیل) · شرط‌ها (فیلتر، ابطال با برگشت مبلغ) · مالی (برداشت‌ها: تأیید با کد پیگیری / رد با آزادسازی مبلغ؛ واریزها) · محتوا (بنرها + آپلود تصویر با بررسی نوع و حجم) · فعالیت (لاگ ممیزی، اجرای دستی همگام‌سازی و تسویه).

**آپلود تصویر:** فقط JPG/PNG/WebP تا ۵ مگابایت، بررسی امضای فایل (نه فقط پسوند)، نام‌گذاری تصادفی، ذخیره در `apps/api/uploads` (بعداً S3) و سرو از `/media/*`. بنرهای فعال از `GET /v1/banners` در صفحه‌ی اصلی سایت نمایش داده می‌شوند.

## ۶.۸ فاز ۴: پشتیبانی (چت سایت + بات تلگرام)

**جریان:** کاربر در سایت (ویجت چت یا صفحه‌ی `/support`) یا مستقیم در تلگرام به بات پیام می‌دهد ← **پاسخ‌گوی خودکار فارسی** جواب می‌دهد (سلام، تشکر، سؤالات متداول واریز/برداشت/شرط/ورود/ضرایب/محدودیت‌ها). اگر سؤال نیاز به انسان داشته باشد (شکایت، مشکل پرداخت، حساب مسدود، درخواست کارشناس، سؤال ناشناخته) ← پیام «به‌زودی کارشناسان ما با شما ارتباط برقرار خواهند کرد، لطفاً صبور باشید» و گفتگو برای کارشناسان علامت می‌خورد.

**کارشناسان:** گفتگوهای نیازمند انسان در **گروه تلگرامی کارشناسان** (`TELEGRAM_SUPPORT_CHAT_ID`) با شماره‌ی گفتگو ارسال می‌شوند. کارشناس با **Reply** روی همان پیام جواب می‌دهد و پاسخ به کاربر (در سایت یا تلگرام) می‌رسد. `/close <شماره>` گفتگو را می‌بندد و `/id` شناسه‌ی گروه را نشان می‌دهد. پاسخ از **صندوق پشتیبانی پنل ادمین** هم ممکن است. مشتری همه‌ی پاسخ‌ها را با نام ثابت **«پشتیبانی Onbet»** می‌بیند (`SUPPORT_DISPLAY_NAME`)؛ نام واقعی کارشناس در `SupportMessage.agentName` برای پیگیری داخلی ذخیره و فقط در پنل ادمین نمایش داده می‌شود.

**پیکربندی (`.env`):** `TELEGRAM_BOT_TOKEN` (از BotFather)، `TELEGRAM_SUPPORT_CHAT_ID` (شناسه‌ی گروه کارشناسان)، `TELEGRAM_API_BASE` (پیش‌فرض `https://api.telegram.org`؛ چون این آدرس از ایران مسدود است، روی سرور داخل ایران باید یک relay/پروکسی معکوس تنظیم شود). اتصال با long polling است (نیاز به دامنه‌ی عمومی ندارد).

**امنیت:** توکن هرگز در لاگ یا پیام خطا چاپ نمی‌شود؛ پیام‌ها به صورت متن ساده (بدون HTML/Markdown) ارسال می‌شوند؛ محدودیت ۱۰ پیام در دقیقه و ۱۰۰۰ کاراکتر برای هر پیام؛ مهمان‌ها با کوکی تصادفی شناسایی می‌شوند.

**API:** `POST /v1/support/messages` · `GET /v1/support/messages?after=` · ادمین: `GET /admin/v1/support` · `GET /admin/v1/support/:id` · `POST /admin/v1/support/:id/reply` · `POST /admin/v1/support/:id/close`.

## ۶.۸.۱ فاز ۵: جستجو، نتایج، پروموشن‌ها
- `GET /v1/search?q=` — بازی‌های زنده/پیش‌رو (نام تیم یا لیگ، بدون حساسیت به حروف بزرگ و کوچک) و لیگ‌ها؛ حداقل ۲ حرف؛ فقط موارد قابل نمایش.
- `GET /v1/results?sport=&day=0|1|2` — بازی‌های تمام‌شده/لغوشده‌ی یک روز تهران با نتیجه.
- `SyncService.syncResults(sport)` — ۱ درخواست برای وضعیت بازی‌های ۴۸ ساعت گذشته (تمام/لغو) + نتیجه‌ی حداکثر `SYNC_RESULTS_MAX_SCORES` بازی (اولویت با بازی‌های دارای شرط باز). از پنل ادمین (فعالیت) یا `sync:once` اجرا می‌شود.
- مدل `Promotion` (عنوان، برچسب، توضیح، شرایط، تصویر، لینک، ترتیب، فعال، بازه‌ی زمانی) · عمومی: `GET /v1/promotions` · ادمین (مجوز content): `GET/POST/PATCH/DELETE /admin/v1/promotions`.

### ۶.۸.۲ آزمایش با داده‌ی واقعی OddsPapi (۲۰۲۶-۱۱-۲۶)
- همگام‌سازی نتایج روی فوتبال اجرا شد: وضعیت ۴۲ بازی ۴۸ ساعت گذشته به‌روز شد (تمام‌شده/زنده/لغو) با ۵ درخواست.
- **شکل واقعی پاسخ `/v4/scores`** با نمونه‌های قبلی فرق دارد: `scores.periods.{fulltime, p1, p2, …}`. `mapScores` هر دو شکل را می‌پذیرد؛ `fulltime` (یا `result`/`current`/`"0"`) نتیجه‌ی کل است و در نبودش جمع دوره‌های `p1..pn` حساب می‌شود. مقادیر غیرعددی نادیده گرفته می‌شوند.
- **`/v4/settlements`** برای بازی تمام‌شده خطای ۵۰۰ (`INTERNAL_ERROR`) داد. بنابراین تسویه:
  - خطای هر بازی را جدا می‌کند (`settleDue` شمارنده‌ی `errors` برمی‌گرداند و بقیه‌ی بازی‌ها تسویه می‌شوند)؛ فقط اگر همه‌ی بازی‌ها خطا بدهند خطا پرتاب می‌شود (ادمین ۵۰۲ `feed_unavailable`).
  - برای بازار ۱X2 (بازار `101`، نتایج `101` میزبان / `102` مساوی / `103` میهمان) در بازی تمام‌شده از **نتیجه‌ی نهایی** استفاده می‌کند (`oneXTwoFromScore`)؛ اگر نتیجه ذخیره نشده باشد یک‌بار از فید گرفته و ذخیره می‌شود. بازارهای دیگر منتظر تسویه‌ی رسمی می‌مانند.
- اتصال دیتابیس: `DATABASE_URL` روی `127.0.0.1:5433` (نه `localhost`)، چون رله‌ی WSL داکر روی `::1` پاسخ نمی‌داد و Prisma اول IPv6 را امتحان می‌کند.

## ۶.۸.۳ فاز ۶: احراز هویت (KYC) و بازی مسئولانه

**مدل داده**
- `KycProfile` (کلید: `userId`): نام، نام خانوادگی، `nationalId` یکتا (هر کد ملی فقط یک حساب)، `birthDate` (Date)، `status` = `none | pending | verified | rejected`، نام فایل‌های خصوصی `idCardFile`/`selfieFile`، زمان ارسال/بررسی، `reviewedById`، `rejectReason`.
- `RgLimit` (یکتا: `userId+kind+period`): `kind` = `deposit | stake`، `period` = `day | week | month`، `amount` مؤثر، `pendingAmount` + `pendingAt` برای افزایش/حذف معوق.
- `User.excludedUntil` (خودمحرومیت)، `User.realityCheckMinutes` (یادآور زمان).

**قواعد**
- اعتبارسنجی هویت (`kyc/identity.ts`): رقم کنترل کد ملی (mod 11)، تاریخ شمسی ← میلادی (الگوریتم jdf با بررسی رفت‌وبرگشت؛ مثلاً ۳۰ اسفند سال غیرکبیسه رد می‌شود)، ارقام فارسی پذیرفته می‌شود، حداقل سن ۱۸.
- سطح‌ها: ۰ فقط موبایل · ۱ اطلاعات هویتی · ۲ مدارک ارسال‌شده. اطلاعات تا ارسال مدارک و پس از رد قابل ویرایش است؛ در `pending`/`verified` قفل (`409 kyc_locked`).
- مدارک در `KYC_DIR` (پیش‌فرض `apps/api/private/kyc/`، در git نادیده) با نام تصادفی ذخیره می‌شوند؛ **هرگز** از `/media` سرو نمی‌شوند. امضای فایل (JPG/PNG/WebP) بررسی و حداکثر ۵MB. جایگزینی مدرک فایل قبلی را حذف می‌کند.
- **برداشت** فقط با KYC تأییدشده (`403 kyc_required`؛ با `requireKyc: false` در WalletOptions قابل غیرفعال‌سازی برای تست).
- **سقف‌ها**: روزانه از ۰۰:۰۰ تهران، هفتگی/ماهانه ۷/۳۰ روز اخیر. سقف واریز = واریزهای موفق + واریزهای در انتظارِ ۳۰ دقیقه‌ی اخیر؛ سقف شرط = مجموع مبلغ شرط‌های ثبت‌شده (شرط تکی چندتایی = n × مبلغ). کاهش یا ایجاد سقف فوری؛ افزایش یا حذف پس از ۲۴ ساعت (هنگام خواندن اعمال می‌شود). کنترل داخل تراکنشِ قفل کیف پول انجام می‌شود تا درخواست‌های هم‌زمان از سقف عبور نکنند. خطا: `403 limit_exceeded {kind, period, limit, remaining}`.
- **خودمحرومیت** ۱، ۷، ۳۰ یا ۱۸۰ روز؛ فقط تمدید می‌شود، کوتاه نمی‌شود. واریز و شرط `403 self_excluded {until}`؛ ورود و برداشت آزاد.
- یادآور زمان: `null | 30 | 60 | 120` دقیقه؛ نمایش در مرورگر (sessionStorage).

**API مشتری** (نیازمند نشست)
- `GET /v1/account` — `{ kyc, limits[], excludedUntil, realityCheckMinutes }`
- `POST /v1/kyc/profile` · `POST /v1/kyc/documents/:kind` (multipart، `idCard|selfie`) · `POST /v1/kyc/submit`
- `PUT /v1/limits {kind, period, amount|null}` ← `applied: now|delayed` · `DELETE /v1/limits/pending`
- `POST /v1/self-exclusion {days}` · `PUT /v1/reality-check {minutes|null}`
- `GET /v1/me` حالا `kycStatus`، `excludedUntil` و `realityCheckMinutes` هم برمی‌گرداند.

**API ادمین** (مجوز جدید `kyc` برای superadmin، operator، finance)
- `GET /admin/v1/kyc?status=` — صف (در انتظار: قدیمی‌ترین اول) + شمارش‌ها + دلایل آماده‌ی رد
- `GET /admin/v1/kyc/:userId` — جزئیات کامل (کد ملی کامل)؛ هر مشاهده با `kyc.view` در لاگ ممیزی
- `GET /admin/v1/kyc/:userId/files/:kind` — تصویر با `Cache-Control: no-store`
- `POST /admin/v1/kyc/:userId/review {decision, reason?}` — فقط از `pending`؛ رد بدون دلیل ممنوع؛ `kyc.approve`/`kyc.reject` در لاگ
- `GET /admin/v1/users/:userId/responsible` (مجوز `users.read`) — نمایش فقط‌خواندنی سقف‌ها و محرومیت؛ ادمین سقف یا محرومیت بازیکن را کم یا لغو نمی‌کند.

تست: `test/phase6.test.ts` (۴ تست) + به‌روزرسانی تست‌های برداشت؛ جمعاً ۵۳ تست API.

## ۶.۸.۴ فاز ۷: کش‌اوت (تسویه‌ی زودهنگام)

**مدل داده**: وضعیت جدید شرط `cashed_out` (مبلغ پرداختی در `payout`) و نوع دفتر کل `bet_cashout`. تنظیمات در `Setting` با کلید `cashout`: `{ enabled, marginPercent }` (پیش‌فرض روشن، ۵٪).

**قیمت‌گذاری** (`cashout/service.ts` → `priceCashout`)
- مبلغ = مبلغ شرط × Π(ضریب انتخاب‌های تسویه‌شده: برد = ضریب، نیم‌برد = (ضریب+۱)/۲، نیم‌باخت = ۰٫۵، برگشت = ۱) × Π(ضریب ثبت‌شده ÷ ضریب فعلی انتخاب‌های باز) × (۱ − حاشیه)، رو به پایین تا ۱۰۰ تومان.
- پیشنهاد نمی‌شود اگر: کش‌اوت خاموش (`disabled`)، شرط باز نیست (`not_open`)، یکی از انتخاب‌ها باخته (`lost`)، یکی از انتخاب‌های باز قابل شرط‌بندی نیست — همان قانون `isMarketSuspended` ثبت شرط (`suspended`)، همه‌ی انتخاب‌ها تسویه شده‌اند و منتظر تسویه است (`settling`)، یا مبلغ کمتر از ۱,۰۰۰ تومان (`too_small`).

**اجرا** (`cashOut`): در یک تراکنش با قفل کیف پول؛ قیمت دوباره محاسبه می‌شود؛ اگر کمتر از مبلغی باشد که کاربر دیده `409 cashout_changed {amount}`، اگر بیشتر باشد مبلغ بیشتر پرداخت می‌شود؛ ادعای شرط با `status=open → cashed_out` (درخواست‌های هم‌زمان و تسویه‌ی خودکار فقط یکی موفق می‌شوند)؛ ثبت `bet_cashout` در دفتر کل. تسویه‌ی بعدی بازی، شرط کش‌اوت‌شده را دوباره پرداخت نمی‌کند (نتیجه‌ی انتخاب‌ها فقط برای نمایش ثبت می‌شود). خودمحرومیت مانع کش‌اوت نیست (پول به کاربر برمی‌گردد).

**API**
- `GET /v1/bets?status=open` — هر شرط `cashout: {available, amount} | {available:false, reason}` دارد (یک کوئری برای همه‌ی ضرایب).
- `GET /v1/bets/:id/cashout` · `POST /v1/bets/:id/cashout {amount}` ← `{amount, balance}`
- ادمین (مجوز `catalog`): `GET /admin/v1/settings/cashout` (+ آمار ۲۴ ساعت) · `PATCH /admin/v1/settings/cashout {enabled?, marginPercent? (0–30)}` با لاگ `cashout.settings`؛ فیلتر `status=cashed_out` در `/admin/v1/bets`.

**یافته‌ی همگام‌سازی در این فاز**: پلن رایگان OddsPapi برای بازی‌های **زنده** ضریب نمی‌دهد (`403 RESTRICTED_ACCESS: No bookmakers with live access found`) و قبلاً همین خطا کل چرخه را متوقف می‌کرد. حالا `syncOdds` آن بازی را رد می‌کند، در `Setting` با کلید `feed.liveRestricted` ثبت می‌کند و `pickOddsTargets` دیگر درخواست را برای بازی‌های زنده هدر نمی‌دهد (با `setLiveRestricted(false)` پس از ارتقای پلن). خطاهای دیگر فید همچنان کل اجرا را ناموفق ثبت می‌کنند. همچنین 1xbet بازار بازی‌های نزدیک به شروع را معلق می‌کند؛ این بازارها قابل شرط و کش‌اوت نیستند.

تست: `test/phase7.test.ts` (۴ تست: قیمت‌گذاری، پرداخت یک‌باره و رد مبلغ کمتر، ترکیبی/معلق/باخته/هم‌زمانی، تنظیمات ادمین) + تست جدید همگام‌سازی؛ جمعاً ۵۸ تست API.

## ۶.۸.۵ فاز ۸الف: PWA، اعلان‌ها و زیرساخت اپ

**مدل داده**
- `Notification`: `userId`, `category` (`bets | payments | account`), `type`, `title`, `body`, `url`, `readAt` — مرکز اعلان (🔔).
- `Device`: `platform` (`web | android | ios`), `endpoint` یکتا (اشتراک Web Push، یا `expo:<token>` برای اپ فاز ۸ب)، `p256dh`/`auth`، `userAgent`، `appVersion`، `lastSeenAt`.
- `User.notificationPrefs` (JSON): دسته‌هایی که کاربر خاموش کرده (پیش‌فرض همه روشن).

**سرویس** (`notify/service.ts`)
- `notify(userId, msg)`: همیشه در 🔔 ذخیره می‌کند؛ اگر دسته روشن باشد به همه‌ی دستگاه‌های کاربر Push می‌فرستد؛ اشتراک‌های منقضی (404/410) حذف می‌شوند. **هرگز خطا پرتاب نمی‌کند** تا پرداخت یا بررسی ادمین به‌خاطر اعلان شکست نخورد.
- فرستنده‌ی قابل تعویض (`PushSender`): `WebPushSender` با کلیدهای VAPID (کتابخانه‌ی `web-push`)؛ بدون کلید، Push خاموش و فقط 🔔 فعال است. تست‌ها فرستنده‌ی حافظه‌ای دارند.
- متن‌های فارسی همه‌ی رویدادها در یک جا (`messages`).
- رویدادها (پس از commit تراکنش): تسویه‌ی شرط (برد/باخت/برگشت)، ابطال شرط توسط ادمین، تأیید/رد برداشت (با دلیل)، تأیید/رد احراز هویت.
- امنیت: فقط endpoint های `https` عمومی پذیرفته می‌شوند (نه localhost، IP، `.local`/`.internal`) تا سرور به آدرس داخلی درخواست نفرستد؛ endpoint به مرورگر تعلق دارد و با ورود کاربر دیگر به او منتقل می‌شود.

**API مشتری**: `GET /v1/notifications` (۲۰ آخر + تعداد خوانده‌نشده) · `POST /v1/notifications/read {ids|all}` · `GET /v1/push/config` · `POST /v1/push/subscribe` · `POST /v1/push/unsubscribe` · `GET/PUT /v1/notification-prefs` · عمومی: `GET /v1/app/version` (`APP_MIN_VERSION`, `APP_LATEST_VERSION`, `APP_APK_URL`) برای به‌روزرسانی اجباری اپ.

**سایت (PWA)**: `app/manifest.ts` (standalone، RTL، آیکون ۱۹۲/۵۱۲/maskable، میانبرها)، `public/sw.js`: کش فایل‌های ثابت هش‌دار و صفحه‌ی `/offline` (همراه CSS/JS خودش)، **صفحه‌ها و `/api` هرگز از کش نیستند** (ضریب و موجودی زنده)، رویدادهای `push` و `notificationclick` (فقط آدرس‌های خود سایت). آیکون‌ها با `sharp` از لوگو ساخته شده‌اند (`public/icons`).

**پیکربندی**: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` در `.env` (برای توسعه به‌صورت محلی ساخته شد). در ایران سرویس Push مرورگرها (FCM و ...) ممکن است در دسترس نباشد؛ روی سرور خارج از کشور (فاز ۱۱) کار می‌کند.

تست: `test/phase8.test.ts` (۴ تست) — جمعاً ۶۲ تست API.

## ۶.۸.۶ فاز ۸ب: پشتیبانی API از اپ موبایل

**اپ** (`apps/mobile`): Expo (React Native) + TypeScript + Expo Router؛ ذخیره‌ی توکن با `expo-secure-store`، اثر انگشت با `expo-local-authentication`، اعلان با `expo-notifications`، عکس مدارک با `expo-image-picker`. آدرس API از `EXPO_PUBLIC_API_URL`.

**ورود با توکن (Bearer)**
- `POST /v1/auth/verify` با `client: "app"` توکن نشست را در بدنه برمی‌گرداند (`token`, `expiresAt`) و کوکی نمی‌گذارد. همان جدول `Session` و همان اعتبار.
- همه‌ی مسیرهای مشتری علاوه بر کوکی، هدر `Authorization: Bearer <token>` را هم می‌پذیرند (اگر هر دو باشند، کوکی).
- `POST /v1/auth/logout` با Bearer همان نشست را باطل می‌کند.

**اعلان روی گوشی (Expo Push)**
- `POST /v1/push/subscribe-app { token, platform: android|ios, appVersion }` ← `Device` با `endpoint = expo:<token>` (فقط قالب `ExponentPushToken[...]`). حذف با همان `POST /v1/push/unsubscribe`.
- `ExpoPushSender` در کنار `WebPushSender`: دستگاه‌های `expo:` به `https://exp.host/--/api/v2/push/send` فرستاده می‌شوند (`EXPO_ACCESS_TOKEN` اختیاری). پاسخ `DeviceNotRegistered` ← حذف دستگاه. خطای ارسال هرگز عملیات اصلی را شکست نمی‌دهد.

**نسخه**: `GET /v1/app/version` بدون تغییر (`APP_MIN_VERSION`, `APP_LATEST_VERSION`, `APP_APK_URL`).

**اجرا (توسعه)**: Node.js ۲۲.۱۳ یا جدیدتر لازم است. `npm run mobile:dev` (یا `cd apps/mobile && npx expo start`)؛ گوشی با Expo Go و همان Wi-Fi کد QR را اسکن می‌کند. آدرس API پیش‌فرض همان کامپیوتر روی پورت 4000 است؛ برای آدرس دیگر `EXPO_PUBLIC_API_URL`. پیش‌نمایش در مرورگر: `npx expo start --web`.
اپ خارج از workspaces ریشه است (lockfile جدا) تا نسخه‌ی React آن با Next.js سایت تداخل نکند.

**محدودیت آزمایش**: Expo Go روی اندروید (از SDK 53) اعلان Push ندارد؛ بقیه‌ی اپ با Expo Go روی گوشی (همان Wi-Fi) قابل آزمایش است. Push به build توسعه یا APK (EAS Build) نیاز دارد. سرویس Push اکسپو از ایران ممکن است در دسترس نباشد؛ روی سرور خارج (فاز ۱۱) کار می‌کند.

## ۶.۹ نقشه‌ی راه باقی‌مانده (طبق آرشیو طراحی)
| فاز | محتوا | وابستگی به شما |
|---|---|---|
| ~~۵~~ ✓ | صفحه‌ی نتایج، پروموشن‌ها، جستجوی تیم/لیگ | انجام شد |
| ~~۶~~ ✓ | تأیید هویت (KYC) و محدودیت‌های بازی مسئولانه (سقف واریز/شرط، خودمحرومیت، یادآور زمان) | انجام شد |
| ~~۷~~ ✓ | کش‌اوت (تسویه‌ی زودهنگام) | انجام شد |
| ~~۸~~ ✓ | PWA، اعلان‌ها و اپ React Native (Expo) | انجام شد؛ اعلان گوشی نیاز به build (APK) دارد |
| ۹ | زمان‌بند خودکار همگام‌سازی و تسویه | پلن پولی OddsPapi |
| ۱۰ | سرویس پیامک واقعی و درگاه پرداخت واقعی | انتخاب ارائه‌دهنده و مجوز |
| ۱۱ | استقرار (Docker، دامنه، HTTPS، پشتیبان‌گیری) | سرور و دامنه |

## ۷. پشتیبانی از اپلیکیشن موبایل
| بخش | توضیح |
|---|---|
| اپ | `apps/mobile` با React Native (Expo)؛ همان API و پکیج `types` |
| اعلان‌ها | ماژول Notifications: FCM (اندروید) و APNs (iOS)؛ رویدادها: گل، شروع بازی محبوب، برد/باخت شرط، تغییر ضریب، تأیید برداشت |
| جداول جدید | `devices(id, user_id, platform, push_token, app_version, last_seen)` · `notification_prefs(user_id, type, enabled)` · `favorites(user_id, entity, entity_id)` |
| کش‌اوت | `POST /bets/:id/cashout/quote` (پیشنهاد لحظه‌ای، اعتبار ۵ ثانیه) و `POST /bets/:id/cashout` در یک تراکنش با Ledger |
| ورود بیومتریک | کلید در Keychain/Keystore گوشی؛ سرور Refresh Token وابسته به دستگاه صادر می‌کند؛ `POST /auth/device` |
| نسخه | `GET /app/version` (حداقل نسخه‌ی مجاز، لینک APK) برای به‌روزرسانی اجباری |
| ویجت | `GET /widgets/live?favorites=1` پاسخ سبک برای ویجت صفحه‌ی اصلی |

## ۸. امنیت و انطباق
- رمزها با Argon2، ورود دومرحله‌ای برای ادمین.
- همه عملیات مالی داخل تراکنش دیتابیس و با Idempotency-Key.
- Rate limit روی ورود و ثبت شرط؛ لاگ ممیزی برای ادمین‌ها.
- بررسی سن ۱۸+ و KYC پیش از برداشت.
- **مهم:** راه‌اندازی عملیاتی شرط‌بندی با پول واقعی نیازمند مجوز قانونی در حوزه قضایی محل فعالیت است و درگاه پرداخت باید متناسب با آن انتخاب شود.
