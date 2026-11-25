import type { OddsProvider } from "../provider.js";
import type {
  EventQuery,
  EventStatus,
  League,
  Market,
  Outcome,
  Score,
  Settlement,
  SettlementResult,
  Sport,
  SportEvent,
} from "../types.js";
import { OddsPapiClient, OddsPapiError, type OddsPapiClientOptions } from "./client.js";
import type {
  RawFixture,
  RawMarketDef,
  RawOddsResponse,
  RawResult,
  RawScores,
  RawSettlements,
  RawSport,
  RawTournament,
} from "./raw.js";

const STATUS_TO_ID: Record<EventStatus, number> = { upcoming: 0, live: 1, finished: 2, cancelled: 3 };
const ID_TO_STATUS: Record<number, EventStatus> = { 0: "upcoming", 1: "live", 2: "finished", 3: "cancelled" };
const RESULT_MAP: Record<RawResult, SettlementResult> = {
  WIN: "win",
  LOSE: "lose",
  HALFWIN: "half_win",
  HALFLOSS: "half_lose",
  PUSH: "push",
  CANCELLED: "cancelled",
  UNDECIDED: "undecided",
};
/** Player key for non-player-prop prices. */
const TEAM_PLAYER = "0";
const DAY_MS = 86_400_000;

export interface OddsPapiProviderOptions extends OddsPapiClientOptions {
  /** Bookmaker whose odds are shown on Onbet. */
  bookmaker?: string;
  /** Default window for listEvents when only a sport is given (days, max 9 per API rules). */
  defaultWindowDays?: number;
}

/** OddsPapi v4 adapter. With bookmaker "1xbet" it serves 1xBet's fixtures and odds. */
export class OddsPapiProvider implements OddsProvider {
  readonly name: string;
  readonly client: OddsPapiClient;
  private readonly bookmaker: string;
  private readonly windowDays: number;
  private marketDefs?: Promise<Map<string, RawMarketDef>>;

  constructor(opts: OddsPapiProviderOptions) {
    this.client = new OddsPapiClient(opts);
    this.bookmaker = opts.bookmaker ?? "1xbet";
    this.windowDays = Math.min(opts.defaultWindowDays ?? 2, 9);
    this.name = `oddspapi:${this.bookmaker}`;
  }

  async listSports(): Promise<Sport[]> {
    const raw = await this.client.get<RawSport[]>("sports");
    return raw.map((s) => ({ id: String(s.sportId), slug: s.slug, name: s.sportName }));
  }

  async listLeagues(sportId: string): Promise<League[]> {
    const raw = await this.client.get<RawTournament[]>("tournaments", { sportId });
    return raw.map((t) => ({
      id: String(t.tournamentId),
      sportId,
      slug: t.tournamentSlug,
      name: t.tournamentName,
      country: t.categoryName,
      liveCount: t.liveFixtures ?? 0,
      upcomingCount: (t.upcomingFixtures ?? 0) + (t.futureFixtures ?? 0),
    }));
  }

  async listEvents(q: EventQuery): Promise<SportEvent[]> {
    const params: Record<string, string | number | boolean | undefined> = {
      sportId: q.sportId,
      tournamentId: q.leagueId,
      statusId: q.status ? STATUS_TO_ID[q.status] : undefined,
    };
    let from = q.from;
    let to = q.to;
    // API rule: sportId alone needs a from/to window shorter than 10 days.
    if (q.sportId && !q.leagueId && (!from || !to)) {
      from = from ?? new Date();
      to = to ?? new Date(from.getTime() + this.windowDays * DAY_MS);
    }
    if (from) params.from = isoSeconds(from);
    if (to) params.to = isoSeconds(to);
    if (q.withOdds) {
      params.hasOdds = true;
      params.bookmakers = this.bookmaker;
    }
    const raw = await this.client.get<RawFixture[]>("fixtures", params);
    return raw.map(mapFixture);
  }

  async getMarkets(eventId: string): Promise<Market[]> {
    const [raw, defs] = await Promise.all([
      this.client.get<RawOddsResponse>("odds", {
        fixtureId: eventId,
        bookmakers: this.bookmaker,
        oddsFormat: "decimal",
      }),
      this.loadMarketDefs(),
    ]);
    return mapOdds(raw, this.bookmaker, defs);
  }

