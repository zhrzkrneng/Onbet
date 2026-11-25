import { existsSync, readFileSync } from "node:fs";

/** Loads the repo-root .env into process.env (existing variables win). Works on any Node >= 20. */
export function loadRootEnv(): void {
  const envPath = new URL("../../../.env", import.meta.url);
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
  }
}

const num = (v: string | undefined, d: number) => (v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : d);

export interface Config {
  port: number;
  marginPercent: number;
  staleLiveSeconds: number;
  sync: {
    enabled: boolean;
    sports: string[];
    eventsIntervalSec: number;
    oddsIntervalSec: number;
    oddsMaxEvents: number;
  };
}

export function readConfig(env: Record<string, string | undefined> = process.env): Config {
  return {
    port: num(env.API_PORT, 4000),
    marginPercent: num(env.ODDS_MARGIN_PERCENT, 3),
    staleLiveSeconds: num(env.STALE_LIVE_SECONDS, 90),
    sync: {
      enabled: env.SYNC_WORKER_ENABLED === "true",
      sports: (env.SYNC_SPORTS ?? "soccer").split(",").map((s) => s.trim()).filter(Boolean),
      eventsIntervalSec: num(env.SYNC_EVENTS_INTERVAL_SEC, 900),
      oddsIntervalSec: num(env.SYNC_ODDS_INTERVAL_SEC, 120),
      oddsMaxEvents: num(env.SYNC_ODDS_MAX_EVENTS, 3),
    },
  };
}
