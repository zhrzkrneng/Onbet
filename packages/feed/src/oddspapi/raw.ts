/** Raw OddsPapi v4 response shapes (https://api.oddspapi.io/v4). Only fields Onbet uses are typed. */

export interface RawSport {
  sportId: number;
  slug: string;
  sportName: string;
}

export interface RawTournament {
  tournamentId: number;
  tournamentSlug: string;
  tournamentName: string;
  categorySlug?: string;
  categoryName?: string;
  futureFixtures?: number;
  upcomingFixtures?: number;
  liveFixtures?: number;
}

export interface RawFixture {
  fixtureId: string;
  participant1Id: number;
  participant2Id: number;
  sportId: number;
  tournamentId: number;
  statusId: number;
  hasOdds?: boolean;
  startTime: string;
  participant1Name: string;
  participant1ShortName?: string;
  participant1Abbr?: string;
  participant2Name: string;
  participant2ShortName?: string;
  participant2Abbr?: string;
  tournamentName?: string;
  categoryName?: string;
}

export interface RawPrice {
  active?: boolean;
  price?: number;
  playerName?: string | null;
}

export interface RawOutcome {
  players?: Record<string, RawPrice>;
}

export interface RawBookmakerMarket {
  marketActive?: boolean;
  outcomes?: Record<string, RawOutcome>;
}

export interface RawBookmakerOdds {
  bookmakerIsActive?: boolean;
  suspended?: boolean;
  markets?: Record<string, RawBookmakerMarket>;
}

export interface RawOddsResponse extends RawFixture {
  bookmakerOdds?: Record<string, RawBookmakerOdds>;
}

export interface RawMarketDef {
  marketId: number;
  marketName: string;
  marketType?: string;
  handicap?: number | null;
  period?: string | null;
  playerProp?: boolean;
  sportId?: number;
  outcomes: { outcomeId: number; outcomeName: string }[];
}

export interface RawScores {
  fixtureId: string;
  /** v4 live: { periods: { fulltime, p1, p2, ... } }; older samples: { "0": ..., "1": ... } */
  scores?: Record<string, unknown>;
}

export type RawResult = "WIN" | "LOSE" | "HALFWIN" | "HALFLOSS" | "PUSH" | "CANCELLED" | "UNDECIDED";

export interface RawSettlements {
  fixtureId: string;
  markets?: Record<string, { outcomes?: Record<string, { players?: Record<string, { result: RawResult }> }> }>;
}

export interface RawError {
  error?: { message?: string; code?: string; details?: string; retryMs?: number };
}
