import { test } from "node:test";
import assert from "node:assert/strict";
import { MockProvider, createProviderFromEnv, OddsPapiProvider } from "../src/index.ts";

test("mock provider serves live/upcoming events, markets and settlements", async () => {
  const p = new MockProvider(new Date("2026-11-26T18:00:00Z"));
  const live = await p.listEvents({ sportId: "10", status: "live" });
  assert.equal(live.length, 2);
  const markets = await p.getMarkets(live[0]!.id);
  assert.ok(markets.some((m) => m.type === "1x2"));
  const finished = await p.listEvents({ status: "finished" });
  assert.equal((await p.getSettlements(finished[0]!.id)).length, 3);
  const leagues = await p.listLeagues("10");
  assert.ok(leagues.find((l) => l.id === "7")!.liveCount === 1);
});

test("factory picks OddsPapi only when an API key is set", () => {
  assert.equal(createProviderFromEnv({}).name, "mock");
  const p = createProviderFromEnv({ ODDSPAPI_API_KEY: "abc" });
  assert.ok(p instanceof OddsPapiProvider);
  assert.equal(p.name, "oddspapi:1xbet");
});
