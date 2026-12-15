import { describe, expect, it } from "vitest";
import { PUSH_DEFAULTS, PUSH_TIMES, alarmPush, bellPush, cleanPushPrefs, clock, deviceLabel, dueReminder, tasksPush, wantsPush } from "./push";

describe("push prefs", () => {
  it("defaults to reminders at noon and 4pm, task alarms on", () => {
    expect(PUSH_DEFAULTS.taskTimes).toEqual(["12:00", "16:00"]);
    expect(PUSH_DEFAULTS.kinds.alarm).toBe(true);
    expect(cleanPushPrefs(null)).toEqual(PUSH_DEFAULTS);
  });
  it("keeps only real 15-minute times, sorted, no repeats", () => {
    expect(cleanPushPrefs({ taskTimes: ["16:00", "09:07", "12:00", "16:00", "23:00"] }).taskTimes).toEqual(["12:00", "16:00"]);
    expect(cleanPushPrefs({ taskTimes: [] }).taskTimes).toEqual([]);
    expect(PUSH_TIMES[0]).toBe("06:00");
    expect(PUSH_TIMES.at(-1)).toBe("22:00");
  });
  it("12-hour clock", () => { expect(clock("16:00")).toBe("4:00pm"); expect(clock("12:15")).toBe("12:15pm"); expect(clock("06:00")).toBe("6:00am"); });
  it("follows the chosen kinds", () => {
    const p = cleanPushPrefs({ kinds: { text: false } });
    expect(wantsPush({ text: "Text from Jen: \"hi\"", link: "/messages?n=1" }, p)).toBe(false);
    expect(wantsPush({ text: "Missed call from Jen", link: "/messages?n=1" }, p)).toBe(true);
    expect(wantsPush({ text: "Something new", link: null }, p)).toBe(true);
  });
});

describe("dueReminder", () => {
  const p = PUSH_DEFAULTS;
  it("sends at the time, and up to 15 minutes late, once a day", () => {
    expect(dueReminder(p, "2026-12-15", "11:59", null)).toBeNull();
    expect(dueReminder(p, "2026-12-15", "12:00", null)).toBe("12:00");
    expect(dueReminder(p, "2026-12-15", "12:14", "2026-12-14 16:00")).toBe("12:00");
    expect(dueReminder(p, "2026-12-15", "12:05", "2026-12-15 12:00")).toBeNull();
    expect(dueReminder(p, "2026-12-15", "12:15", null)).toBeNull();
    expect(dueReminder(p, "2026-12-15", "16:02", "2026-12-15 12:00")).toBe("16:00");
  });
  it("weekdays only skips the weekend", () => {
    const w = { ...p, days: "weekdays" as const };
    expect(dueReminder(w, "2026-12-19", "12:00", null)).toBeNull(); // Saturday
    expect(dueReminder(w, "2026-12-21", "12:00", null)).toBe("12:00"); // Monday
  });
});

describe("messages", () => {
  it("daily reminder lists a few tasks and counts overdue", () => {
    expect(tasksPush([], "12:00")).toBeNull();
    const m = tasksPush([{ title: "Call Jen", overdue: true }, { title: "Order sign", overdue: false }, { title: "A", overdue: false }, { title: "B", overdue: false }], "12:00")!;
    expect(m.title).toBe("4 tasks not done (1 overdue)");
    expect(m.body).toBe("Call Jen · Order sign · A · +1 more");
    expect(m.url).toBe("/tasks");
  });
  it("alarm and bell items", () => {
    expect(alarmPush({ id: "t1", title: "Call back", time: "14:30", personName: "Jen" })).toMatchObject({ title: "Task due 2:30pm", body: "Call back · Jen", url: "/tasks?task=t1" });
    expect(bellPush({ id: "n1", text: "Missed call from Jen", link: "/messages?n=5", personId: null })).toMatchObject({ title: "Missed call", url: "/messages?n=5" });
    expect(bellPush({ id: "n2", text: "Test (lead): Luke sent this", link: null, personId: "p1" })).toMatchObject({ body: "Luke sent this", url: "/people/p1" });
  });
  it("device names", () => {
    expect(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit Safari/604.1")).toBe("iPhone");
    expect(deviceLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36")).toBe("Mac · Chrome");
  });
});
