/** Normalized domain types used by the rest of Onbet. Providers map their raw data into these. */

export type EventStatus = "upcoming" | "live" | "finished" | "cancelled";

export interface Sport {
  id: string;
  slug: string;
  name: string;
}

export interface League {
  id: string;
  sportId: string;
  slug: string;
  name: string;
  country?: string;
  liveCount: number;
  upcomingCount: number;
}

export interface Team {
  id: string;
  name: string;
  shortName?: string;
  abbr?: string;
}

export interface SportEvent {
  id: string;
  sportId: string;
  leagueId: string;
  leagueName: string;
  country?: string;
  home: Team;
  away: Team;
  startAt: Date;
  status: EventStatus;
  hasOdds: boolean;
}

export interface Outcome {
  id: string;
  name: string;
  /** Decimal odds. */
  odds: number;
  active: boolean;
}

export interface Market {
  id: string;
  name: string;
  type?: string;
  line?: number;
  period?: string;
  suspended: boolean;
  outcomes: Outcome[];
}

export interface PeriodScore {
  period: string;
  home: number;
  away: number;
}

export interface Score {
  eventId: string;
  home: number;
  away: number;
  periods: PeriodScore[];
  updatedAt?: Date;
}

export type SettlementResult =
  | "win"
  | "lose"
  | "half_win"
  | "half_lose"
  | "push"
  | "cancelled"
  | "undecided";

export interface Settlement {
  marketId: string;
  outcomeId: string;
  result: SettlementResult;
}

export interface EventQuery {
  sportId?: string;
  leagueId?: string;
  status?: EventStatus;
  from?: Date;
  to?: Date;
  /** Only events that have odds from the configured bookmaker. */
  withOdds?: boolean;
}
