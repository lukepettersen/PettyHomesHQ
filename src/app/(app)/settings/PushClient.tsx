"use client";

import { useEffect, useState, useTransition } from "react";
import { MAX_TIMES, PUSH_KINDS, PUSH_TIMES, clock, type PushPrefs } from "@/lib/push";
import { addPushDevice, pushKeyAction, removePushDevice, savePushSettings, testPush } from "./actions";

type Device = { id: string; endpoint: string; label: string };
type Here = "checking" | "unsupported" | "needsHomeScreen" | "blocked" | "off" | "on";

function keyBytes(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** My settings → Phone notifications (owner request 2026-12-15; SPEC.md §6.6b): turn them on for this phone or computer,
 *  pick what comes through, and when the daily "tasks not done" reminders come. */
export function PushClient({ initial, devices: initialDevices, forId, who }: { initial: PushPrefs; devices: Device[]; forId?: string; who?: string | null }) {
  const [v, setV] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [devices, setDevices] = useState(initialDevices);
  const [here, setHere] = useState<Here>("checking");
  const [hereEndpoint, setHereEndpoint] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (forId) return;
    (async () => {
      const ios = /iPhone|iPad/.test(navigator.userAgent);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) { setHere(ios && !standalone ? "needsHomeScreen" : "unsupported"); return; }
      if (Notification.permission === "denied") { setHere("blocked"); return; }
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      if (sub && initialDevices.some((d) => d.endpoint === sub.endpoint)) { setHereEndpoint(sub.endpoint); setHere("on"); } else setHere("off");
    })().catch(() => setHere("unsupported"));
  }, [forId, initialDevices]);

  const turnOn = async () => {
    setError(""); setMsg(""); setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setHere(perm === "denied" ? "blocked" : "off"); return; }
      const k = await pushKeyAction();
      if (!k.ok) { setError(k.error); return; }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      // Never leave the button stuck on "Turning on…" if the push service doesn't answer.
      const giveUp = new Promise<never>((_, no) => setTimeout(() => no(new Error("timeout")), 20000));
      const sub = (await reg.pushManager.getSubscription()) ?? (await Promise.race([reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(k.data!) }), giveUp]));
      const r = await addPushDevice(sub.toJSON(), navigator.userAgent);
      if (!r.ok) { setError(r.error); return; }
      setDevices(r.data!); setHereEndpoint(sub.endpoint); setHere("on"); setMsg("On for this device. Press Send a test to check.");
    } catch { setError("This device couldn't turn notifications on. Try again, or open HQ from its Home Screen icon."); }
    finally { setBusy(false); }
  };
  const remove = async (d: Device) => {
    setError(""); setMsg(""); setBusy(true);
    const r = await removePushDevice(d.id);
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setDevices(r.data!);
    if (d.endpoint === hereEndpoint) {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      await (await reg?.pushManager.getSubscription())?.unsubscribe().catch(() => null);
      setHere("off"); setHereEndpoint("");
    }
  };
  const test = async () => {
    setError(""); setMsg(""); setBusy(true);
    const r = await testPush();
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setMsg(`Sent to ${r.data} device${r.data === 1 ? "" : "s"}. It can take a few seconds.`);
  };

  const dirty = JSON.stringify(v) !== JSON.stringify(saved);
  const save = () => start(async () => {
    setError("");
    const r = await savePushSettings(v, forId);
    if (!r.ok) { setError(r.error); return; }
    setSaved(r.data!); setV(r.data!); setMsg("Saved.");
  });
  const setTime = (i: number, t: string) => setV({ ...v, taskTimes: [...v.taskTimes.slice(0, i), t, ...v.taskTimes.slice(i + 1)] });
  const nextTime = PUSH_TIMES.find((t) => t >= "09:00" && !v.taskTimes.includes(t)) ?? PUSH_TIMES[0];

  return (
    <section className="card mt-4 p-5" aria-labelledby="push-h">
      <h2 id="push-h" className="font-bold">Phone notifications</h2>
      <p className="mt-1 text-sm muted">Notifications on {who ? `${who}'s` : "your"} phone&apos;s lock screen (or computer), even when HQ is closed.</p>

      {!forId && (
        <div className="mt-3 rounded-lg bg-sunken p-3 text-sm">
          {here === "checking" && <p className="muted">Checking this device…</p>}
          {here === "needsHomeScreen" && <p><b>On iPhone, add HQ to your Home Screen first:</b> in Safari tap Share → Add to Home Screen. Then open HQ from that icon, come back to ⚙ My settings, and turn notifications on here.</p>}
          {here === "unsupported" && <p>This browser can&apos;t get notifications. On iPhone, open HQ from its Home Screen icon.</p>}
          {here === "blocked" && <p>Notifications are blocked for HQ on this device. On iPhone: Settings → Notifications → HQ → Allow Notifications. On a computer: click the lock by the web address and allow notifications. Then reload this page.</p>}
          {here === "off" && <div className="flex flex-wrap items-center justify-between gap-2"><span>Off on this device.</span><button type="button" className="btn btn-primary" disabled={busy} onClick={turnOn}>{busy ? "Turning on…" : "Turn on for this device"}</button></div>}
          {here === "on" && <div className="flex flex-wrap items-center justify-between gap-2"><span>✓ On for this device.</span><button type="button" className="btn" disabled={busy} onClick={test}>Send a test</button></div>}
          {devices.length > 0 && (
            <ul className="mt-2 border-t border-misty pt-2">
              {devices.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 py-1">
                  <span>{d.label || "Device"}{d.endpoint === hereEndpoint && <span className="muted"> (this one)</span>}</span>
                  <button type="button" className="btn px-2 py-0.5 text-xs" disabled={busy} onClick={() => remove(d)}>Turn off</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <h3 className="mt-4 font-semibold">Tasks not done</h3>
      <p className="text-sm muted">A reminder listing your open tasks due today or earlier. Nothing comes if they&apos;re all done.</p>
      <ul className="mt-2 flex flex-col gap-2">
        {v.taskTimes.map((t, i) => (
          <li key={i} className="flex items-center gap-2">
            <select className="input w-auto py-1" aria-label={`Reminder ${i + 1} time`} value={t} onChange={(e) => setTime(i, e.target.value)}>
              {PUSH_TIMES.map((x) => <option key={x} value={x} disabled={x !== t && v.taskTimes.includes(x)}>{clock(x)}</option>)}
            </select>
            <button type="button" className="btn px-2 py-0.5 text-xs" onClick={() => setV({ ...v, taskTimes: v.taskTimes.filter((_, j) => j !== i) })}>Remove</button>
          </li>
        ))}
        {!v.taskTimes.length && <li className="text-sm muted">No reminders.</li>}
      </ul>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        {v.taskTimes.length < MAX_TIMES && <button type="button" className="btn" onClick={() => setV({ ...v, taskTimes: [...v.taskTimes, nextTime].sort() })}>+ Add a time</button>}
        <label className="flex items-center gap-2 text-sm">Days
          <select className="input w-auto py-1" value={v.days} onChange={(e) => setV({ ...v, days: e.target.value === "weekdays" ? "weekdays" : "every" })}>
            <option value="every">Every day</option><option value="weekdays">Weekdays only</option>
          </select>
        </label>
      </div>

      <h3 className="mt-4 font-semibold">Also send</h3>
      <ul className="mt-1 divide-y divide-misty">
        {PUSH_KINDS.map((k) => (
          <li key={k.key}>
            <label className="flex cursor-pointer items-center justify-between gap-3 py-2">
              <span className="min-w-0 flex-1"><span className="font-semibold">{k.label}</span><span className="block text-xs muted">{k.hint}</span></span>
              <input type="checkbox" className="h-5 w-5 shrink-0" checked={v.kinds[k.key]} onChange={(e) => { setMsg(""); setV({ ...v, kinds: { ...v.kinds, [k.key]: e.target.checked } }); }} />
            </label>
          </li>
        ))}
      </ul>

      {error && <p role="alert" className="mt-3 text-sm text-bad">{error}</p>}
      {msg && <p role="status" className="mt-3 text-sm text-accent">{msg}</p>}
      <div className="mt-4 flex justify-end gap-2 border-t border-misty pt-3">
        <button type="button" className="btn" disabled={!dirty || pending} onClick={() => { setV(saved); setMsg(""); }}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={!dirty || pending} onClick={save}>{pending ? "Saving…" : "Save"}</button>
      </div>
    </section>
  );
}
