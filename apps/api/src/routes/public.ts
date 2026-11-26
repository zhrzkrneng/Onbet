import type { FastifyInstance } from "fastify";
import type { EventStatus, Prisma } from "@prisma/client";
import type { Db } from "../db.js";
import { isMarketSuspended } from "../rules.js";
import { tehranDayStart } from "../time.js";

const STATUSES = ["upcoming", "live", "finished", "cancelled"] as const;
/** OddsPapi global id of "Full Time Result" (1X2). */
const MAIN_MARKET_ID = "101";

const eventInclude = {
  sport: { select: { slug: true, name: true } },
  league: { select: { id: true, name: true, country: true } },
  homeTeam: { select: { id: true, name: true, abbr: true, logoUrl: true } },
  awayTeam: { select: { id: true, name: true, abbr: true, logoUrl: true } },
} satisfies Prisma.EventInclude;

type EventRow = Prisma.EventGetPayload<{ include: typeof eventInclude }>;
type MarketRow = Prisma.MarketGetPayload<{ include: { outcomes: true } }>;

const visibleEvent = { hidden: false, league: { enabled: true }, sport: { enabled: true } } satisfies Prisma.EventWhereInput;

export interface PublicRoutesOptions {
  db: Db;
  staleLiveSeconds: number;
  now?: () => Date;
}

