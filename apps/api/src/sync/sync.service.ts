import { Prisma, type EventStatus } from "@prisma/client";
import { applyMargin, OddsPapiProvider, type OddsProvider, type SportEvent } from "@onbet/feed";
import type { Db } from "../db.js";

const LIVE_RESTRICTED_KEY = "feed.liveRestricted";
const isRestricted = (e: unknown) => (e as { status?: number; code?: string } | null)?.code === "RESTRICTED_ACCESS" || (e as { status?: number } | null)?.status === 403;

export interface SyncOptions {
  /** Global Onbet margin (percent); a league's marginPercent overrides it. */
  marginPercent: number;
}

export interface SyncResult {
  kind: string;
  items: number;
  requests: number;
}

/**
 * Copies data from an OddsProvider into PostgreSQL.
 * Every public method records a SyncRun row (requests used, items, error).
 */
export class SyncService {
  private readonly provider: string;

  constructor(
    private readonly db: Db,
    private readonly feed: OddsProvider,
    private readonly opts: SyncOptions,
  ) {
    this.provider = feed.name.split(":")[0] ?? feed.name;
  }

  /** Upserts the sport list. 1 request. */
  syncSports(): Promise<SyncResult> {
    return this.run("sports", async () => {
      const sports = await this.feed.listSports();
      for (const [i, s] of sports.entries()) {
        await this.db.sport.upsert({
          where: { provider_externalId: { provider: this.provider, externalId: s.id } },
          create: { provider: this.provider, externalId: s.id, slug: s.slug, name: s.name, sortOrder: i },
          update: { slug: s.slug, name: s.name },
        });
      }
      return sports.length;
    });
  }

  /** Upserts leagues, teams and events (with odds from the bookmaker) for one sport. 1 request (+1 if sports are not synced yet). */
  syncEvents(sportSlug: string): Promise<SyncResult> {
    return this.run(`events:${sportSlug}`, async () => {
      let sport = await this.findSport(sportSlug);
      if (!sport) {
        await this.syncSports();
        sport = await this.findSport(sportSlug);
      }
      if (!sport) throw new Error(`unknown sport slug "${sportSlug}"`);

      const events = await this.feed.listEvents({ sportId: sport.externalId, withOdds: true });
      const leagueIds = new Map<string, number>();
      const teamIds = new Map<string, number>();
      for (const e of events) {
        const leagueId = await this.upsertLeague(e, sport.id, leagueIds);
        const homeTeamId = await this.upsertTeam(e.home, teamIds);
        const awayTeamId = await this.upsertTeam(e.away, teamIds);
        const data = { sportId: sport.id, leagueId, homeTeamId, awayTeamId, startAt: e.startAt, status: e.status as EventStatus, hasOdds: e.hasOdds };
        await this.db.event.upsert({
          where: { provider_externalId: { provider: this.provider, externalId: e.id } },
          create: { provider: this.provider, externalId: e.id, ...data },
          update: data,
        });
      }
      return events.length;
    });
  }