  async getScore(eventId: string): Promise<Score | null> {
    try {
      return mapScores(await this.client.get<RawScores>("scores", { fixtureId: eventId }));
    } catch (e) {
      if (e instanceof OddsPapiError && e.status === 404) return null;
      throw e;
    }
  }

  async getSettlements(eventId: string): Promise<Settlement[]> {
    try {
      return mapSettlements(await this.client.get<RawSettlements>("settlements", { fixtureId: eventId }));
    } catch (e) {
      if (e instanceof OddsPapiError && e.status === 404) return [];
      throw e;
    }
  }

  /** Market/outcome names are global in OddsPapi; fetched once per process (1 request). */
  private loadMarketDefs(): Promise<Map<string, RawMarketDef>> {
    this.marketDefs ??= this.client
      .get<RawMarketDef[]>("markets")
      .then((list) => new Map(list.map((m) => [String(m.marketId), m])))
      .catch((e) => {
        this.marketDefs = undefined;
        throw e;
      });
    return this.marketDefs;
  }
}

function isoSeconds(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function mapFixture(f: RawFixture): SportEvent {
  return {
    id: f.fixtureId,
    sportId: String(f.sportId),
    leagueId: String(f.tournamentId),
    leagueName: f.tournamentName ?? "",
    country: f.categoryName,
    home: { id: String(f.participant1Id), name: f.participant1Name, shortName: f.participant1ShortName, abbr: f.participant1Abbr },
    away: { id: String(f.participant2Id), name: f.participant2Name, shortName: f.participant2ShortName, abbr: f.participant2Abbr },
    startAt: new Date(f.startTime),
    status: ID_TO_STATUS[f.statusId] ?? "upcoming",
    hasOdds: f.hasOdds ?? false,
  };
}

export function mapOdds(raw: RawOddsResponse, bookmaker: string, defs: Map<string, RawMarketDef>): Market[] {
  const bk = raw.bookmakerOdds?.[bookmaker];
  if (!bk || bk.bookmakerIsActive === false) return [];
  const bkSuspended = bk.suspended === true;
  const markets: Market[] = [];
  for (const [marketId, m] of Object.entries(bk.markets ?? {})) {
    const def = defs.get(marketId);
    if (def?.playerProp) continue; // player props are out of scope for now
    const outcomes: Outcome[] = [];
    for (const [outcomeId, o] of Object.entries(m.outcomes ?? {})) {
      const p = o.players?.[TEAM_PLAYER];
      if (!p || typeof p.price !== "number") continue;
      outcomes.push({
        id: outcomeId,
        name: def?.outcomes.find((x) => String(x.outcomeId) === outcomeId)?.outcomeName ?? outcomeId,
        odds: p.price,
        active: p.active !== false,
      });
    }
    if (outcomes.length === 0) continue;
    markets.push({
      id: marketId,
      name: def?.marketName ?? `Market ${marketId}`,
      type: def?.marketType,
      line: def?.handicap ?? undefined,
      period: def?.period ?? undefined,
      suspended: bkSuspended || m.marketActive === false,
      outcomes,
    });
  }
  return markets;
}

export function mapScores(raw: RawScores): Score | null {
  const entries = Object.entries(raw.scores ?? {}).sort(([a], [b]) => Number(a) - Number(b));
  if (entries.length === 0) return null;
  const periods = entries.map(([period, s]) => ({ period, home: s.participant1Score, away: s.participant2Score }));
  // Period "0" is the full/current result in the OddsPapi samples; fall back to the sum of periods.
  const total = raw.scores?.["0"];
  const home = total ? total.participant1Score : periods.reduce((a, p) => a + p.home, 0);
  const away = total ? total.participant2Score : periods.reduce((a, p) => a + p.away, 0);
  const latest = entries
    .map(([, s]) => s.updatedAt)
    .filter((x): x is string => !!x)
    .sort()
    .at(-1);
  return { eventId: raw.fixtureId, home, away, periods, updatedAt: latest ? new Date(latest) : undefined };
}

export function mapSettlements(raw: RawSettlements): Settlement[] {
  const out: Settlement[] = [];
  for (const [marketId, m] of Object.entries(raw.markets ?? {})) {
    for (const [outcomeId, o] of Object.entries(m.outcomes ?? {})) {
      const r = o.players?.[TEAM_PLAYER]?.result;
      if (r) out.push({ marketId, outcomeId, result: RESULT_MAP[r] ?? "undecided" });
    }
  }
  return out;
}
