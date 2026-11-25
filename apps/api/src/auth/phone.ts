const FA = "۰۱۲۳۴۵۶۷۸۹";
const AR = "٠١٢٣٤٥٦٧٨٩";

/**
 * Normalizes an Iranian mobile number to E.164 (+989xxxxxxxxx).
 * Accepts 09…, 9…, +989…, 00989…, 989…, with Persian/Arabic digits, spaces and dashes.
 * Returns null when it is not a valid Iranian mobile number.
 */
export function normalizeIranMobile(input: string): string | null {
  const latin = String(input ?? "")
    .replace(/[۰-۹]/g, (d) => String(FA.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR.indexOf(d)))
    .replace(/[\s\-()]/g, "");
  let digits = latin.startsWith("+") ? latin.slice(1) : latin;
  if (!/^\d+$/.test(digits)) return null;
  if (digits.startsWith("0098")) digits = digits.slice(4);
  else if (digits.startsWith("98")) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = digits.slice(1);
  return /^9\d{9}$/.test(digits) ? `+98${digits}` : null;
}

/** +989121234567 -> 0912***4567 */
export function maskPhone(e164: string): string {
  const local = `0${e164.slice(3)}`;
  return `${local.slice(0, 4)}***${local.slice(-4)}`;
}
