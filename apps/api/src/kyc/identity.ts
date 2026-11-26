/** Pure helpers for Iranian identity data (no I/O). */

const toAsciiDigits = (s: string) => s.replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

/** Iranian national code: 10 digits, not all equal, mod-11 check digit. Returns the normalized code or null. */
export function normalizeNationalId(input: string): string | null {
  const s = toAsciiDigits(String(input ?? "")).replace(/[\s-]/g, "");
  if (!/^\d{10}$/.test(s) || /^(\d)\1{9}$/.test(s)) return null;
  const sum = [...s.slice(0, 9)].reduce((a, d, i) => a + Number(d) * (10 - i), 0);
  const r = sum % 11;
  const check = Number(s[9]);
  return (r < 2 ? check === r : check === 11 - r) ? s : null;
}

/** Jalali (Solar Hijri) -> Gregorian [y, m, d] (jdf algorithm). */
export function jalaliToGregorian(jy: number, jm: number, jd: number): [number, number, number] {
  jy += 1595;
  let days = -355668 + 365 * jy + Math.floor(jy / 33) * 8 + Math.floor(((jy % 33) + 3) / 4) + jd + (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const leap = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0;
  const monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 0;
  while (gm < 12 && gd > monthDays[gm]!) gd -= monthDays[gm++]!;
  return [gy, gm + 1, gd];
}

/** Gregorian -> Jalali [y, m, d] (jdf algorithm). */
export function gregorianToJalali(gy: number, gm: number, gd: number): [number, number, number] {
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days = 355666 + 365 * gy + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) + Math.floor((gy2 + 399) / 400) + gd + gdm[gm - 1]!;
  let jy = -1595 + 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  const jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
  return [jy, jm, jd];
}

/** Parses "1375/04/18" (Persian or ASCII digits, / or -) into a UTC date; rejects impossible dates. */
export function parseJalaliDate(input: string): Date | null {
  const m = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(toAsciiDigits(String(input ?? "")).trim());
  if (!m) return null;
  const [jy, jm, jd] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (jy < 1300 || jm < 1 || jm > 12 || jd < 1 || jd > (jm <= 6 ? 31 : 30)) return null;
  const [gy, gm, gd] = jalaliToGregorian(jy, jm, jd);
  // Round-trip guards against e.g. Esfand 30 in a non-leap year.
  const back = gregorianToJalali(gy, gm, gd);
  if (back[0] !== jy || back[1] !== jm || back[2] !== jd) return null;
  return new Date(Date.UTC(gy, gm - 1, gd));
}

export function formatJalali(d: Date): string {
  const [y, m, day] = gregorianToJalali(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  return `${y}/${String(m).padStart(2, "0")}/${String(day).padStart(2, "0")}`;
}

/** Full years between birth (UTC date) and now. */
export function ageAt(birth: Date, now: Date): number {
  let age = now.getUTCFullYear() - birth.getUTCFullYear();
  const md = (now.getUTCMonth() - birth.getUTCMonth()) * 100 + (now.getUTCDate() - birth.getUTCDate());
  if (md < 0) age--;
  return age;
}

/** Persian letters, spaces, ZWNJ and a few Latin letters for foreign names; 2–40 chars. */
export function cleanName(input: string): string | null {
  const s = String(input ?? "").replace(/\s+/g, " ").trim();
  return /^[؀-ۿ‌ a-zA-Z'-]{2,40}$/.test(s) ? s : null;
}