  /**
   * Fetches markets/odds for the given events (1 request per event), applies the margin,
   * records odds history when the source price changes, and suspends markets that disappeared.
   */
  syncOdds(eventIds: number[]): Promise<SyncResult> {
    return this.run("odds", async () => {
      let count = 0;
      for (const id of eventIds) {
        const event = await this.db.event.findUnique({ where: { id }, include: { league: true } });
        if (!event) continue;
        let markets: Awaited<ReturnType<OddsProvider["getMarkets"]>>;
        try {
          markets = await this.feed.getMarkets(event.externalId);
        } catch (e) {
          // Plans without in-play access answer 403 RESTRICTED_ACCESS for live events: remember it
          // (so later cycles stop spending requests on live events) and continue with the rest.
          if (isRestricted(e) && event.status === "live") {
            await this.setLiveRestricted(true);
            continue;
          }
          throw e;
        }
        const margin = event.league.marginPercent != null ? Number(event.league.marginPercent) : this.opts.marginPercent;
        const now = new Date();
        await this.db.$transaction(async (tx) => {
          const seen: number[] = [];
          for (const m of markets) {
            const market = await tx.market.upsert({
              where: { eventId_externalId: { eventId: id, externalId: m.id } },
              create: { eventId: id, externalId: m.id, name: m.name, type: m.type, line: m.line, period: m.period, suspended: m.suspended, syncedAt: now },
              update: { name: m.name, type: m.type, line: m.line, period: m.period, suspended: m.suspended, syncedAt: now },
            });
            seen.push(market.id);
            for (const o of m.outcomes) {
              const odds = applyMargin(o.odds, margin);
              const existing = await tx.outcome.findUnique({ where: { marketId_externalId: { marketId: market.id, externalId: o.id } } });
              const changed = !existing || Number(existing.sourceOdds) !== o.odds || Number(existing.odds) !== odds;
              const outcome = existing
                ? await tx.outcome.update({ where: { id: existing.id }, data: { name: o.name, sourceOdds: o.odds, odds, active: o.active } })
                : await tx.outcome.create({ data: { marketId: market.id, externalId: o.id, name: o.name, sourceOdds: o.odds, odds, active: o.active } });
              if (changed) await tx.oddsHistory.create({ data: { outcomeId: outcome.id, sourceOdds: o.odds, odds } });
              count++;
            }
          }
          // Markets the bookmaker no longer offers stay visible but suspended.
          await tx.market.updateMany({ where: { eventId: id, id: { notIn: seen.length ? seen : [-1] } }, data: { suspended: true } });
          await tx.event.update({ where: { id }, data: { oddsSyncedAt: now, hasOdds: markets.length > 0 } });
        });
      }
      return count;
    });
  }

  /** Updates live scores (1 request per event). */
  syncScores(eventIds: number[]): Promise<SyncResult> {
    return this.run("scores", async () => {
      let count = 0;
      for (const id of eventIds) {
        const event = await this.db.event.findUnique({ where: { id } });
        if (!event) continue;
        const score = await this.feed.getScore(event.externalId);
        if (!score) continue;
        await this.db.event.update({ where: { id }, data: { scoreHome: score.home, scoreAway: score.away } });
        count++;
      }
      return count;
    });
  }

  /**
   * Results: 1 request for the statuses of the last 48 h (finished/cancelled), then official scores
   * for up to `maxScores` finished events without a score (events with open bets first).
   * Only events Onbet already tracks are updated.
   */
  syncResults(sportSlug: string, maxScores: number): Promise<SyncResult> {
    return this.run(`results:${sportSlug}`, async () => {
      const sport = await this.findSport(sportSlug);
      if (!sport) throw new Error(`unknown sport slug "${sportSlug}"`);
      const to = new Date();
      const from = new Date(to.getTime() - 48 * 3_600_000);
      const events = await this.feed.listEvents({ sportId: sport.externalId, from, to });
      let updated = 0;
      for (const e of events) {
        if (e.status !== "finished" && e.status !== "cancelled" && e.status !== "live") continue;
        const r = await this.db.event.updateMany({ where: { provider: this.provider, externalId: e.id, status: { not: e.status } }, data: { status: e.status as EventStatus } });
        updated += r.count;
      }
      if (maxScores > 0) {
        const withBets = await this.db.betSelection.findMany({ where: { result: "pending" }, distinct: ["eventId"], select: { eventId: true } });
        const candidates = await this.db.event.findMany({
          where: { sportId: sport.id, status: "finished", scoreHome: null },
          orderBy: { startAt: "desc" },
          take: 200,
          select: { id: true },
        });
        const betIds = new Set(withBets.map((s) => s.eventId));
        const ordered = [...candidates.filter((c) => betIds.has(c.id)), ...candidates.filter((c) => !betIds.has(c.id))].slice(0, maxScores);
        const r = await this.syncScoresInner(ordered.map((c) => c.id));
        updated += r;
      }
      return updated;
    });
  }

