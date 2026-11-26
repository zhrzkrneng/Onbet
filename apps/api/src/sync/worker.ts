import type { Config } from "../env.js";
import type { SyncService } from "./sync.service.js";

type Log = { info: (msg: string) => void; error: (msg: string) => void };

/** One full cycle: events for each configured sport, then odds + scores for the top events. */
export async function runSyncCycle(sync: SyncService, cfg: Config["sync"], log: Log, withEvents = true) {
  if (withEvents) {
    for (const sport of cfg.sports) {
      const r = await sync.syncEvents(sport);
      log.info(`sync events:${sport} items=${r.items} requests=${r.requests}`);
      const res = await sync.syncResults(sport, cfg.resultsMaxScores);
      log.info(`sync results:${sport} updated=${res.items} requests=${res.requests}`);
    }
  }
  const targets = await sync.pickOddsTargets(cfg.oddsMaxEvents);
  const odds = await sync.syncOdds(targets);
  log.info(`sync odds events=${targets.length} outcomes=${odds.items} requests=${odds.requests}`);
}

/**
 * Background scheduler. Events refresh every eventsIntervalSec, odds every oddsIntervalSec.
 * Errors are logged and never crash the API. Returns a stop function.
 */
export function startSyncWorker(sync: SyncService, cfg: Config["sync"], log: Log): () => void {
  let busy = false;
  let lastEvents = 0;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const now = Date.now();
      const withEvents = now - lastEvents >= cfg.eventsIntervalSec * 1000;
      await runSyncCycle(sync, cfg, log, withEvents);
      if (withEvents) lastEvents = now;
    } catch (e) {
      log.error(`sync cycle failed: ${(e as Error).message}`);
    } finally {
      busy = false;
    }
  };
  void tick();
  const timer = setInterval(tick, cfg.oddsIntervalSec * 1000);
  return () => clearInterval(timer);
}
