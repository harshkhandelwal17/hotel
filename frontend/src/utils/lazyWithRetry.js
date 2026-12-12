import { lazy } from 'react';

const RELOAD_STORAGE_KEY = 'nx_chunk_reload_at';
const RELOAD_COOLDOWN_MS = 15000;

export function isChunkLoadError(error) {
  if (!error) return false;
  const name = String(error.name || '');
  const msg = String(error.message || error || '');
  return (
    name === 'ChunkLoadError' ||
    /ChunkLoadError/i.test(msg) ||
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg) ||
    /Unable to preload CSS/i.test(msg)
  );
}

/**
 * After a new frontend deploy, existing browser tabs may hold stale chunk URLs.
 * Trigger at most ONE hard reload within RELOAD_COOLDOWN_MS to pull fresh assets.
 */
export function triggerChunkReloadOnce() {
  if (typeof window === 'undefined') return false;
  try {
    const last = Number(sessionStorage.getItem(RELOAD_STORAGE_KEY) || 0);
    if (Date.now() - last > RELOAD_COOLDOWN_MS) {
      sessionStorage.setItem(RELOAD_STORAGE_KEY, String(Date.now()));
      window.location.reload();
      return true;
    }
  } catch (_) {}
  return false;
}

/**
 * Wraps React.lazy with an immediate network retry + post-deploy auto-reload fallback
 * so stale chunk hashes never trap users on a blank white screen.
 */
export function lazyWithRetry(importer) {
  return lazy(async () => {
    try {
      const mod = await importer();
      return mod;
    } catch (firstErr) {
      if (isChunkLoadError(firstErr)) {
        // Quick transient retry (helps flaky mobile Wi-Fi)
        try {
          await new Promise((r) => setTimeout(r, 350));
          return await importer();
        } catch (secondErr) {
          if (isChunkLoadError(secondErr)) {
            triggerChunkReloadOnce();
          }
          throw secondErr;
        }
      }
      throw firstErr;
    }
  });
}