export async function publicRoutes(app: FastifyInstance, opts: PublicRoutesOptions) {
  const { db } = opts;
  const now = opts.now ?? (() => new Date());

  const marketDto = (m: MarketRow, ev: { status: EventStatus; startAt: Date; suspended: boolean }) => {
    const suspended = isMarketSuspended(m, ev, now(), opts.staleLiveSeconds);
    return {
      id: m.id,
      key: m.externalId,
      name: m.name,
      type: m.type,
      line: m.line == null ? null : Number(m.line),
      suspended,
      outcomes: [...m.outcomes]
        .sort((a, b) => Number(a.externalId) - Number(b.externalId))
        .map((o) => ({ id: o.id, name: o.name, odds: Number(o.odds), active: o.active && !suspended })),
    };
  };

  const eventDto = (e: EventRow) => ({
    id: e.id,
    sport: e.sport,
    league: e.league,
    home: e.homeTeam,
    away: e.awayTeam,
    startAt: e.startAt.toISOString(),
    status: e.status,
    score: e.scoreHome == null || e.scoreAway == null ? null : { home: e.scoreHome, away: e.scoreAway },
    oddsUpdatedAt: e.oddsSyncedAt?.toISOString() ?? null,
  });

  app.get<{ Querystring: { q: string } }>(
    "/v1/search",
    { schema: { querystring: { type: "object", required: ["q"], properties: { q: { type: "string", minLength: 1, maxLength: 60 } } } } },
    async (req) => {
      const q = req.query.q.trim().replace(/\s+/g, " ");
      if (q.length < 2) return { events: [], leagues: [] };
      const like = { contains: q, mode: "insensitive" as const };
      const [events, leagues] = await Promise.all([
        db.event.findMany({
          where: { ...visibleEvent, status: { in: ["live", "upcoming"] }, OR: [{ homeTeam: { name: like } }, { awayTeam: { name: like } }, { league: { name: like } }] },
          include: { ...eventInclude, markets: { where: { externalId: MAIN_MARKET_ID }, include: { outcomes: true } } },
          orderBy: [{ status: "desc" }, { startAt: "asc" }],
          take: 10,
        }),
        db.league.findMany({
          where: { enabled: true, sport: { enabled: true }, OR: [{ name: like }, { country: like }], events: { some: { ...visibleEvent, status: { in: ["live", "upcoming"] } } } },
          include: { sport: { select: { slug: true } } },
          orderBy: { name: "asc" },
          take: 8,
        }),
      ]);
      return {
        events: events.map((e) => ({ ...eventDto(e), mainMarket: e.markets[0] ? marketDto(e.markets[0], e) : null })),
        leagues: leagues.map((l) => ({ id: l.id, name: l.name, country: l.country, sport: l.sport.slug })),
      };
    },
  );

  app.get<{ Querystring: { sport?: string; day?: string } }>(
    "/v1/results",
    { schema: { querystring: { type: "object", properties: { sport: { type: "string", maxLength: 64 }, day: { type: "string", pattern: "^[0-6]$" } } } } },
    async (req) => {
      const day = Number(req.query.day ?? 0);
      const from = tehranDayStart(now(), day);
      const to = new Date(from.getTime() + 86_400_000);
      const rows = await db.event.findMany({
        where: { ...visibleEvent, status: { in: ["finished", "cancelled"] }, startAt: { gte: from, lt: to }, ...(req.query.sport ? { sport: { slug: req.query.sport } } : {}) },
        include: eventInclude,
        orderBy: [{ league: { name: "asc" } }, { startAt: "asc" }],
        take: 300,
      });
      return { from: from.toISOString(), to: to.toISOString(), items: rows.map(eventDto) };
    },
  );

  app.get("/v1/promotions", async () => {
    const t = now();
    const rows = await db.promotion.findMany({
      where: { active: true, AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: t } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: t } }] }] },
      orderBy: [{ sort: "asc" }, { id: "desc" }],
      take: 30,
    });
    return rows.map((p) => ({ id: p.id, title: p.title, tag: p.tag, description: p.description, terms: p.terms, imageUrl: p.imageUrl, ctaText: p.ctaText, linkUrl: p.linkUrl, endsAt: p.endsAt?.toISOString() ?? null }));
  });

  app.get("/v1/banners", async () => {
    const t = now();
    const rows = await db.banner.findMany({
      where: { active: true, AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: t } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: t } }] }] },
      orderBy: [{ sort: "asc" }, { id: "desc" }],
      take: 10,
    });
    return rows.map((b) => ({ id: b.id, title: b.title, subtitle: b.subtitle, tag: b.tag, ctaText: b.ctaText, linkUrl: b.linkUrl, imageUrl: b.imageUrl }));
  });

  app.get("/health", async () => {
    await db.$queryRaw`SELECT 1`;
    return { ok: true };
  });

  app.get("/v1/sports", async () => {
    const sports = await db.sport.findMany({ where: { enabled: true }, orderBy: { sortOrder: "asc" } });
    const counts = await db.event.groupBy({ by: ["sportId", "status"], where: { ...visibleEvent, status: { in: ["live", "upcoming"] } }, _count: true });
    return sports.map((s) => ({
      id: s.id,
      slug: s.slug,
      name: s.name,
      live: counts.find((c) => c.sportId === s.id && c.status === "live")?._count ?? 0,
      upcoming: counts.find((c) => c.sportId === s.id && c.status === "upcoming")?._count ?? 0,
    }));
  });

  app.get<{ Params: { slug: string } }>("/v1/sports/:slug/leagues", async (req, reply) => {
    const sport = await db.sport.findFirst({ where: { slug: req.params.slug, enabled: true } });
    if (!sport) return reply.code(404).send({ error: "sport_not_found" });
    const leagues = await db.league.findMany({ where: { sportId: sport.id, enabled: true }, orderBy: { name: "asc" } });
    const counts = await db.event.groupBy({ by: ["leagueId"], where: { ...visibleEvent, sportId: sport.id, status: { in: ["live", "upcoming"] } }, _count: true });
    return leagues
      .map((l) => ({ id: l.id, name: l.name, country: l.country, events: counts.find((c) => c.leagueId === l.id)?._count ?? 0 }))
      .filter((l) => l.events > 0);
  });

  app.get<{ Querystring: { sport?: string; league?: string; status?: string; limit?: string; offset?: string } }>(
    "/v1/events",
    {
      schema: {
        querystring: {
          type: "object",
          properties: {
            sport: { type: "string", maxLength: 64 },
            league: { type: "string", pattern: "^[0-9]+$" },
            status: { type: "string", pattern: "^(upcoming|live|finished|cancelled)(,(upcoming|live|finished|cancelled))*$" },
            limit: { type: "string", pattern: "^[0-9]+$" },
            offset: { type: "string", pattern: "^[0-9]+$" },
          },
        },
      },
    },
    async (req) => {
      const q = req.query;
      const statuses = (q.status ? q.status.split(",") : ["live", "upcoming"]).filter((s): s is EventStatus => (STATUSES as readonly string[]).includes(s));
      const limit = Math.min(Math.max(Number(q.limit ?? 50), 1), 100);
      const offset = Math.max(Number(q.offset ?? 0), 0);
      const where: Prisma.EventWhereInput = {
        ...visibleEvent,
        status: { in: statuses },
        ...(q.sport ? { sport: { slug: q.sport, enabled: true } } : {}),
        ...(q.league ? { leagueId: Number(q.league) } : {}),
      };
      const [total, rows] = await Promise.all([
        db.event.count({ where }),
        db.event.findMany({
          where,
          include: { ...eventInclude, markets: { where: { externalId: MAIN_MARKET_ID }, include: { outcomes: true } } },
          // Enum order is upcoming < live < finished < cancelled; desc puts live before upcoming.
          orderBy: [{ status: "desc" }, { startAt: "asc" }],
          take: limit,
          skip: offset,
        }),
      ]);
      const marketCounts = await db.market.groupBy({ by: ["eventId"], where: { eventId: { in: rows.map((r) => r.id) } }, _count: true });
      return {
        total,
        limit,
        offset,
        items: rows.map((e) => ({
          ...eventDto(e),
          mainMarket: e.markets[0] ? marketDto(e.markets[0], e) : null,
          marketsCount: marketCounts.find((c) => c.eventId === e.id)?._count ?? 0,
        })),
      };
    },
  );

  app.get<{ Params: { id: string } }>(
    "/v1/events/:id",
    { schema: { params: { type: "object", properties: { id: { type: "string", pattern: "^[0-9]+$" } }, required: ["id"] } } },
    async (req, reply) => {
      const e = await db.event.findFirst({
        where: { ...visibleEvent, id: Number(req.params.id) },
        include: { ...eventInclude, markets: { include: { outcomes: true } } },
      });
      if (!e) return reply.code(404).send({ error: "event_not_found" });
      const markets = e.markets
        .map((m) => marketDto(m, e))
        .sort((a, b) => (a.key === MAIN_MARKET_ID ? -1 : b.key === MAIN_MARKET_ID ? 1 : Number(a.key) - Number(b.key)));
      return { ...eventDto(e), markets };
    },
  );
}
