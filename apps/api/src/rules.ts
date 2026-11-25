import type { EventStatus } from "@prisma/client";

/**
 * Single source of truth for "can this market be bet on right now?".
 * Used by the public odds endpoints AND by bet placement, so they can never disagree.
 */
export function isMarketSuspended(
  market: { suspended: boolean; syncedAt: Date },
  event: { status: EventStatus; startAt: Date; suspended?: boolean },
  now: Date,
  staleLiveSeconds: number,
): boolean {
  const t = now.getTime();
  if (market.suspended || event.suspended) return true;
  if (event.status === "finished" || event.status === "cancelled") return true;
  // Live odds that the feed has not confirmed recently.
  if (event.status === "live" && t - market.syncedAt.getTime() > staleLiveSeconds * 1000) return true;
  // Kick-off has passed but we have not seen the event go live yet: pre-match odds must not be bettable.
  if (event.status === "upcoming" && event.startAt.getTime() <= t) return true;
  return false;
}
