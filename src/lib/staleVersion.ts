// After an update is deployed, a tab that stayed open still runs the old page code.
// Its next click can then ask the server for files or actions that no longer exist.
// These errors mean "the page is out of date", not that anything is broken; a reload fixes them.
const STALE = [
  /ChunkLoadError/i,
  /Loading (CSS )?chunk [\w-]+ failed/i,
  /Failed to fetch dynamically imported module/i,
  /Importing a module script failed/i,
  /Failed to find Server Action/i,
  /Server Action .* was not found/i,
  /An unexpected response was received from the server/i,
  /Failed to fetch/i,
  /Load failed/i,
  /NetworkError when attempting to fetch/i,
  // Chrome's message when the connection drops halfway through loading a page (phone signal, Wi-Fi switch, server restart).
  /^network error$/i,
];

export function isStaleVersionError(e: { name?: string; message?: string } | null | undefined): boolean {
  if (!e) return false;
  const texts = [`${e.name ?? ""} ${e.message ?? ""}`, (e.message ?? "").trim()];
  return STALE.some((r) => texts.some((t) => r.test(t)));
}

/** Reload at most once a minute, so a real outage can't loop forever. */
export function shouldAutoReload(now: number, lastReload: number | null): boolean {
  return lastReload === null || now - lastReload > 60_000;
}

/** A dropped connection rather than an out-of-date page; shown as "Reconnecting…". */
export function isConnectionError(e: { message?: string } | null | undefined): boolean {
  return /^(network error|failed to fetch|load failed)$/i.test((e?.message ?? "").trim()) || /NetworkError when attempting/i.test(e?.message ?? "");
}
