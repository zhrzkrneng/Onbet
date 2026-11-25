import { MockProvider } from "./mock/provider.js";
import { OddsPapiProvider } from "./oddspapi/provider.js";
import type { OddsProvider } from "./provider.js";

/** OddsPapi (1xbet) when ODDSPAPI_API_KEY is set, otherwise the mock provider. */
export function createProviderFromEnv(env: Record<string, string | undefined> = process.env): OddsProvider {
  const apiKey = env.ODDSPAPI_API_KEY?.trim();
  if (!apiKey) return new MockProvider();
  return new OddsPapiProvider({ apiKey, bookmaker: env.ODDS_BOOKMAKER?.trim() || "1xbet" });
}
