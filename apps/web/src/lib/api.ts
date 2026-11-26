/** Typed client for the Onbet API (apps/api). Used from server components. */

export const API_URL = (process.env.API_URL ?? "http://localhost:4000").replace(/\/$/, "");

export type EventStatus = "upcoming" | "live" | "finished" | "cancelled";

export interface ApiSport {
  id: number;
  slug: string;
  name: string;
  live: number;
  upcoming: number;
}

export interface ApiLeague {
  id: number;
  name: string;
  country: string | null;
  events: number;
}

export interface ApiTeam {
  id: number;
  name: string;
  abbr: string | null;
  logoUrl: string | null;
}

export interface ApiOutcome {
  id: number;
  name: string;
  odds: number;
  active: boolean;
}

export interface ApiMarket {
  id: number;
  key: string;
  name: string;
  type: string | null;
  line: number | null;
  suspended: boolean;
  outcomes: ApiOutcome[];
}

export interface ApiEvent {
  id: number;
  sport: { slug: string; name: string };
  league: { id: number; name: string; country: string | null };
  home: ApiTeam;
  away: ApiTeam;
  startAt: string;
  status: EventStatus;
  score: { home: number; away: number } | null;
  oddsUpdatedAt: string | null;
}

export interface ApiEventListItem extends ApiEvent {
  mainMarket: ApiMarket | null;
  marketsCount: number;
}

export interface ApiEventDetail extends ApiEvent {
  markets: ApiMarket[];
}

export interface ApiPage<T> {
  total: number;
  limit: number;
  offset: number;
  items: T[];
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function get<T>(path: string, revalidate = 10): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { next: { revalidate } });
  } catch {
    throw new ApiError("api_unreachable", 0);
  }
  if (!res.ok) throw new ApiError(`api_${res.status}`, res.status);
  return (await res.json()) as T;
}

export interface ApiBanner {
  id: number;
  title: string;
  subtitle: string | null;
  tag: string | null;
  ctaText: string | null;
  linkUrl: string | null;
  imageUrl: string | null;
}

export interface ApiPromotion {
  id: number;
  title: string;
  tag: string | null;
  description: string;
  terms: string | null;
  imageUrl: string | null;
  ctaText: string | null;
  linkUrl: string | null;
  endsAt: string | null;
}

export interface ApiSearch {
  events: ApiEventListItem[];
  leagues: { id: number; name: string; country: string | null; sport: string }[];
}

export const api = {
  banners: () => get<ApiBanner[]>("/v1/banners", 30),
  promotions: () => get<ApiPromotion[]>("/v1/promotions", 30),
  results: (q: { sport?: string; day?: number }) => {
    const p = new URLSearchParams();
    if (q.sport) p.set("sport", q.sport);
    if (q.day) p.set("day", String(q.day));
    return get<{ from: string; to: string; items: ApiEvent[] }>(`/v1/results?${p}`, 60);
  },
  search: (q: string) => get<ApiSearch>(`/v1/search?q=${encodeURIComponent(q)}`, 10),
  sports: () => get<ApiSport[]>("/v1/sports", 30),
  leagues: (sport: string) => get<ApiLeague[]>(`/v1/sports/${encodeURIComponent(sport)}/leagues`, 30),
  events: (q: { sport?: string; league?: number; status?: string; limit?: number; offset?: number } = {}) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== "") p.set(k, String(v));
    return get<ApiPage<ApiEventListItem>>(`/v1/events?${p}`);
  },
  event: (id: number) => get<ApiEventDetail>(`/v1/events/${id}`),
};

/** Groups events by league, keeping the incoming order. */
export function groupByLeague<T extends ApiEvent>(events: T[]): { league: ApiEvent["league"]; events: T[] }[] {
  const groups = new Map<number, { league: ApiEvent["league"]; events: T[] }>();
  for (const e of events) {
    const g = groups.get(e.league.id) ?? { league: e.league, events: [] };
    g.events.push(e);
    groups.set(e.league.id, g);
  }
  return [...groups.values()];
}
