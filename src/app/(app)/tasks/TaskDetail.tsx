"use client";

import { useState, useTransition } from "react";
import type { ListRow, TaskRow, TeamMember } from "@/server/tasks";
import { canUnlink, type Subtask } from "@/lib/tasks";
import { RepeatPicker } from "./RepeatPicker";
import { deleteTask, updateTask } from "./actions";
import { CheckButton, PersonLink } from "./parts";
import { DraftModal } from "./DraftModal";
import { TimeSelect } from "@/components/TimeSelect";
import { Linked } from "@/components/Linked";

type Draft = { title: string; notes: string; due: string; time: string; repeat: string; priority: number; listId: string; assigneeId: string; subtasks: Subtask[]; unlink: boolean };

const draftOf = (t: TaskRow): Draft => ({
  title: t.title, notes: t.notes, due: t.due ?? "", time: t.time ?? "", repeat: t.repeat ?? "", priority: t.priority,
  listId: t.listId ?? "", assigneeId: t.assigneeId ?? "", subtasks: t.subtasks.map((s) => ({ ...s })), unlink: false,
});

/** Slides over the board. Edits are held until Save changes (SPEC.md §5 save rule). */
export function TaskDetail({ task, lists, team, onClose, onToggle, onDirty, onSaved, onDeleted, notify, popup }: {
  popup?: boolean; // contact page: a centered pop-up instead of the side panel
  task: TaskRow; lists: ListRow[]; team: TeamMember[];
  onClose: (discarded?: boolean) => void; onToggle: () => void; onDirty: (dirty: boolean) => void; onSaved: (id: string) => void; onDeleted: () => void; notify: (m: string) => void;
}) {
  const [orig, setOrig] = useState(() => draftOf(task));
  const [d, setD] = useState<Draft>(orig);
  // When fresh data arrives (after a save or refresh) and nothing is being edited, show it.
  const incoming = JSON.stringify(draftOf(task));
  const [seen, setSeen] = useState(incoming);
  if (incoming !== seen) {
    setSeen(incoming);
    if (JSON.stringify(d) === JSON.stringify(orig)) { setOrig(draftOf(task)); setD(draftOf(task)); }
  }
  const [confirmDel, setConfirmDel] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const canDraft = !task.virtual && (task.kind === "email" || task.kind === "text") && !!task.personId;
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const dirty = JSON.stringify(d) !== JSON.stringify(orig);
  const set = (patch: Partial<Draft>) => { const next = { ...d, ...patch }; setD(next); onDirty(JSON.stringify(next) !== JSON.stringify(orig)); };
  const userLists = lists.filter((l) => !l.builtin);

  const save = () => start(async () => {
    setError("");
    const r = await updateTask({
      id: task.id, title: d.title, notes: d.notes, due: d.due || null, time: d.time, repeat: (d.repeat || null) as never,
      priority: d.priority, listId: d.listId || null, assigneeId: d.assigneeId || null, subtasks: d.subtasks, unlinkPerson: d.unlink || undefined,
    });
    if (!r.ok) { setError(r.error); return; }
    setOrig(d); setNotesEdit(false); onDirty(false); onSaved(r.data?.id ?? task.id); notify("Saved.");
  });
  const remove = () => {
    if (!confirmDel) { setConfirmDel(true); return; }
    start(async () => {
      const r = await deleteTask(task.id);
      if (!r.ok) { setError(r.error); return; }
      onDirty(false); onDeleted(); notify("Task deleted. An Admin can restore it from Trash for 30 days.");
    });
  };
  const [showNotes, setShowNotes] = useState(false);
  // Saved notes show as text with clickable links; Edit opens the box again (owner request 2026-12-17).
  const [notesEdit, setNotesEdit] = useState(false);
  const notesAsText = !!orig.notes && d.notes === orig.notes && !notesEdit;

  const field = "w-full rounded-md border border-misty bg-paper px-2 py-1 text-sm";
  return (
    <aside aria-label="Task details" className={popup
      ? "flex max-h-[calc(100vh-32px)] w-full max-w-[440px] flex-col overflow-y-auto rounded-xl bg-white shadow-xl"
      : "fixed inset-y-0 right-0 z-30 flex w-full max-w-[380px] flex-col overflow-y-auto border-l border-misty bg-white shadow-xl xl:sticky xl:top-3 xl:z-auto xl:max-h-[calc(100vh-90px)] xl:rounded-xl xl:border xl:shadow-none"}>
      <div className="flex items-start gap-2.5 border-b border-misty px-3.5 pt-3.5 pb-2.5">
        <span className="pt-1"><CheckButton task={task} onToggle={onToggle} /></span>
        <textarea aria-label="Title" rows={2} value={d.title} onChange={(e) => set({ title: e.target.value })} className="min-w-0 flex-1 resize-none bg-transparent text-[15px] font-semibold outline-none" />
        <button type="button" onClick={() => onClose()} aria-label="Close" className="px-1 text-xl leading-none muted hover:text-charcoal">×</button>
      </div>

      {task.step && (
        <p className="mx-3.5 mt-3 flex flex-col gap-1 rounded-md bg-sunken px-3 py-2 text-[12.5px] muted">
          <span>From {task.personName ? <b className="text-charcoal">{task.personName}</b> : "a person"}&apos;s {task.step.source.toLowerCase()}{task.step.phase ? ` · ${task.step.phase}` : ""}</span>
          {task.step.timing && <span>Timing: {task.step.timing}.{task.step.locked ? " It moves when that date changes on their page, unless you set a date here." : ""}</span>}
          {task.auto?.state === "pending" && <span className="font-semibold text-accent">Sends automatically at its due time. Turn it off under Scheduled on their page.</span>}
          {task.auto?.state === "failed" && <span className="font-semibold text-bad">The automatic send didn&apos;t go out: {task.auto.error}</span>}
          {task.auto?.state === "sent" && <span className="font-semibold text-accent">Sent automatically.{task.auto.error ? ` ${task.auto.error}.` : ""}</span>}
        </p>
      )}
      {canDraft && (
        <div className="mx-3.5 mt-3">
          <button type="button" className="btn btn-primary w-full" onClick={() => setDrafting(true)}>{task.kind === "email" ? "Draft email" : "Draft text"}</button>
        </div>
      )}
      {drafting && <DraftModal taskId={task.id} onClose={() => setDrafting(false)} />}
      {task.cat === "dates" && (
        <p className="mx-3.5 mt-3 rounded-md bg-sunken px-3 py-2 text-[12.5px] muted">
          From {task.personName ? <b className="text-charcoal">{task.personName}</b> : "a person"}&apos;s Important Dates, using the rules in Admin → Date reminders.
        </p>
      )}

      <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-x-2.5 gap-y-2 px-3.5 py-3 text-sm">
        <label htmlFor="d-due" className="text-xs font-semibold muted">Due</label>
        <input id="d-due" type="date" className={field} value={d.due} onChange={(e) => set({ due: e.target.value })} />
        <span className="text-xs font-semibold muted">Time</span>
        <TimeSelect label="Time" allowNone className={field} value={d.time} onChange={(x) => set({ time: x })} />
        <label htmlFor="d-repeat" className="text-xs font-semibold muted">Repeat</label>
        <RepeatPicker value={d.repeat} due={d.due} field={field} today={new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" })}
          onChange={(repeat, due) => set({ repeat, due })} />
        <label htmlFor="d-list" className="text-xs font-semibold muted">List</label>
        <select id="d-list" className={field} value={d.listId} onChange={(e) => set({ listId: e.target.value })}>
          <option value="">None (sorted automatically)</option>
          {userLists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
        <label htmlFor="d-who" className="text-xs font-semibold muted">Assignee</label>
        <select id="d-who" className={field} value={d.assigneeId} onChange={(e) => set({ assigneeId: e.target.value })}>
          <option value="">Nobody</option>
          {team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <span className="text-xs font-semibold muted">Linked to</span>
        <span className="flex flex-wrap items-center gap-x-2">
          {d.unlink ? (
            <><span className="muted">Nothing (general task) after you save</span><button type="button" className="link text-xs" onClick={() => set({ unlink: false })}>Undo</button></>
          ) : task.personId && task.personName ? (
            <>
              <PersonLink id={task.personId} name={task.personName} />
              {canUnlink(task) && <button type="button" className="link text-xs" title="Take this task off the contact; it becomes a general task" onClick={() => set({ unlink: true })}>Unlink</button>}
            </>
          ) : <span className="muted">Nothing (general task)</span>}
        </span>
      </div>

      {d.subtasks.length > 0 && (
      <div className="flex flex-col gap-1.5 px-3.5 py-3">
        <h3 className="text-xs font-semibold muted">Subtasks</h3>
        {d.subtasks.map((s, i) => (
          <div key={i} className="flex items-center gap-2 text-sm">
            <label className="flex min-w-0 flex-1 items-center gap-2">
              <input type="checkbox" className="h-[15px] w-[15px] accent-[#5f6447]" checked={s.done} onChange={(e) => set({ subtasks: d.subtasks.map((x, j) => j === i ? { ...x, done: e.target.checked } : x) })} />
              <span className={s.done ? "muted line-through" : ""}>{s.title}</span>
            </label>
            <button type="button" aria-label={`Remove subtask ${s.title}`} className="px-1 muted hover:text-bad" onClick={() => set({ subtasks: d.subtasks.filter((_, j) => j !== i) })}>×</button>
          </div>
        ))}
      </div>
      )}

      <div className="flex flex-col gap-1.5 px-3.5 py-3">
        {notesAsText ? (
          <>
            <span className="flex items-center justify-between"><span className="text-xs font-semibold muted">Notes</span>
              <button type="button" className="text-xs font-semibold text-accent hover:underline" onClick={() => setNotesEdit(true)}>Edit</button></span>
            <div className="whitespace-pre-wrap rounded-md bg-sunken px-2.5 py-2 text-sm [overflow-wrap:anywhere]"><Linked text={orig.notes} /></div>
          </>
        ) : showNotes || d.notes ? (
          <>
            <label htmlFor="d-notes" className="text-xs font-semibold muted">Notes</label>
            <textarea id="d-notes" autoFocus={(showNotes && !d.notes) || notesEdit} placeholder="e.g. gate code, call after 5" className={`${field} min-h-[70px] resize-y`} value={d.notes} onChange={(e) => set({ notes: e.target.value })} />
          </>
        ) : <button type="button" className="self-start text-sm font-semibold text-accent hover:underline" onClick={() => setShowNotes(true)}>+ Add notes</button>}
      </div>

      {error && <p role="alert" className="px-3.5 text-sm text-bad">{error}</p>}
      <div className="flex justify-end gap-2 px-3.5 py-3">
        <button type="button" className="btn" disabled={pending} onClick={() => { if (dirty) { setD(orig); onDirty(false); notify("Changes discarded."); } onClose(true); }}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={!dirty || pending} onClick={save}>{dirty ? "Save changes" : "Saved"}</button>
      </div>
      <div className="px-3.5 pt-1 pb-4">
        <button type="button" className="btn btn-danger" disabled={pending} onBlur={() => setConfirmDel(false)} onClick={remove}>{confirmDel ? "Click again to delete" : "Delete task"}</button>
      </div>
    </aside>
  );
}
