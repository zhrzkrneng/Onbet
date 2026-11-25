/**
 * Smoke test for the feed. Uses the mock provider unless ODDSPAPI_API_KEY is set in .env.
 * Live run costs about 4 OddsPapi requests (sports, fixtures, odds, markets).
 *   npm run feed:smoke
 */
import { existsSync, readFileSync } from "node:fs";
import { applyMarginToMarkets, createProviderFromEnv, OddsPapiProvider, overround } from "./index.js";

// Minimal .env loader (repo root), so it works on any Node >= 20. Existing env vars win.
const envPath = new URL("../../../.env", import.meta.url);
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
  }
}

const margin = Number(process.env.ODDS_MARGIN_PERCENT ?? 3);
const provider = createProviderFromEnv();
console.log(`provider: ${provider.name}`);

const sports = await provider.listSports();
console.log(`sports: ${sports.slice(0, 6).map((s) => `${s.name}(${s.id})`).join(", ")}`);

const soccer = sports.find((s) => s.slug === "soccer") ?? sports[0];
if (!soccer) throw new Error("no sports returned");

const events = await provider.listEvents({ sportId: soccer.id, withOdds: true });
console.log(`${soccer.name} events with odds (next 48h + live): ${events.length}`);
for (const e of events.slice(0, 5)) {
  console.log(`  [${e.status}] ${e.startAt.toISOString()}  ${e.home.name} - ${e.away.name}  (${e.leagueName})`);
}

const first = events.find((e) => e.status === "live") ?? events.find((e) => e.status === "upcoming");
if (first) {
  const markets = await provider.getMarkets(first.id);
  // 101 = Full Time Result (1X2) in OddsPapi's global market ids.
  const main = markets.find((m) => m.id === "101") ?? markets.find((m) => m.type === "1x2") ?? markets[0];
  console.log(`markets for ${first.home.name} - ${first.away.name}: ${markets.length}`);
  if (main) {
    const [ours] = applyMarginToMarkets([main], margin);
    const fmt = (m: typeof main) => m.outcomes.map((o) => `${o.name}=${o.odds}`).join("  ");
    console.log(`  ${main.name}  source: ${fmt(main)}  (overround ${overround(main).toFixed(1)}%)`);
    console.log(`  ${main.name}  onbet:  ${fmt(ours!)}  (overround ${overround(ours!).toFixed(1)}%, margin +${margin}%)`);
  }
}

if (provider instanceof OddsPapiProvider) {
  console.log(`OddsPapi requests used by this run: ${provider.client.requestCount}`);
}
