import type { EventQuery, League, Market, Score, Settlement, Sport, SportEvent } from "./types.js";

/**
 * Contract every data source implements (OddsPapi/1xbet, mock, a future official 1xbet API, manual entry).
 * The API's sync worker only talks to this interface, so the source can be switched from the admin panel.
 */
export interface OddsProvider {
  readonly name: string;
  listSports(): Promise<Sport[]>;
  listLeagues(sportId: string): Promise<League[]>;
  listEvents(query: EventQuery): Promise<SportEvent[]>;
  /** Markets with odds for one event. Returns [] when the bookmaker has no odds for it. */
  getMarkets(eventId: string): Promise<Market[]>;
  /** Returns null when no score is available yet. */
  getScore(eventId: string): Promise<Score | null>;
  /** Returns [] when the event is not settled yet. */
  getSettlements(eventId: string): Promise<Settlement[]>;
}
