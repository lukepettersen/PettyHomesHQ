"use client";

import { LeadStages } from "./LeadStages";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { DoneRow, ListRow, TaskRow, TeamMember, TouchRow } from "@/server/tasks";
import { diffDays, formatTime, longIso, parseQuickAdd, PRIORITIES, repeatLabel, VIEW_COOKIE, WHO_COOKIE } from "@/lib/tasks";
import { completeDateTask, completeTask, createList, deleteList, logTouch, quickAddTask, spreadTouches, unspreadTouches, renameList, reopenTask, setListOnToday } from "./actions";
import { ArrangeLists } from "./ArrangeLists";
import { PrintLabels } from "./PrintLabels";
import { TaskDetail } from "./TaskDetail";
import { RepeatPicker } from "./RepeatPicker";
import { PersonLink, TaskLine, Toast } from "./parts";
import { saveTrail } from "@/components/TaskTrail";

type Props = { returnAddress: string; today: string; team: TeamMember[]; lists: ListRow[]; tasks: TaskRow[]; doneToday: DoneRow[]; touches: TouchRow[]; stages: string[]; leadStages: string[]; waiting: { touch: number; leads: number }; spreadable: { touch: number; leads: number }; weekend: boolean; meId: string; initialView: string; initialWho: string; initialTask: string | null };
type Done = { row: TaskRow; realId: string; nextId: string | null };

const keyOf = (l: ListRow) => l.builtin ?? `list:${l.id}`;
const SUBTITLE: Record<string, string> = {
  clients: "Grouped by client · click a name to open their page",
  touch: "People past their follow-up frequency, Monday to Friday · Spread out shows only a few a weekday",
  leads: "Due-for-a-touch people in the stages picked below (FSBO, Canceled…), Monday to Friday",
  recurring: "Each one shows up in Today when it's due, then schedules the next",
  dates: "Birthday and homeiversary cards and texts for the next 60 days · rules in Admin → Date reminders",
  misc: "Tasks that aren't linked to a client",
  upcoming: "Everything due after today, from every list, by day",
};
const PLACEHOLDER: Record<string, string> = {
  clients: 'Add a client task, e.g. "call lender re Ortiz Fri 9am"',
  recurring: 'Add a recurring task, e.g. "rent check every month"',
  dates: 'Add a task, e.g. "call Sam re birthday Fri"',
  misc: 'Add a task, e.g. "renew license Fri"',
};
const EMPTY: Record<string, string> = {
  clients: 'No client tasks. Add one with "re" and a name, e.g. "call lender re Ortiz Fri", or add one from their page.',
  recurring: 'Nothing recurring yet. Try "rent check every month".',
  dates: "Nothing coming up. Birthdays and homeiversaries from people's Important Dates show here, using the rules in Admin → Date reminders.",
  misc: "Nothing here. Tasks with no client land in Misc.",
  upcoming: "Nothing scheduled after today.",
};
// Same-day tasks fall back to title, then id, so nothing reshuffles when the list refreshes after a check-off.
const sortTasks = (a: TaskRow, b: TaskRow) =>
  (a.due ?? "9999").localeCompare(b.due ?? "9999") || b.priority - a.priority || (a.time ?? "99").localeCompare(b.time ?? "99")
  || a.title.localeCompare(b.title) || (a.personName ?? "").localeCompare(b.personName ?? "") || a.id.localeCompare(b.id);

