"use client";

// Error reports wait in this browser until they reach HQ (Admin → Problems). A dropped connection can't be reported
// right away, so it's sent on the next page load.
const KEY = "hq.errorReports";
type Pending = { at: number; page: string; name?: string; message?: string; digest?: string; online?: boolean; autoReloaded?: boolean };

const read = (): Pending[] => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
const write = (list: Pending[]) => { try { localStorage.setItem(KEY, JSON.stringify(list.slice(-10))); } catch { /* storage blocked */ } };

export function queueErrorReport(error: Error & { digest?: string }, autoReloaded: boolean) {
  write([...read(), {
    at: Date.now(), page: location.pathname, name: error.name?.slice(0, 80), message: error.message?.slice(0, 1000),
    digest: error.digest, online: typeof navigator !== "undefined" ? navigator.onLine : undefined, autoReloaded,
  }]);
  void flushErrorReports();
}

let sending = false;
export async function flushErrorReports() {
  const list = read();
  if (!list.length || sending) return;
  sending = true;
  try {
    const res = await fetch("/api/error-reports", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(list), keepalive: true });
    if (res.ok || res.status === 400) write(read().filter((p) => !list.some((s) => s.at === p.at && s.page === p.page)));
  } catch { /* still offline: try on the next page load */ } finally { sending = false; }
}
