import type { RawError } from "./raw.js";

export const ODDSPAPI_BASE_URL = "https://api.oddspapi.io/v4";

/** Minimum wait between calls per endpoint (ms), from the OddsPapi v4 docs. */
export const ENDPOINT_INTERVAL_MS: Record<string, number> = {
  odds: 500,
  fixture: 500,
  "odds-by-tournaments": 1000,
  scores: 1000,
  sports: 1000,
  tournaments: 1000,
  bookmakers: 1000,
  markets: 1000,
  participants: 1000,
  account: 1000,
  fixtures: 2000,
  settlements: 2000,
};

export class OddsPapiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "OddsPapiError";
  }
}

/** Monthly request quota is used up; waiting does not help until the plan resets. */
export class QuotaExceededError extends OddsPapiError {
  constructor(message: string) {
    super(message, 429, "REQUEST_LIMIT_EXCEEDED");
    this.name = "QuotaExceededError";
  }
}

export interface OddsPapiClientOptions {
  apiKey: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Retries after a RATE_LIMITED response. */
  maxRetries?: number;
}

type Params = Record<string, string | number | boolean | undefined>;

/** Thin HTTP client: API key, per-endpoint pacing, rate-limit retry, typed errors. */
export class OddsPapiClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly maxRetries: number;
  private readonly lastCall = new Map<string, number>();
  /** Requests sent in this process (each counts against the monthly quota). */
  requestCount = 0;

  constructor(opts: OddsPapiClientOptions) {
    if (!opts.apiKey) throw new Error("OddsPapi apiKey is required (set ODDSPAPI_API_KEY)");
    this.apiKey = opts.apiKey;
    this.baseUrl = (opts.baseUrl ?? ODDSPAPI_BASE_URL).replace(/\/$/, "");
    this.fetchFn = opts.fetch ?? globalThis.fetch.bind(globalThis);
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = opts.now ?? Date.now;
    this.maxRetries = opts.maxRetries ?? 3;
  }

  async get<T>(endpoint: string, params: Params = {}): Promise<T> {
    const url = new URL(`${this.baseUrl}/${endpoint}`);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }
    url.searchParams.set("apiKey", this.apiKey);

    for (let attempt = 0; ; attempt++) {
      await this.pace(endpoint);
      this.requestCount++;
      const res = await this.fetchFn(url, { headers: { accept: "application/json" } });
      if (res.ok) return (await res.json()) as T;

      const body = (await res.json().catch(() => ({}))) as RawError;
      const code = body.error?.code;
      const msg = body.error?.message ?? `OddsPapi ${endpoint} failed with HTTP ${res.status}`;
      if (code === "REQUEST_LIMIT_EXCEEDED") throw new QuotaExceededError(msg);
      if (res.status === 429 && code === "RATE_LIMITED" && attempt < this.maxRetries) {
        await this.sleep(body.error?.retryMs ?? ENDPOINT_INTERVAL_MS[endpoint] ?? 1000);
        continue;
      }
      throw new OddsPapiError(msg, res.status, code);
    }
  }

  private async pace(endpoint: string): Promise<void> {
    const interval = ENDPOINT_INTERVAL_MS[endpoint] ?? 1000;
    const last = this.lastCall.get(endpoint);
    if (last !== undefined) {
      const wait = last + interval - this.now();
      if (wait > 0) await this.sleep(wait);
    }
    this.lastCall.set(endpoint, this.now());
  }
}
