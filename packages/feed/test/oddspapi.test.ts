import { test } from "node:test";
import assert from "node:assert/strict";
import { OddsPapiClient, OddsPapiProvider, QuotaExceededError, mapOdds, mapScores, mapSettlements } from "../src/index.ts";

type Call = { url: URL };
function fakeFetch(responses: Array<{ status: number; body: unknown }>, calls: Call[]): typeof fetch {
  return (async (input: string | URL | Request) => {
    calls.push({ url: new URL(String(input)) });
    const r = responses.shift();
    if (!r) throw new Error("unexpected extra request");
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}
const noSleep = async () => {};

const MARKET_DEFS = [
  { marketId: 101, marketName: "Full Time Result", marketType: "1x2", handicap: 0, period: "fulltime", playerProp: false, outcomes: [{ outcomeId: 101, outcomeName: "1" }, { outcomeId: 102, outcomeName: "X" }, { outcomeId: 103, outcomeName: "2" }] },
  { marketId: 104, marketName: "Both Teams To Score", marketType: "yesno", playerProp: false, outcomes: [{ outcomeId: 104, outcomeName: "Yes" }, { outcomeId: 105, outcomeName: "No" }] },
  { marketId: 9000, marketName: "Player Shots", playerProp: true, outcomes: [{ outcomeId: 9000, outcomeName: "Over" }] },
];
const defsMap = new Map(MARKET_DEFS.map((m) => [String(m.marketId), m]));

const ODDS = {
  fixtureId: "id1", participant1Id: 1, participant2Id: 2, sportId: 10, tournamentId: 7, statusId: 1, startTime: "2026-11-26T19:00:00Z", participant1Name: "Real Madrid", participant2Name: "Manchester United",
  bookmakerOdds: {
    "1xbet": {
      bookmakerIsActive: true,
      suspended: false,
      markets: {
        "101": { marketActive: true, outcomes: { "101": { players: { "0": { active: true, price: 1.85 } } }, "102": { players: { "0": { active: true, price: 3.6 } } }, "103": { players: { "0": { active: false, price: 4.2 } } } } },
        "104": { marketActive: false, outcomes: { "104": { players: { "0": { active: true, price: 1.55 } } }, "105": { players: { "0": { active: true, price: 2.35 } } } } },
        "9000": { marketActive: true, outcomes: { "9000": { players: { "55": { active: true, price: 1.9 } } } } },
      },
    },
  },
};

test("mapOdds normalizes 1xbet markets, names, suspension; skips player props", () => {
  const markets = mapOdds(ODDS, "1xbet", defsMap);
  assert.equal(markets.length, 2);
  const m1 = markets.find((m) => m.id === "101")!;
  assert.equal(m1.name, "Full Time Result");
  assert.equal(m1.type, "1x2");
  assert.equal(m1.suspended, false);
  assert.deepEqual(m1.outcomes.map((o) => [o.name, o.odds, o.active]), [["1", 1.85, true], ["X", 3.6, true], ["2", 4.2, false]]);
  assert.equal(markets.find((m) => m.id === "104")!.suspended, true);
});

test("mapOdds returns [] when the bookmaker has no odds or is inactive", () => {
  assert.deepEqual(mapOdds({ ...ODDS, bookmakerOdds: {} }, "1xbet", defsMap), []);
  assert.deepEqual(mapOdds({ ...ODDS, bookmakerOdds: { "1xbet": { bookmakerIsActive: false } } }, "1xbet", defsMap), []);
});

test("mapScores and mapSettlements", () => {
  const s = mapScores({ fixtureId: "id1", scores: { "1": { participant1Score: 0, participant2Score: 1 }, "0": { participant1Score: 2, participant2Score: 1, updatedAt: "2026-11-26T20:30:00Z" } } });
  assert.equal(s!.home, 2);
  assert.equal(s!.away, 1);
  assert.deepEqual(s!.periods.map((p) => p.period), ["0", "1"]);
  assert.equal(mapScores({ fixtureId: "id1", scores: {} }), null);
  // live v4 payload shape (captured 2026-11-26)
  const live = mapScores({ fixtureId: "id2", scores: { periods: {
    fulltime: { participant1Score: 1, participant2Score: 2, updatedAt: "2026-11-26T12:02:09.924133+00:00" },
    p1: { participant1Score: 1, participant2Score: 1, updatedAt: "2026-11-26T12:02:09.924133+00:00" },
    p2: { participant1Score: 0, participant2Score: 1, updatedAt: "2026-11-26T12:02:09.924133+00:00" },
  } } } as never);
  assert.deepEqual([live!.home, live!.away], [1, 2]);
  assert.deepEqual(live!.periods.map((p) => p.period), ["fulltime", "p1", "p2"]);
  const partial = mapScores({ fixtureId: "id3", scores: { periods: { p1: { participant1Score: 1, participant2Score: 0 }, p2: { participant1Score: 2, participant2Score: 0 } } } } as never);
  assert.deepEqual([partial!.home, partial!.away], [3, 0], "sum of periods when no total");
  assert.equal(mapScores({ fixtureId: "id4", scores: { periods: {} } } as never), null);

  const st = mapSettlements({ fixtureId: "id1", markets: { "101": { outcomes: { "101": { players: { "0": { result: "WIN" } } }, "102": { players: { "0": { result: "HALFLOSS" } } } } } } });
  assert.deepEqual(st, [
    { marketId: "101", outcomeId: "101", result: "win" },
    { marketId: "101", outcomeId: "102", result: "half_lose" },
  ]);
});

test("provider.listEvents sends bookmaker filter and a bounded window for sport-only queries", async () => {
  const calls: Call[] = [];
  const p = new OddsPapiProvider({ apiKey: "k", fetch: fakeFetch([{ status: 200, body: [ODDS] }], calls), sleep: noSleep });
  const events = await p.listEvents({ sportId: "10", withOdds: true, status: "live" });
  const u = calls[0]!.url;
  assert.equal(u.pathname, "/v4/fixtures");
  assert.equal(u.searchParams.get("apiKey"), "k");
  assert.equal(u.searchParams.get("bookmakers"), "1xbet");
  assert.equal(u.searchParams.get("hasOdds"), "true");
  assert.equal(u.searchParams.get("statusId"), "1");
  const days = (Date.parse(u.searchParams.get("to")!) - Date.parse(u.searchParams.get("from")!)) / 86_400_000;
  assert.ok(days > 0 && days < 10);
  assert.equal(events[0]!.status, "live");
  assert.equal(events[0]!.home.name, "Real Madrid");
});

test("provider.getMarkets caches market definitions across calls", async () => {
  const calls: Call[] = [];
  const p = new OddsPapiProvider({
    apiKey: "k",
    sleep: noSleep,
    fetch: (async (input: string | URL | Request) => {
      const url = new URL(String(input));
      calls.push({ url });
      const body = url.pathname.endsWith("/markets") ? MARKET_DEFS : ODDS;
      return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof fetch,
  });
  await p.getMarkets("id1");
  await p.getMarkets("id1");
  assert.equal(calls.filter((c) => c.url.pathname.endsWith("/markets")).length, 1);
  assert.equal(calls.filter((c) => c.url.pathname.endsWith("/odds")).length, 2);
});

test("getScore / getSettlements return empty on 404", async () => {
  const calls: Call[] = [];
  const nf = { status: 404, body: { error: { code: "NOT_FOUND", message: "no scores yet" } } };
  const p = new OddsPapiProvider({ apiKey: "k", fetch: fakeFetch([nf, nf], calls), sleep: noSleep });
  assert.equal(await p.getScore("id1"), null);
  assert.deepEqual(await p.getSettlements("id1"), []);
});

test("client retries RATE_LIMITED using retryMs, and fails fast on quota exhaustion", async () => {
  const calls: Call[] = [];
  const slept: number[] = [];
  const c = new OddsPapiClient({
    apiKey: "k",
    sleep: async (ms) => void slept.push(ms),
    fetch: fakeFetch(
      [
        { status: 429, body: { error: { code: "RATE_LIMITED", retryMs: 420 } } },
        { status: 200, body: [{ sportId: 10 }] },
        { status: 429, body: { error: { code: "REQUEST_LIMIT_EXCEEDED", message: "quota" } } },
      ],
      calls,
    ),
  });
  assert.deepEqual(await c.get("sports"), [{ sportId: 10 }]);
  assert.ok(slept.includes(420));
  await assert.rejects(() => c.get("markets"), QuotaExceededError);
  assert.equal(c.requestCount, 3);
});

test("client paces calls to the same endpoint", async () => {
  let clock = 1000;
  const slept: number[] = [];
  const c = new OddsPapiClient({
    apiKey: "k",
    now: () => clock,
    sleep: async (ms) => {
      slept.push(ms);
      clock += ms;
    },
    fetch: fakeFetch([{ status: 200, body: [] }, { status: 200, body: [] }], []),
  });
  await c.get("fixtures");
  clock += 500;
  await c.get("fixtures");
  assert.deepEqual(slept, [1500]); // fixtures interval is 2000 ms
});
