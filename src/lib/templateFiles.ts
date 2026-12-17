export type Attached = { key: string; name: string; size: number; type: string };

/** Picking an email template brings its files along (owner request 2026-12-17), replacing the previous template's;
 *  files you added yourself stay, and nothing is listed twice. */
export function withTemplateFiles(files: Attached[], oldKeys: string[], add: Attached[]): Attached[] {
  const kept = files.filter((x) => !oldKeys.includes(x.key));
  return [...kept, ...add.filter((a) => !kept.some((x) => x.key === a.key))];
}