  private async syncScoresInner(eventIds: number[]): Promise<number> {
    let count = 0;
    for (const id of eventIds) {
      const event = await this.db.event.findUnique({ where: { id } });
      if (!event) continue;
      const score = await this.feed.getScore(event.externalId);
      if (!score) continue;
      await this.db.event.update({ where: { id }, data: { scoreHome: score.home, scoreAway: score.away } });
      count++;
    }
    return count;
  }

  /** True once the feed refused in-play odds (free plans); cleared by setLiveRestricted(false). */
  async liveRestricted(): Promise<boolean> {
    const row = await this.db.setting.findUnique({ where: { key: LIVE_RESTRICTED_KEY } });
    return (row?.value as { restricted?: boolean } | null)?.restricted === true;
  }

  async setLiveRestricted(restricted: boolean) {
    const value = { restricted, at: new Date().toISOString() };
    await this.db.setting.upsert({ where: { key: LIVE_RESTRICTED_KEY }, create: { key: LIVE_RESTRICTED_KEY, value }, update: { value } });
  }

  /** Events worth spending odds requests on: live first (unless the plan has no live access), then the soonest upcoming. */
  async pickOddsTargets(max: number): Promise<number[]> {
    if (max <= 0) return [];
    const visible = { hidden: false, hasOdds: true, league: { enabled: true }, sport: { enabled: true } } satisfies Prisma.EventWhereInput;
    const live = (await this.liveRestricted()) ? [] : await this.db.event.findMany({ where: { ...visible, status: "live" }, orderBy: [{ oddsSyncedAt: { sort: "asc", nulls: "first" } }], take: max, select: { id: true } });
    const rest = max - live.length;
    const upcoming = rest > 0
      ? await this.db.event.findMany({ where: { ...visible, status: "upcoming", startAt: { gte: new Date() } }, orderBy: { startAt: "asc" }, take: rest, select: { id: true } })
      : [];
    return [...live, ...upcoming].map((e) => e.id);
  }

  private findSport(slug: string) {
    return this.db.sport.findUnique({ where: { provider_slug: { provider: this.provider, slug } } });
  }

  private async upsertLeague(e: SportEvent, sportId: number, cache: Map<string, number>): Promise<number> {
    const hit = cache.get(e.leagueId);
    if (hit) return hit;
    const l = await this.db.league.upsert({
      where: { provider_externalId: { provider: this.provider, externalId: e.leagueId } },
      create: { provider: this.provider, externalId: e.leagueId, sportId, name: e.leagueName || `League ${e.leagueId}`, country: e.country },
      update: { name: e.leagueName || undefined, country: e.country },
    });
    cache.set(e.leagueId, l.id);
    return l.id;
  }

  private async upsertTeam(t: SportEvent["home"], cache: Map<string, number>): Promise<number> {
    const hit = cache.get(t.id);
    if (hit) return hit;
    const row = await this.db.team.upsert({
      where: { provider_externalId: { provider: this.provider, externalId: t.id } },
      create: { provider: this.provider, externalId: t.id, name: t.name, shortName: t.shortName, abbr: t.abbr },
      update: { name: t.name, shortName: t.shortName, abbr: t.abbr },
    });
    cache.set(t.id, row.id);
    return row.id;
  }

  private async run(kind: string, fn: () => Promise<number>): Promise<SyncResult> {
    const before = this.requestCount();
    const runRow = await this.db.syncRun.create({ data: { provider: this.feed.name, kind } });
    try {
      const items = await fn();
      const requests = this.requestCount() - before;
      await this.db.syncRun.update({ where: { id: runRow.id }, data: { finishedAt: new Date(), ok: true, itemCount: items, requests } });
      return { kind, items, requests };
    } catch (e) {
      const requests = this.requestCount() - before;
      await this.db.syncRun.update({ where: { id: runRow.id }, data: { finishedAt: new Date(), ok: false, requests, error: String((e as Error)?.message ?? e).slice(0, 2000) } });
      throw e;
    }
  }

  private requestCount(): number {
    return this.feed instanceof OddsPapiProvider ? this.feed.client.requestCount : 0;
  }
}
