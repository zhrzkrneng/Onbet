/** Tehran is UTC+03:30 all year (no DST since 2022). */
const TEHRAN_OFFSET_MS = 210 * 60_000;

/** Midnight (Tehran) of today, or `daysAgo` days before, as a UTC Date. */
export function tehranDayStart(now: Date, daysAgo = 0): Date {
  const local = now.getTime() + TEHRAN_OFFSET_MS;
  const midnight = Math.floor(local / 86_400_000) * 86_400_000;
  return new Date(midnight - TEHRAN_OFFSET_MS - daysAgo * 86_400_000);
}
