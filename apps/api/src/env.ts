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
  production: boolean;
  auth: {
    /** Pepper mixed into OTP hashes. Must be set in production. */
    otpSecret: string;
    /** Return the OTP in the API response (development only). */
    otpDevEcho: boolean;
    sessionDays: number;
  };
  bets: { minStake: number; maxStake: number; maxPayout: number };
  payments: { sandbox: boolean; minDeposit: number; minWithdrawal: number };
  sync: {
    enabled: boolean;
    sports: string[];
    eventsIntervalSec: number;
    oddsIntervalSec: number;
    oddsMaxEvents: number;
    resultsMaxScores: number;
  };
}

export function readConfig(env: Record<string, string | undefined> = process.env): Config {
  const production = env.NODE_ENV === "production";
  const otpSecret = env.OTP_SECRET ?? "";
  if (production && otpSecret.length < 16) throw new Error("OTP_SECRET (>= 16 chars) is required in production");
  return {
    port: num(env.API_PORT, 4000),
    marginPercent: num(env.ODDS_MARGIN_PERCENT, 3),
    staleLiveSeconds: num(env.STALE_LIVE_SECONDS, 90),
    production,
    auth: {
      otpSecret: otpSecret || "dev-only-otp-secret",
      otpDevEcho: !production && env.OTP_DEV_ECHO === "true",
      sessionDays: num(env.SESSION_DAYS, 30),
    },
    bets: {
      minStake: num(env.BET_MIN_STAKE, 10_000),
      maxStake: num(env.BET_MAX_STAKE, 50_000_000),
      maxPayout: num(env.BET_MAX_PAYOUT, 1_000_000_000),
    },
    payments: {
      // The sandbox gateway credits wallets without real money: never in production.
      sandbox: !production && env.PAYMENT_SANDBOX !== "false",
      minDeposit: num(env.MIN_DEPOSIT, 50_000),
      minWithdrawal: num(env.MIN_WITHDRAWAL, 100_000),
    },
    sync: {
      enabled: env.SYNC_WORKER_ENABLED === "true",
      sports: (env.SYNC_SPORTS ?? "soccer").split(",").map((s) => s.trim()).filter(Boolean),
      eventsIntervalSec: num(env.SYNC_EVENTS_INTERVAL_SEC, 900),
      oddsIntervalSec: num(env.SYNC_ODDS_INTERVAL_SEC, 120),
      oddsMaxEvents: num(env.SYNC_ODDS_MAX_EVENTS, 3),
      resultsMaxScores: num(env.SYNC_RESULTS_MAX_SCORES, 3),
    },
  };
}
