import type { EventQuery, League, Market, OddsProvider, Score, Settlement, Sport, SportEvent } from "@onbet/feed";
import { createDb, type Db } from "../src/db.js";

/** Scriptable in-memory provider so tests can change odds between syncs. */
export class StubProvider implements OddsProvider {
  readonly name = "stub";
  events: SportEvent[] = [];
  markets = new Map<string, Market[]>();
  scores = new Map<string, Score>();
  settlements = new Map<string, Settlement[]>();
  calls = { listEvents: 0, getMarkets: 0 };

  async listSports(): Promise<Sport[]> {
    return [{ id: "10", slug: "soccer", name: "Soccer" }, { id: "11", slug: "basketball", name: "Basketball" }];
  }
  async listLeagues(): Promise<League[]> {
    return [];
  }
  async listEvents(q: EventQuery): Promise<SportEvent[]> {
    this.calls.listEvents++;
    return this.events.filter((e) => !q.sportId || e.sportId === q.sportId);
  }
  async getMarkets(eventId: string): Promise<Market[]> {
    this.calls.getMarkets++;
    return structuredClone(this.markets.get(eventId) ?? []);
  }
  async getScore(eventId: string): Promise<Score | null> {
    return this.scores.get(eventId) ?? null;
  }
  async getSettlements(eventId: string): Promise<Settlement[]> {
    return this.settlements.get(eventId) ?? [];
  }
}

export function event(id: string, status: SportEvent["status"], startAt: Date, leagueId = "7"): SportEvent {
  return {
    id,
    sportId: "10",
    leagueId,
    leagueName: leagueId === "7" ? "UEFA Champions League" : "Premier League",
    country: "International",
    home: { id: `${id}-h`, name: `Home ${id}`, abbr: "HOM" },
    away: { id: `${id}-a`, name: `Away ${id}`, abbr: "AWY" },
    startAt,
    status,
    hasOdds: true,
  };
}

export function oneXTwo(h: number, d: number, a: number): Market {
  return {
    id: "101",
    name: "Full Time Result",
    type: "1x2",
    suspended: false,
    outcomes: [
      { id: "101", name: "1", odds: h, active: true },
      { id: "102", name: "X", odds: d, active: true },
      { id: "103", name: "2", odds: a, active: true },
    ],
  };
}

export function totals(over: number, under: number): Market {
  return { id: "1010", name: "Over Under Full Time", type: "totals", line: 2.5, suspended: false, outcomes: [{ id: "1010", name: "Over", odds: over, active: true }, { id: "1011", name: "Under", odds: under, active: true }] };
}

/** Fresh client on the TEST database, with all rows removed. */
export async function freshDb(): Promise<Db> {
  const url = process.env.DATABASE_URL ?? "";
  if (!new URL(url).pathname.endsWith("_test")) throw new Error(`refusing to truncate non-test database: ${new URL(url).pathname}`);
  const db = createDb();
  await db.$executeRawUnsafe(
    'TRUNCATE "Notification","Device","RgLimit","KycProfile","Promotion","SupportRelay","SupportMessage","SupportConversation","AdminAuditLog","AdminSession","Media","AdminUser","Banner","BetSelection","Bet","LedgerEntry","Payment","Wallet","Session","OtpCode","User","OddsHistory","Outcome","Market","Event","Team","League","Sport","SyncRun","Setting" RESTART IDENTITY CASCADE',
  );
  return db;
}
