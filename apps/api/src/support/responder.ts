/**
 * Rule-based Persian auto-responder for support.
 * Answers greetings and FAQs itself; anything that needs a person (complaints, payment problems,
 * blocked accounts, explicit requests, unknown questions) is escalated to a human agent.
 */

export const HANDOFF_TEXT = "به‌زودی کارشناسان ما با شما ارتباط برقرار خواهند کرد، لطفاً صبور باشید. 🙏";

export interface BotReply {
  text: string;
  escalate: boolean;
  intent: string;
}

/** Arabic → Persian letters, digits → Latin, drop diacritics/tatweel, ZWNJ → space, lower-case. */
export function normalizeFa(input: string): string {
  return input
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[ۀة]/g, "ه")
    .replace(/[إأآ]/g, "ا")
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[‌‏‎]/g, " ")
    .replace(/[!؟?.,،:;"'()«»\-_*]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

const has = (t: string, words: string[]) => words.some((w) => t.includes(w));

const GREETING = ["سلام", "درود", "وقت بخیر", "وقتتون بخیر", "صبح بخیر", "عصر بخیر", "شب بخیر", "hello", "hi ", "hey", "salam"];
const THANKS = ["ممنون", "مرسی", "متشکر", "سپاس", "دمت گرم", "thanks", "thank you", "tnx"];
const BYE = ["خداحافظ", "خدانگهدار", "فعلا", "بای", "bye"];

const HUMAN_REQUEST = ["کارشناس", "اپراتور", "پشتیبان انسانی", "آدم واقعی", "انسان واقعی", "با یه نفر", "تماس بگیر", "شماره تماس", "تلفن"];
const COMPLAINT = ["شکایت", "کلاهبردار", "دزد", "هک شد", "هک شده", "اشتباه کسر", "کم شده", "برنگشت", "نیومده", "نیامده", "نرسیده", "واریز نشد", "واریز نشده", "پرداخت نشد", "تسویه نشد", "تسویه نشده", "اشتباه تسویه", "مسدود", "بلاک", "مشکل", "خطا", "ارور", "error", "کار نمیکنه", "کار نمی کنه", "باز نمیشه", "پس بدید", "پولم"];
const MONEY = ["واریز", "برداشت", "پول", "موجودی", "حساب", "شرط", "تسویه", "کیف"];

interface Faq {
  intent: string;
  match: (t: string) => boolean;
  text: string;
  escalate?: boolean;
}

const FAQS: Faq[] = [
  {
    intent: "responsible_gambling",
    match: (t) => has(t, ["اعتیاد", "معتاد", "کنترل ندارم", "خودمحروم", "خود محروم", "محدودیت واریز", "بستن حساب", "حذف حساب", "حسابمو ببند"]),
    text: "سلامت شما برای ما مهم است 💚 می‌توانید سقف واریز یا محرومیت موقت از حساب درخواست کنید. یکی از کارشناسان برای انجام این کار با شما در تماس خواهد بود.",
    escalate: true,
  },
  {
    intent: "login",
    match: (t) => has(t, ["کد ورود", "کد تایید", "کد تأیید", "پیامک", "اس ام اس", "sms", "لاگین", "وارد شم", "وارد بشم", "ورود", "ثبت نام", "ثبتنام", "رمز"]),
    text: "ورود و ثبت‌نام فقط با شماره موبایل و کد پیامکی ۵ رقمی است (رمز عبور ندارد). اگر کد نرسید ۶۰ ثانیه صبر کنید و «ارسال مجدد» را بزنید؛ هر شماره حداکثر ۵ کد در ساعت می‌گیرد. برای ساخت حساب باید بالای ۱۸ سال باشید.",
  },
  {
    intent: "withdraw",
    match: (t) => has(t, ["برداشت", "شبا", "تسویه حساب", "پولمو بگیرم", "نقد کنم", "انتقال به کارت"]),
    text: "برای برداشت: «کیف پول» ← بخش «برداشت» ← مبلغ و شماره شبای به نام خودتان را وارد کنید. حداقل برداشت ۱۰۰٬۰۰۰ تومان است. مبلغ تا بررسی کارشناس مالی بلوکه می‌شود و معمولاً ظرف ۲۴ ساعت کاری واریز می‌شود؛ وضعیت را در تراکنش‌های کیف پول می‌بینید.",
  },
  {
    intent: "deposit",
    match: (t) => has(t, ["واریز", "شارژ", "افزایش موجودی", "پرداخت", "درگاه", "کارت به کارت"]),
    text: "برای واریز: وارد حساب شوید ← «کیف پول» ← مبلغ را انتخاب کنید و «پرداخت» را بزنید. حداقل واریز ۵۰٬۰۰۰ تومان است و موجودی بلافاصله بعد از پرداخت موفق شارژ می‌شود.",
  },
  {
    intent: "settlement",
    match: (t) => has(t, ["کی تسویه", "تسویه میشه", "تسویه می شه", "نتیجه بازی", "نتیجه شرط", "برد من", "بردم کی"]),
    text: "شرط‌ها بعد از اعلام نتیجه‌ی رسمی بازی تسویه می‌شوند (معمولاً کمتر از ۲ ساعت بعد از پایان بازی) و مبلغ برد خودکار به کیف پول شما واریز می‌شود. وضعیت هر شرط را در «شرط‌های من» ببینید.",
  },
  {
    intent: "odds",
    match: (t) => has(t, ["ضریب", "معلق", "قفل", "تغییر کرد", "عوض شد"]),
    text: "ضرایب لحظه‌ای هستند و ممکن است تغییر کنند. اگر هنگام ثبت شرط ضریب عوض شود، ضریب جدید به شما نشان داده می‌شود تا تأیید کنید. بازارهای 🔒 موقتاً معلق‌اند (مثلاً نزدیک شروع بازی یا هنگام اتفاقات مهم بازی زنده).",
  },
  {
    intent: "how_to_bet",
    match: (t) => has(t, ["چطور شرط", "چجوری شرط", "چطوری شرط", "شرط ببندم", "پیش بینی کنم", "ترکیبی", "شرط تک", "حداقل مبلغ", "حداقل شرط", "حداکثر"]),
    text: "روی ضریب دلخواه بزنید تا به «برگه شرط» اضافه شود، مبلغ را وارد و «ثبت شرط» را بزنید. «تک»: هر انتخاب یک شرط جدا. «ترکیبی»: ضرایب در هم ضرب می‌شوند و همه‌ی انتخاب‌ها باید درست باشند. حداقل مبلغ هر شرط ۱۰٬۰۰۰ تومان است.",
  },
  {
    intent: "promotions",
    match: (t) => has(t, ["بونوس", "جایزه", "پروموشن", "تخفیف", "هدیه", "کد هدیه"]),
    text: "پروموشن‌ها و بونوس‌ها به‌زودی فعال می‌شوند و در صفحه‌ی اصلی سایت اعلام خواهند شد. 🎁",
  },
  {
    intent: "app",
    match: (t) => has(t, ["اپلیکیشن", "اپ ", "برنامه موبایل", "دانلود", "اندروید", "ایفون", "آیفون", "ios"]),
    text: "سایت روی موبایل کامل کار می‌کند و اپلیکیشن به‌زودی منتشر می‌شود. 📱",
  },
  {
    intent: "hours",
    match: (t) => has(t, ["ساعت کاری", "ساعت پاسخ", "چه ساعتی", "۲۴ ساعته", "24 ساعته"]),
    text: "پاسخ‌گوی خودکار ۲۴ ساعته فعال است و کارشناسان در سریع‌ترین زمان ممکن پاسخ می‌دهند.",
  },
];

export function respond(raw: string): BotReply {
  const t = ` ${normalizeFa(raw)} `;
  const greeted = has(t, GREETING);
  const hello = greeted ? "سلام! 👋 " : "";

  if (has(t, HUMAN_REQUEST)) return { intent: "human_request", escalate: true, text: `${hello}${HANDOFF_TEXT}` };
  // Complaints about money or the account always go to a person.
  if (has(t, COMPLAINT) && (has(t, MONEY) || has(t, ["مسدود", "بلاک", "هک", "کلاهبردار", "دزد", "شکایت"]))) {
    return { intent: "complaint", escalate: true, text: `${hello}متأسفیم که به مشکل خوردید. ${HANDOFF_TEXT}` };
  }
  for (const f of FAQS) {
    if (f.match(t)) return { intent: f.intent, escalate: !!f.escalate, text: `${hello}${f.text}` };
  }
  if (has(t, THANKS)) return { intent: "thanks", escalate: false, text: "خواهش می‌کنم 🌹 اگر سؤال دیگری دارید، در خدمتم." };
  if (has(t, BYE)) return { intent: "bye", escalate: false, text: "خدانگهدار! روز خوبی داشته باشید. 👋" };
  if (greeted) return { intent: "greeting", escalate: false, text: "سلام! 👋 به پشتیبانی Onbet خوش آمدید. سؤالتان درباره‌ی واریز، برداشت، ثبت شرط یا حساب کاربری است؟ بپرسید تا راهنمایی کنم." };
  return { intent: "unknown", escalate: true, text: HANDOFF_TEXT };
}
