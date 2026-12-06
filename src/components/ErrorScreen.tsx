"use client";

import { useEffect, useState } from "react";
import { queueErrorReport } from "./errorQueue";
import { isConnectionError, isStaleVersionError, shouldAutoReload } from "@/lib/staleVersion";

const KEY = "hq.autoReloadAt";

/** Shown when a page hits an error. Out-of-date pages (after an update) reload themselves once. */
export default function ErrorScreen({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // Decided once when the screen appears: an out-of-date page reloads itself, at most once a minute.
  const [reloading] = useState(() => {
    if (!isStaleVersionError(error)) return false;
    let last: number | null = null;
    try { const v = sessionStorage.getItem(KEY); last = v ? Number(v) : null; } catch { /* private mode */ }
    return shouldAutoReload(Date.now(), last);
  });

  useEffect(() => { queueErrorReport(error, reloading); }, [error, reloading]); // Admin → Problems

  useEffect(() => {
    if (!reloading) return;
    try { sessionStorage.setItem(KEY, String(Date.now())); } catch { /* ignore */ }
    window.location.reload();
  }, [reloading]);

  return (
    <div className="mx-auto max-w-md px-4 py-16 text-center">
      <h1 className="text-xl font-bold">{reloading ? (isConnectionError(error) ? "Reconnecting…" : "HQ was just updated") : "This page hit a snag"}</h1>
      <p className="mt-2 text-sm opacity-75">
        {reloading ? (isConnectionError(error) ? "The connection dropped for a moment. Loading the page again…" : "Loading the newest version…") : "Reload to try again. If it keeps happening, tell Luke. HQ has already sent him the details."}
      </p>
      {!reloading && (
        <div className="mt-5 flex justify-center gap-2">
          <button type="button" className="rounded-lg bg-[#5c5f45] px-4 py-1.5 font-semibold text-white" onClick={() => window.location.reload()}>Reload</button>
          <button type="button" className="rounded-lg border px-4 py-1.5 font-semibold" onClick={() => reset()}>Try again</button>
        </div>
      )}
      {!reloading && (error.digest || error.message) && (
        <p className="mt-6 break-words text-xs opacity-60">Error code: {error.digest ?? "none"}{error.message && !error.digest ? ` · ${error.message.slice(0, 160)}` : ""}</p>
      )}
    </div>
  );
}