export function TasksApp(p: Props) {
  const router = useRouter();
  const [view, setView] = useState(p.initialView);
  const [who, setWho] = useState(p.initialWho);
  const [selId, setSelId] = useState<string | null>(p.initialTask);
  const [dirty, setDirty] = useState(false);
  const [arranging, setArranging] = useState(false);
  const [justDone, setJustDone] = useState<Record<string, Done>>({});
  // Checked tasks slide off after a moment (owner request 2026-12-31); they stay in Done today to reopen.
  const [leaving, setLeaving] = useState<Record<string, true>>({});
  const [gone, setGone] = useState<Record<string, true>>({});
  const doneRef = useRef(justDone);
  useEffect(() => { doneRef.current = justDone; }, [justDone]);
  const [touched, setTouched] = useState<string[]>([]);
  const [toast, setToast] = useState("");
  const [qa, setQa] = useState("");
  const [qaDue, setQaDue] = useState(""); // date picked with the calendar button
  const [qaRepeat, setQaRepeat] = useState(""); // repeat picked with the Repeat button (owner request 2026-12-17)
  const [qaRepeatOpen, setQaRepeatOpen] = useState(false);
  const [newList, setNewList] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmDelList, setConfirmDelList] = useState(false);
  // Each cadence list keeps its own "a day" number, remembered on this computer (owner 2026-12-29).
  const [perDayBy, setPerDayBy] = useState<Record<string, string>>({});
  // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after the page loads (no localStorage on the server)
  useEffect(() => { try { setPerDayBy(JSON.parse(localStorage.getItem("hq.spreadPerDay") ?? "{}")); } catch { /* fine */ } }, []);
  const [confirmSpread, setConfirmSpread] = useState(false);
  const [confirmUnspread, setConfirmUnspread] = useState(false);
  const [pending, start] = useTransition();
  const clearToast = useCallback(() => setToast(""), []);
  const refresh = () => router.refresh();

  useEffect(() => {
    const q = new URLSearchParams({ view, who });
    if (selId) q.set("task", selId);
    window.history.replaceState(null, "", `/tasks?${q}`);
  }, [view, who, selId]);
  // Remember the Everyone / Me / teammate choice on this device for a year.
  // The view too, so the phone's home-screen icon opens exactly as the page was left (owner request 2026-10-27).
  useEffect(() => {
    document.cookie = `${WHO_COOKIE}=${encodeURIComponent(who)}; path=/; max-age=31536000; samesite=lax`;
    document.cookie = `${VIEW_COOKIE}=${encodeURIComponent(view)}; path=/; max-age=31536000; samesite=lax`;
  }, [who, view]);

  const listByKey = useMemo(() => new Map(p.lists.map((l) => [keyOf(l), l])), [p.lists]);
  // Checked-off tasks show struck through for a moment, then slide off; Done today below can reopen them.
  const rows = useMemo(() => [...p.tasks.filter((t) => !justDone[t.id]), ...Object.values(justDone).filter((d) => !gone[d.row.id]).map((d) => ({ ...d.row, done: true }))], [p.tasks, justDone, gone]);
  // Due for a touch is Luke's list (owner, 2026-10-21): shown for Everyone or the owner, never for a teammate.
  const ownerId = p.team.find((m) => m.isOwner)?.id;
  const viewingId = who === "me" ? p.meId : who;
  const touchVisible = who === "everyone" || viewingId === ownerId;
  const allTouches = !touchVisible ? [] : p.touches.filter((t) => !touched.includes(t.personId));
  // Leads (owner request 2026-12-29): due-for-a-touch people in the picked stages get their own column.
  const leadsOn = p.lists.some((l) => l.builtin === "leads");
  const peopleView = (v: string) => v === "touch" || v === "leads";
  const peopleIn = (v: string) => allTouches.filter((t) => (v === "leads" ? leadsOn && t.lead : !(leadsOn && t.lead)));
  const col: "touch" | "leads" = view === "leads" ? "leads" : "touch";
  const touches = peopleIn(col);
  const perDay = perDayBy[col] ?? "5";
  const setPerDay = (v: string) => setPerDayBy((x) => { const n = { ...x, [col]: v }; try { localStorage.setItem("hq.spreadPerDay", JSON.stringify(n)); } catch { /* fine */ } return n; });
  const onToday = (k: string) => listByKey.get(k)?.showOnToday !== false;
  const whoOk = (t: TaskRow) => who === "everyone" || t.assigneeId === (who === "me" ? p.meId : who);
  const inView = (t: TaskRow, v: string) => (v === "today" ? !!t.due && diffDays(t.due, p.today) <= 0 && onToday(t.cat) : v === "upcoming" ? !!t.due && diffDays(t.due, p.today) > 0 : t.cat === v);
  const visible = (v: string) => rows.filter(whoOk).filter((t) => inView(t, v)).sort(sortTasks);
  const openCount = (v: string) => (peopleView(v) ? peopleIn(v).length : visible(v).filter((t) => !t.done).length + (v === "today" ? (onToday("touch") ? peopleIn("touch").length : 0) + (onToday("leads") ? peopleIn("leads").length : 0) : 0));
  const lateCount = (v: string) => (peopleView(v) ? 0 : visible(v).filter((t) => !t.done && t.due && diffDays(t.due, p.today) < 0).length);
  const title = (v: string) => (v === "today" ? "Today" : v === "upcoming" ? "Upcoming" : listByKey.get(v)?.name ?? "Tasks");
  // Quick add while looking at a teammate's tasks makes the task theirs (an @name in the text still wins).
  const viewing = who !== "everyone" && who !== "me" && who !== p.meId ? p.team.find((m) => m.id === who) ?? null : null;
  // The people in this list, top to bottom, so a contact opened from here can step to the next one.
  useEffect(() => {
    const ids: string[] = [];
    const add = (pid: string | null | undefined) => { if (pid && !ids.includes(pid)) ids.push(pid); };
    if (peopleView(view)) touches.forEach((t) => add(t.personId));
    else if (view === "today") {
      const due = visible("today");
      for (const l of p.lists.filter((x) => x.showOnToday)) {
        const k = keyOf(l);
        if (peopleView(k)) peopleIn(k).forEach((t) => add(t.personId)); else due.filter((t) => t.cat === k).forEach((t) => add(t.personId));
      }
    } else visible(view).forEach((t) => add(t.personId));
    saveTrail({ list: title(view), ids });
  }); // runs after every render: the list on screen is what Next follows
  // Clicking anywhere outside the open task closes it, like the × (owner request 2026-10-21). Unsaved edits
  // keep it open with a reminder; clicks in pop-ups opened from it (Draft email, confirm) don't count.
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!selId) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Element | null;
      // Another task row: its own click switches to that task.
      if (!t || panel.current?.contains(t) || t.closest('[data-task-row],[role="dialog"],[role="alertdialog"],[aria-modal="true"]')) return;
      if (dirty) { setToast("Save or cancel your changes first."); return; }
      setSelId(null);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [selId, dirty]);
  const selected = rows.find((t) => t.id === selId) ?? null;
  const currentList = view.startsWith("list:") ? listByKey.get(view) : undefined;

  const guard = () => { if (dirty) { setToast("Save or cancel your changes first."); return false; } return true; };
  const go = (v: string) => { if (!guard()) return; setView(v); setSelId(null); setJustDone({}); setRenaming(null); setConfirmDelList(false); };
  const open = (id: string) => { if (id !== selId && !guard()) return; setSelId(id); };

  const toggle = (t: TaskRow) => start(async () => {
    const d = justDone[t.id];
    if (d) {
      const r = await reopenTask({ id: d.realId, nextId: d.nextId });
      if (!r.ok) { setToast(r.error); return; }
      setJustDone((j) => { const n = { ...j }; delete n[t.id]; return n; });
      setLeaving((x) => { const n = { ...x }; delete n[t.id]; return n; });
      refresh(); return;
    }
    setJustDone((j) => ({ ...j, [t.id]: { row: t, realId: t.id, nextId: null } }));
    const r = t.virtual ? await completeDateTask(t.id) : await completeTask(t.id);
    if (!r.ok) { setJustDone((j) => { const n = { ...j }; delete n[t.id]; return n; }); setToast(r.error); return; }
    const realId = t.virtual ? (r.data as { id: string }).id : t.id;
    const nextId = t.virtual ? null : (r.data as { nextId: string | null }).nextId;
    setJustDone((j) => ({ ...j, [t.id]: { row: t, realId, nextId } }));
    setTimeout(() => { if (doneRef.current[t.id]) setLeaving((x) => ({ ...x, [t.id]: true })); }, 900);
    setTimeout(() => { if (doneRef.current[t.id]) setGone((x) => ({ ...x, [t.id]: true })); }, 1500);
    const movedTo = t.virtual ? null : (r.data as { movedTo?: string | null }).movedTo;
    if (nextId && t.repeat) setToast(`Done. Next one created (${repeatLabel(t.repeat).toLowerCase()}).`);
    else if (movedTo) setToast(`Done. ${t.personName ?? "Their file"} moved to ${movedTo}.`);
    refresh();
  });

  const touch = (row: TouchRow) => start(async () => {
    const r = await logTouch(row.personId);
    if (!r.ok) { setToast(r.error); return; }
    setTouched((x) => [...x, row.personId]);
    setToast(`Text logged for ${row.name}. Next one due in ${row.followUpDays} days.`);
    refresh();
  });

  const submitQuick = (e: React.FormEvent) => {
    e.preventDefault();
    const text = qa.trim();
    if (!text) return;
    start(async () => {
      const r = await quickAddTask({ text, view, assigneeId: viewing?.id ?? null, due: qaDue || null, repeat: qaRepeat || null });
      if (!r.ok) { setToast(r.error); return; }
      setQa(""); setQaDue(""); setQaRepeat(""); setQaRepeatOpen(false); setToast(r.data!.message); refresh();
    });
  };

  const saveNewList = () => {
    const name = (newList ?? "").trim();
    setNewList(null);
    if (!name) return;
    start(async () => {
      const r = await createList(name);
      if (!r.ok) { setToast(r.error); return; }
      setToast(`Created "${r.data!.name}". Add tasks here or type #${r.data!.name.replace(/\s+/g, "")} in quick add.`);
      setView(`list:${r.data!.id}`); setSelId(null); refresh();
    });
  };

  // ---------- Pieces ----------
  const line = (t: TaskRow, showPerson = true, compact = false) => (
    <div key={t.id} className={`grid border-t border-misty first:border-t-0 transition-all duration-500 ease-in motion-reduce:transition-none ${leaving[t.id] ? "translate-x-full grid-rows-[0fr] opacity-0" : "grid-rows-[1fr]"}`}>
      <div className="min-h-0 overflow-hidden"><TaskLine task={t} today={p.today} team={p.team} selected={t.id === selId} showPerson={showPerson} compact={compact} onToggle={() => toggle(t)} onOpen={() => open(t.id)} /></div>
    </div>
  );
  const touchLine = (t: TouchRow) => (
    <div key={t.personId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-t border-misty px-2.5 py-1.5 text-sm first:border-t-0">
      <span className="flex min-w-0 flex-col">
        <PersonLink id={t.personId} name={t.name} />
        <span className="flex flex-wrap gap-x-2.5 text-xs muted"><span>Every {t.followUpDays} days</span><span>Last text {t.lastContact ? longIso(t.lastContact.slice(0, 10)) : "never"}</span></span>
      </span>
      <button type="button" className="btn px-2 py-0.5 text-xs" disabled={pending} onClick={() => touch(t)}>Log text</button>
    </div>
  );
  const box = (children: React.ReactNode) => <div className="overflow-hidden rounded-xl border border-misty bg-white">{children}</div>;
  const group = (key: string, head: React.ReactNode, items: TaskRow[], bad: boolean, showPerson = true) => (
    <section key={key} className="flex flex-col">
      <h3 className={`mb-1.5 flex gap-2 text-xs font-semibold tracking-wider uppercase ${bad ? "text-bad" : "muted"}`}>{head}<span className="font-medium">{items.filter((t) => !t.done).length}</span></h3>
      {box(items.map((t) => line(t, showPerson)))}
    </section>
  );
  const empty = (text: string) => <div className="rounded-xl border border-dashed border-misty bg-white px-4 py-5 text-center muted">{text}</div>;

  function body() {
    if (view === "today") {
      const cols = p.lists.filter((l) => l.showOnToday && (touchVisible || !peopleView(keyOf(l))));
      const due = visible("today");
      return (
        // Every Today column on one row on a laptop or bigger (up to 6); phones and tablets wrap.
        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] items-start gap-2.5 lg:grid-cols-[repeat(var(--cols),minmax(0,1fr))]" style={{ "--cols": Math.min(Math.max(cols.length, 1), 6) } as React.CSSProperties}>
          {cols.map((l) => {
            const k = keyOf(l);
            const head = <button type="button" className="text-left uppercase hover:underline" onClick={() => go(k)}>{l.name} ›</button>;
            if (peopleView(k)) { const ppl = peopleIn(k); return (
              <section key={k} className="flex flex-col">
                <h3 className="mb-1.5 flex gap-2 text-xs font-semibold tracking-wider muted">{head}<span className="font-medium">{ppl.length || ""}</span></h3>
                {box(ppl.length ? ppl.map(touchLine) : <div className="px-3 py-3 text-sm muted">{p.weekend ? "Back on Monday" : "No one due"}</div>)}
              </section>
            ); }
            const items = due.filter((t) => t.cat === k);
            const late = items.some((t) => !t.done && t.due! < p.today);
            return (
              <section key={k} className="flex flex-col">
                <h3 className={`mb-1.5 flex gap-2 text-xs font-semibold tracking-wider ${late ? "text-bad" : "muted"}`}>{head}<span className="font-medium">{items.filter((t) => !t.done).length || ""}</span>
                  {k === "dates" && <span className="ml-auto"><PrintLabels rows={items.filter((t) => !t.done && t.mailTo).map((t) => t.mailTo!)} returnAddress={p.returnAddress} /></span>}</h3>
                {box(items.length ? items.map((t) => line(t, true, true)) : <div className="px-3 py-2.5 text-sm muted">Nothing due</div>)}
              </section>
            );
          })}
        </div>
      );
    }
    if (peopleView(view) && !touchVisible) return empty(`${title(view)} is ${p.team.find((m) => m.isOwner)?.name.split(" ")[0] ?? "the owner"}'s list. Switch to Everyone to see it.`);
    if (view === "leads") return <>{<LeadStages stages={p.stages} picked={p.leadStages} onSaved={(m) => { setToast(m); refresh(); }} />}{touches.length ? box(touches.map(touchLine)) : empty(p.weekend ? "It's the weekend. Leads show Monday to Friday." : p.leadStages.length ? "No leads due for a touch right now." : "Pick the stages for this column above.")}</>;
    if (view === "touch") return touches.length ? box(touches.map(touchLine)) : p.weekend ? empty("It's the weekend. Due for a touch shows Monday to Friday.") : empty("Everyone is up to date. Set a follow-up frequency on a person and they'll show up here when they're due.");
    const list = visible(view);
    if (!list.length) return empty(EMPTY[view] ?? "No tasks in this list yet. Type one above, or use #listname in quick add.");
    if (view === "clients") {
      const people = [...new Set(list.map((t) => t.personId!))];
      return people.map((pid) => {
        const items = list.filter((t) => t.personId === pid);
        return group(pid, <PersonLink id={pid} name={`${items[0].personName ?? "Unknown"} ›`} />, items, items.some((t) => !t.done && !!t.due && t.due < p.today), false);
      });
    }
    if (view === "recurring") return box(list.map((t) => line(t)));
    if (view === "upcoming") {
      const days = [...new Set(list.map((t) => t.due!))];
      return days.map((d) => group(d, <span>{diffDays(d, p.today) === 1 ? `Tomorrow · ${longIso(d)}` : longIso(d)}</span>, list.filter((t) => t.due === d), false));
    }
    const when = (t: TaskRow) => (!t.due ? 4 : diffDays(t.due, p.today) < 0 ? 0 : t.due === p.today ? 1 : diffDays(t.due, p.today) === 1 ? 2 : 3);
    return ["Overdue", "Today", "Tomorrow", "Later", "No date"].map((h, i) => {
      const items = list.filter((t) => when(t) === i);
      return items.length ? group(h, <span>{h}</span>, items, i === 0) : null;
    });
  }

  const parsed = qa.trim() ? parseQuickAdd(qa, p.today) : null;
  const chips = parsed ? [
    qaDue ? longIso(qaDue) : parsed.due && longIso(parsed.due), parsed.time && formatTime(parsed.time), parsed.personWord && `Person: ${parsed.personWord}`,
    parsed.assignee ? `Assignee: @${parsed.assignee}` : viewing && `For ${viewing.name.split(/\s+/)[0]}`, parsed.list && `List: ${parsed.list}`, parsed.priority && `${PRIORITIES[parsed.priority]} priority`,
    qaRepeat ? `↻ ${repeatLabel(qaRepeat)}` : parsed.repeat && `↻ ${repeatLabel(parsed.repeat)}`,
  ].filter(Boolean) as string[] : [];

  const navItem = (k: string, label: string) => {
    const late = lateCount(k), n = openCount(k);
    return (
      <li key={k}>
        <button type="button" aria-current={view === k ? "true" : undefined} onClick={() => go(k)}
          className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap max-lg:gap-1.5 max-lg:rounded-full max-lg:border max-lg:border-misty max-lg:bg-white max-lg:px-3 max-lg:py-1 max-lg:text-sm ${view === k ? "bg-accent-soft font-semibold text-accent max-lg:border-accent/40 max-lg:bg-accent-soft" : "hover:bg-sunken"}`}>
          <span>{label}</span>
          <span className={`text-xs tabular-nums ${late ? "font-semibold text-bad" : "muted"}`} title={late ? `${late} overdue` : undefined}>{n || ""}</span>
        </button>
      </li>
    );
  };

  return (
    <div className={`mx-auto grid max-w-[1800px] grid-cols-1 items-start gap-5 px-4 py-4 lg:grid-cols-[210px_minmax(0,1fr)] ${selected ? "xl:grid-cols-[210px_minmax(0,1fr)_340px]" : ""}`}>
      <ListPicker current={title(view)} count={openCount(view)} late={lateCount(view)} onNew={() => setNewList("")}
        items={[...[["today", "Today"], ["upcoming", "Upcoming"], ...p.lists.map((l) => [keyOf(l), l.name] as [string, string])].map(([k, l]) => ({ key: k, label: l, count: openCount(k), late: lateCount(k), on: view === k })),
          { key: "scheduled", label: "Scheduled texts & emails ↗", count: 0, late: 0, on: false }]}
        onPick={(k) => (k === "scheduled" ? router.push("/tasks/scheduled") : go(k))} />
      <nav aria-label="Task lists" className={`flex flex-col gap-3.5 lg:sticky lg:top-3 ${newList !== null ? "max-lg:block" : "max-lg:hidden"}`}>
        <ul className="flex flex-col gap-px max-lg:flex-row max-lg:gap-1.5">{navItem("today", "Today")}{navItem("upcoming", "Upcoming")}
          {/* Everything waiting to go out, for every contact (owner request 2026-11-03). */}
          <li><Link href="/tasks/scheduled" className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 whitespace-nowrap hover:bg-sunken max-lg:rounded-full max-lg:border max-lg:border-misty max-lg:bg-white max-lg:px-3 max-lg:py-1 max-lg:text-sm">Scheduled <span aria-hidden="true" className="text-xs muted">↗</span></Link></li></ul>
        <div>
          <h2 className="mb-1 flex items-center justify-between px-2.5 text-[11px] font-semibold tracking-wider uppercase muted max-lg:hidden">
            Lists <button type="button" className="link text-[11px] normal-case" onClick={() => { if (guard()) { setArranging(true); setView("today"); setSelId(null); } }}>Edit</button>
          </h2>
          <ul className="flex flex-col gap-px max-lg:flex-row max-lg:gap-1.5">
            {p.lists.map((l) => navItem(keyOf(l), l.name))}
            <li>
              {newList !== null ? (
                <span className="flex gap-1.5 py-1">
                  <input autoFocus aria-label="New list name" placeholder="List name" className="input min-w-0 flex-1" value={newList}
                    onChange={(e) => setNewList(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); saveNewList(); } if (e.key === "Escape") setNewList(null); }} />
                  <button type="button" className="btn btn-primary" onClick={saveNewList}>Add</button>
                </span>
              ) : (
                <button type="button" className="w-full rounded-md px-2.5 py-1.5 text-left font-semibold whitespace-nowrap text-accent hover:bg-sunken max-lg:px-3 max-lg:py-1 max-lg:text-sm" onClick={() => setNewList("")}>+ New list</button>
              )}
            </li>
          </ul>
        </div>
      </nav>

      <main className="flex min-w-0 flex-col gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div>
            {currentList && renaming !== null ? (
              <span className="flex gap-1.5">
                <input autoFocus aria-label="List name" className="input" value={renaming} onChange={(e) => setRenaming(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Escape") setRenaming(null); }} />
                <button type="button" className="btn" onClick={() => setRenaming(null)}>Cancel</button>
                <button type="button" className="btn btn-primary" disabled={pending} onClick={() => start(async () => {
                  const r = await renameList({ id: currentList.id, name: renaming });
                  if (!r.ok) { setToast(r.error); return; }
                  setRenaming(null); setToast("List renamed."); refresh();
                })}>Save</button>
              </span>
            ) : <h1 className="text-xl font-extrabold sm:text-[28px]">{title(view)}</h1>}
            <p className="text-sm muted">{view === "today" ? `${longIso(p.today)} · overdue items are marked in red` : SUBTITLE[view] ?? "Your list"}
</p>
            {currentList && renaming === null && (
              <span className="mt-0.5 flex flex-wrap items-center gap-3 text-sm">
                <button type="button" className="link" onClick={() => setRenaming(currentList.name)}>Rename</button>
                <button type="button" className="font-semibold text-bad hover:underline" onBlur={() => setConfirmDelList(false)} onClick={() => {
                  if (!confirmDelList) { setConfirmDelList(true); return; }
                  start(async () => {
                    const r = await deleteList(currentList.id);
                    if (!r.ok) { setToast(r.error); return; }
                    setToast(`Deleted "${currentList.name}". Its tasks are kept in Clients or Misc.`); setView("today"); setConfirmDelList(false); refresh();
                  });
                }}>{confirmDelList ? "Click again to delete" : "Delete list"}</button>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={currentList.showOnToday} onChange={(e) => start(async () => {
                    const r = await setListOnToday({ id: currentList.id, on: e.target.checked });
                    if (!r.ok) setToast(r.error); else refresh();
                  })} /> On Today
                </label>
              </span>
            )}
          </div>
          {!peopleView(view) && (
            <span className="flex flex-wrap items-center gap-2">
              {view === "today" && <button type="button" className="btn max-lg:hidden" onClick={() => { if (guard()) { setArranging(true); setSelId(null); } }}>Edit columns</button>}
              <label className="flex items-center gap-1.5 text-sm font-semibold">
                <span className="sr-only">Assigned to</span>
                <select className="input w-auto font-semibold max-lg:py-1.5 max-lg:text-sm" value={who} onChange={(e) => setWho(e.target.value)}>
                  <option value="everyone">Everyone</option>
                  <option value="me">Me</option>
                  {p.team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </label>
            </span>
          )}
          {peopleView(view) && touchVisible && (
            <span className="flex flex-wrap items-center gap-2 text-sm">
              {p.waiting[col] > 0 && (
                <button type="button" className="btn" disabled={pending} onBlur={() => setConfirmUnspread(false)} onClick={() => {
                  if (!confirmUnspread) { setConfirmUnspread(true); return; }
                  setConfirmUnspread(false);
                  start(async () => {
                    const r = await unspreadTouches(col);
                    if (!r.ok) { setToast(r.error); return; }
                    setToast("Undone. Everyone due shows up again."); refresh();
                  });
                }}>{confirmUnspread ? `Click again to show all ${p.waiting[col]} now` : `Undo spread out (${p.waiting[col]} waiting)`}</button>
              )}
              <label className="flex items-center gap-1.5">Show
                <input type="number" min={1} max={100} className="input w-16" value={perDay} onChange={(e) => { setPerDay(e.target.value); setConfirmSpread(false); }} aria-label="People a day" />
                a day</label>
              <button type="button" className="btn" disabled={pending || !(+perDay >= 1) || p.spreadable[col] < 1} title={p.spreadable[col] < 1 ? "No one in this list is due right now" : undefined} onBlur={() => setConfirmSpread(false)} onClick={() => {
                if (!confirmSpread) { setConfirmSpread(true); return; }
                setConfirmSpread(false);
                start(async () => {
                  const r = await spreadTouches({ perDay: +perDay, column: col });
                  if (!r.ok) { setToast(r.error); return; }
                  setToast(`Spread out ${r.data!.people} people: ${perDay} a day through ${longIso(r.data!.lastDay)}.`); refresh();
                });
              }}>{confirmSpread ? `Click again to spread ${p.spreadable[col]} over ${Math.ceil(p.spreadable[col] / Math.max(1, +perDay || 1))} weekdays` : "Spread out"}</button>
            </span>
          )}
        </div>

        {!peopleView(view) && (
          <div className="rounded-xl border border-misty bg-white py-1 pr-1.5 pl-3 focus-within:border-accent">
            <form onSubmit={submitQuick} autoComplete="off" className="flex items-center gap-2">
              <input aria-label="Quick add task" className="min-w-0 flex-1 bg-transparent py-2 outline-none" placeholder={PLACEHOLDER[view] ?? 'Add a task, e.g. "call lender re Ortiz Fri 9am" or "rent check every month"'}
                value={qa} onChange={(e) => setQa(e.target.value)} />
              {/* Calendar button (owner request 2026-12-08): pick the due date instead of typing one. */}
              <label className={`relative flex flex-none cursor-pointer items-center gap-1 rounded-lg px-2 py-1.5 text-sm hover:bg-misty ${qaDue ? "font-semibold text-accent" : "muted"}`} title="Pick a due date">
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></svg>
                {qaDue && <span className="whitespace-nowrap">{longIso(qaDue)}</span>}
                <input type="date" aria-label="Due date" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={qaDue} min={p.today}
                  onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* older browsers open it on click anyway */ } }}
                  onChange={(e) => setQaDue(e.target.value)} />
              </label>
              {qaDue && <button type="button" className="flex-none px-1 text-sm muted hover:text-charcoal" aria-label="Clear the picked date" onClick={() => setQaDue("")}>×</button>}
              {/* Repeat button (owner request 2026-12-17): make it recurring as it's added. */}
              <button type="button" aria-expanded={qaRepeatOpen} title="Make it repeat" onClick={() => setQaRepeatOpen(!qaRepeatOpen)}
                className={`flex flex-none items-center gap-1 rounded-lg px-2 py-1.5 text-sm hover:bg-misty ${qaRepeat ? "font-semibold text-accent" : "muted"}`}>
                <span aria-hidden="true" className="text-base leading-none">↻</span><span className="whitespace-nowrap max-sm:sr-only">{qaRepeat ? repeatLabel(qaRepeat) : "Repeat"}</span>
              </button>
              {qaRepeat && <button type="button" className="flex-none px-1 text-sm muted hover:text-charcoal" aria-label="Don't repeat" onClick={() => setQaRepeat("")}>×</button>}
              <button type="submit" className="btn btn-primary" disabled={pending || !qa.trim()}>Add</button>
            </form>
            {qaRepeatOpen && (
              <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 border-t border-misty py-2 pr-1.5 text-sm">
                <label htmlFor="d-repeat" className="text-xs font-semibold muted">Repeat</label>
                <RepeatPicker value={qaRepeat} due={qaDue || parsed?.due || p.today} field="input" today={p.today}
                  onChange={(repeat, due) => { setQaRepeat(repeat); if (repeat && due && due !== (qaDue || parsed?.due || p.today)) setQaDue(due); }} />
                <div className="col-span-2 flex justify-end"><button type="button" className="btn" onClick={() => setQaRepeatOpen(false)}>Done</button></div>
              </div>
            )}
            {chips.length > 0 && <div className="flex flex-wrap gap-1.5 pb-2">{chips.map((c) => <span key={c} className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">{c}</span>)}</div>}
          </div>
        )}

        {arranging && <ArrangeLists lists={p.lists} notify={setToast} onClose={(saved) => { setArranging(false); if (saved) refresh(); }} />}
        {body()}
        {view === "today" && <DoneToday rows={p.doneToday.filter((d) => (who === "everyone" || d.doneById === viewingId || d.assigneeId === viewingId) && !Object.values(justDone).some((x) => x.realId === d.id && !gone[x.row.id]))} team={p.team} onChanged={refresh} notify={setToast} />}
        {view === "today" && rows.length === 0 && allTouches.length === 0 && empty("No tasks yet. Type one in the box above, or add one from a person's page.")}
        <p className="text-xs muted">Quick add understands <code>today</code>, <code>tomorrow</code>, a weekday, <code>next week</code>, <code>9am</code>, <code>every month</code>, <code>#list</code>, <code>@alyssa</code> and <code>re Name</code>. See <Link className="link" href="/people">People</Link> to add tasks for a person.</p>
      </main>

      {selected && (
        <div ref={panel} className="contents">
        <TaskDetail key={selected.id} task={selected} lists={p.lists} team={p.team} notify={setToast}
          onClose={(discarded) => { if (discarded) { setDirty(false); setSelId(null); } else if (guard()) setSelId(null); }} onToggle={() => toggle(selected)} onDirty={setDirty}
          onSaved={(id) => { setSelId(id); refresh(); }} onDeleted={() => { setSelId(null); refresh(); }} />
        </div>
      )}
      <Toast message={toast} onDone={clearToast} />
    </div>
  );
}

/** Done today (owner request 2026-10-28): what was checked off since midnight, folded; clicking the check reopens a task.
 * For a teammate it lists what they checked off and what was theirs that someone else checked off. Always shown. */
function DoneToday({ rows, team, onChanged, notify }: { rows: DoneRow[]; team: TeamMember[]; onChanged: () => void; notify: (m: string) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, start] = useTransition();
  const name = (id: string | null) => team.find((m) => m.id === id)?.name.split(" ")[0] ?? "";
  const at = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" }).replace(" ", "").toLowerCase();
  return (
    <section aria-label="Done today" className="rounded-xl border border-misty bg-white">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-semibold">
        <span aria-hidden="true" className="text-xs muted">{open ? "▾" : "▸"}</span> Done today <span className="rounded-full bg-accent-soft px-2 text-xs text-accent">{rows.length}</span>
      </button>
      {open && !rows.length && <p className="border-t border-misty px-3 py-2 text-sm muted">Nothing checked off yet today.</p>}
      {open && rows.length > 0 && (
        <ul className="border-t border-misty">
          {rows.map((t) => (
            <li key={t.id} className="flex items-center gap-2 border-t border-misty/60 px-3 py-1.5 text-sm first:border-0">
              <button type="button" disabled={busy} aria-label={`Reopen ${t.title}`} title="Not done? Click to reopen"
                onClick={() => start(async () => { const r = await reopenTask({ id: t.id }); if (!r.ok) notify(r.error); else { notify(`Reopened "${t.title}".`); onChanged(); } })}
                className="grid h-5 w-5 flex-none place-items-center rounded-md border border-moss bg-moss text-[11px] font-bold text-white">✓</button>
              <span className="min-w-0 flex-1 truncate muted line-through">{t.title}</span>
              {t.personId && t.personName && <PersonLink id={t.personId} name={t.personName} small />}
              <span className="flex-none text-xs muted">{name(t.doneById)}{name(t.doneById) ? " · " : ""}{at(t.doneAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Phone (owner report 2026-11-02): "List: Today 10 ▾" opens every list with its count, instead of a row to swipe. */
function ListPicker({ current, count, late, items, onPick, onNew }: { current: string; count: number; late: number; items: { key: string; label: string; count: number; late: number; on: boolean }[]; onPick: (k: string) => void; onNew: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="lg:hidden">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center justify-between rounded-lg border border-misty bg-white px-3 py-2.5 text-left">
        <span className="min-w-0 truncate"><span className="text-sm muted">List: </span><b>{current}</b>{count > 0 && <span className={`ml-2 text-sm ${late ? "font-semibold text-bad" : "muted"}`}>{count}</span>}</span>
        <span aria-hidden="true" className={`ml-2 text-xs muted transition-transform ${open ? "rotate-180" : ""}`}>▼</span>
      </button>
      {open && (
        <ul className="mt-2 rounded-lg border border-misty bg-white p-1.5">
          {items.map((i) => (
            <li key={i.key}>
              <button type="button" onClick={() => { onPick(i.key); setOpen(false); }}
                className={`flex w-full items-center justify-between rounded-md px-3 py-2.5 text-left ${i.on ? "bg-accent-soft font-semibold text-accent" : "hover:bg-sunken"}`}>
                <span>{i.label}</span><span className={`text-sm tabular-nums ${i.late ? "font-semibold text-bad" : "muted"}`} title={i.late ? `${i.late} overdue` : undefined}>{i.count || ""}</span>
              </button>
            </li>
          ))}
          <li><button type="button" onClick={() => { onNew(); setOpen(false); }} className="w-full rounded-md px-3 py-2.5 text-left font-semibold text-accent hover:bg-sunken">+ New list</button></li>
        </ul>
      )}
    </div>
  );
}
