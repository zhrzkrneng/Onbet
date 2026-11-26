/** Persian labels and formatting. Team/league names stay as the feed sends them (English). */

const SPORTS: Record<string, { fa: string; icon: string }> = {
  soccer: { fa: "فوتبال", icon: "⚽" },
  basketball: { fa: "بسکتبال", icon: "🏀" },
  tennis: { fa: "تنیس", icon: "🎾" },
  baseball: { fa: "بیسبال", icon: "⚾" },
  "american-football": { fa: "فوتبال آمریکایی", icon: "🏈" },
  "ice-hockey": { fa: "هاکی روی یخ", icon: "🏒" },
  volleyball: { fa: "والیبال", icon: "🏐" },
  handball: { fa: "هندبال", icon: "🤾" },
  "table-tennis": { fa: "تنیس روی میز", icon: "🏓" },
  esports: { fa: "ورزش‌های الکترونیک", icon: "🎮" },
  mma: { fa: "رزمی", icon: "🥊" },
  boxing: { fa: "بوکس", icon: "🥊" },
  cricket: { fa: "کریکت", icon: "🏏" },
  rugby: { fa: "راگبی", icon: "🏉" },
  futsal: { fa: "فوتسال", icon: "⚽" },
};

export function sportLabel(slug: string, fallback: string): { name: string; icon: string } {
  const s = SPORTS[slug];
  return { name: s?.fa ?? fallback, icon: s?.icon ?? "🏅" };
}

const MARKETS: Record<string, string> = {
  "Full Time Result": "نتیجه نهایی",
  "Both Teams To Score": "گل زدن هر دو تیم",
  "Over Under Full Time": "مجموع گل",
  "Double Chance": "شانس دوگانه",
  "Draw No Bet": "بدون مساوی",
  "Asian Handicap": "هندیکپ آسیایی",
  "Correct Score": "نتیجه دقیق",
  "Half Time Result": "نتیجه نیمه اول",
};

export function marketLabel(name: string, line: number | null): string {
  const base = Object.entries(MARKETS).find(([en]) => name === en || name.startsWith(`${en} `))?.[1] ?? name;
  return line ? `${base} ${faNum(line)}` : base;
}

const OUTCOMES: Record<string, string> = {
  "1": "۱",
  X: "X",
  "2": "۲",
  Over: "بیشتر",
  Under: "کمتر",
  Yes: "بله",
  No: "خیر",
  "1X": "۱X",
  X2: "X۲",
  "12": "۱۲",
};

export function outcomeLabel(name: string): string {
  return OUTCOMES[name] ?? name;
}

/** Human label of an outcome inside the betslip (e.g. "Real Madrid" instead of "1"). */
export function selectionLabel(name: string, home: string, away: string): string {
  if (name === "1") return home;
  if (name === "2") return away;
  if (name === "X") return "مساوی";
  return outcomeLabel(name);
}

const fa = new Intl.NumberFormat("fa-IR");
export const faNum = (n: number) => fa.format(n);
/** Odds keep Latin digits (tabular, like the design). */
export const fmtOdds = (n: number) => n.toFixed(2);
export const fmtMoney = (n: number) => new Intl.NumberFormat("en-US").format(Math.round(n));

const TZ = "Asia/Tehran";
const timeFmt = new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TZ });
const dayFmt = new Intl.DateTimeFormat("fa-IR", { weekday: "long", day: "numeric", month: "long", timeZone: TZ });
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: TZ });

export function fmtTime(iso: string): string {
  return timeFmt.format(new Date(iso));
}

/** "امروز" / "فردا" / weekday + date, in Tehran time. */
export function fmtDay(iso: string, now: Date = new Date()): string {
  const d = dayKey.format(new Date(iso));
  if (d === dayKey.format(now)) return "امروز";
  if (d === dayKey.format(new Date(now.getTime() + 86_400_000))) return "فردا";
  return dayFmt.format(new Date(iso));
}

/** Minutes since kick-off for live events (approximate; the feed has no match clock). */
export function liveMinute(iso: string, now: Date = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000));
}

export function initials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0]!.slice(0, 3).toUpperCase();
  return words.slice(0, 2).map((w) => w[0]).join("").toUpperCase();
}

/** Stable colour for a team badge. */
export function teamColor(name: string): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360} 55% 38%)`;
}
