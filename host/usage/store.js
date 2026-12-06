// The usage figures one Mac keeps: the cache file and one refresh pass at a time. The CLI and the
// phone service (`usage.cached` / `usage.read`, host/phones.js) both read through it.
// DESIGN.md「用量（wayne-usage）」「手机上的用量（2026-12-06）」
import { loadCache, machineIo, saveCache } from './io.js';
import { PROVIDERS, refresh, report } from './report.js';

export function usageStore(dataDir, io = machineIo(dataDir), providers = PROVIDERS) {
  let running = null;
  return {
    /** The last figures as of now, without asking anyone. */
    async cached() {
      return report(await loadCache(dataDir), io.now(), providers);
    },
    /**
     * Ask every provider that is due, save, and report. Callers that arrive while a pass runs get
     * that pass: two phones and a pull-to-refresh do not start three `agy` runs.
     */
    read() {
      running ??= (async () => {
        try {
          const cache = await refresh(io, await loadCache(dataDir), providers);
          await saveCache(dataDir, cache);
          return report(cache, io.now(), providers);
        } finally {
          running = null;
        }
      })();
      return running;
    },
  };
}
