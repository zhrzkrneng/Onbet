import type { OddsProvider } from "../provider.js";
import type { EventQuery, League, Market, Score, Settlement, Sport, SportEvent } from "../types.js";

const HOUR = 3_600_000;

/** In-memory provider for development, demos and tests. Uses no network and no quota. */
export class MockProvider implements OddsProvider {
  readonly name = "mock";
  private readonly events: SportEvent[];

  constructor(now: Date = new Date()) {
    const t = (h: number) => new Date(now.getTime() + h * HOUR);
    const team = (id: string, name: string, abbr: string) => ({ id, name, abbr });
    this.events = [
      { id: "m1", sportId: "10", leagueId: "7", leagueName: "UEFA Champions League", country: "International", home: team("t1", "Real Madrid", "RMA"), away: team("t2", "Manchester United", "MUN"), startAt: t(-1), status: "live", hasOdds: true },
      { id: "m2", sportId: "10", leagueId: "17", leagueName: "Premier League", country: "England", home: team("t3", "Arsenal", "ARS"), away: team("t4", "Chelsea", "CHE"), startAt: t(-0.4), status: "live", hasOdds: true },
      { id: "m3", sportId: "10", leagueId: "7", leagueName: "UEFA Champions League", country: "International", home: team("t5", "Barcelona", "BAR"), away: team("t6", "Inter", "INT"), startAt: t(3), status: "upcoming", hasOdds: true },
      { id: "m4", sportId: "10", leagueId: "300", leagueName: "Persian Gulf Pro League", country: "Iran", home: team("t7", "Persepolis", "PRS"), away: team("t8", "Esteghlal", "EST"), startAt: t(20), status: "upcoming", hasOdds: true },
      { id: "m5", sportId: "11", leagueId: "132", leagueName: "NBA", country: "USA", home: team("t9", "Lakers", "LAL"), away: team("t10", "Celtics", "BOS"), startAt: t(-30), status: "finished", hasOdds: true },
    ];
  }

  async listSports(): Promise<Sport[]> {
    return [
      { id: "10", slug: "soccer", name: "Soccer" },
      { id: "11", slug: "basketball", name: "Basketball" },
    ];
  }

  async listLeagues(sportId: string): Promise<League[]> {
    const byId = new Map<string, League>();
    for (const e of this.events.filter((x) => x.sportId === sportId)) {
      const l = byId.get(e.leagueId) ?? { id: e.leagueId, sportId, slug: e.leagueName.toLowerCase().replace(/\s+/g, "-"), name: e.leagueName, country: e.country, liveCount: 0, upcomingCount: 0 };
      if (e.status === "live") l.liveCount++;
      if (e.status === "upcoming") l.upcomingCount++;
      byId.set(e.leagueId, l);
    }
    return [...byId.values()];
  }

  async listEvents(q: EventQuery): Promise<SportEvent[]> {
    return this.events.filter(
      (e) =>
        (!q.sportId || e.sportId === q.sportId) &&
        (!q.leagueId || e.leagueId === q.leagueId) &&
        (!q.status || e.status === q.status) &&
        (!q.from || e.startAt >= q.from || e.status === "live") &&
        (!q.to || e.startAt <= q.to) &&
        (!q.withOdds || e.hasOdds),
    );
  }

  async getMarkets(eventId: string): Promise<Market[]> {
    const e = this.events.find((x) => x.id === eventId);
    if (!e || e.status === "finished") return [];
    const seed = [...eventId].reduce((a, c) => a + c.charCodeAt(0), 0) % 7;
    // Realistic book (~5-8% overround); small per-event variation.
    const o = (id: string, name: string, odds: number) => ({ id, name, odds: +(odds + seed * 0.02).toFixed(2), active: true });
    return [
      { id: "101", name: "Full Time Result", type: "1x2", suspended: false, outcomes: [o("101", "1", 1.8), o("102", "X", 3.5), o("103", "2", 4.1)] },
      { id: "104", name: "Both Teams To Score", type: "yesno", suspended: false, outcomes: [o("104", "Yes", 1.5), o("105", "No", 2.4)] },
      { id: "1010", name: "Over Under Full Time", type: "totals", line: 2.5, suspended: e.status === "live", outcomes: [o("1010", "Over", 1.75), o("1011", "Under", 1.95)] },
    ];
  }

  async getScore(eventId: string): Promise<Score | null> {
    const e = this.events.find((x) => x.id === eventId);
    if (!e || e.status === "upcoming") return null;
    return { eventId, home: 2, away: 1, periods: [{ period: "0", home: 2, away: 1 }] };
  }

  async getSettlements(eventId: string): Promise<Settlement[]> {
    const e = this.events.find((x) => x.id === eventId);
    if (!e || e.status !== "finished") return [];
    return [
      { marketId: "101", outcomeId: "101", result: "lose" },
      { marketId: "101", outcomeId: "102", result: "lose" },
      { marketId: "101", outcomeId: "103", result: "win" },
    ];
  }
}
