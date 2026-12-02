// The People page's rows (every contact with tags, phones, tasks, last call/text/email) take seconds to build for
// thousands of contacts, so they're kept in memory for up to a minute (owner 2026-12-02: ~3 seconds per list click).
// Any saved change (every server action goes through `guarded`) clears them, so edits still show at once; changes
// from outside (an incoming text, the minute timer) show within a minute.
// On globalThis so every route's copy of this module shares one counter.
const g = globalThis as unknown as { __hqPeopleVersion?: number };
export const peopleChanged = () => { g.__hqPeopleVersion = (g.__hqPeopleVersion ?? 0) + 1; };
export const peopleVersion = () => g.__hqPeopleVersion ?? 0;
