// Web links inside notes, texts and emails become clickable (owner request 2026-12-17). Pure; tested in links.test.ts.

export type TextPart = { text: string; href?: string };

const URL_RE = /(?<![@\w.\/])(?:https?:\/\/|www\.)[^\s<>"]+/gi;

/** Splits text into plain parts and links. Trailing punctuation (". , ; : ! ?" and an unmatched ")") stays outside
 *  the link; "www." links open as https. Only http(s) links are made. */
export function splitLinks(text: string): TextPart[] {
  const out: TextPart[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    let url = m[0];
    while (/[.,;:!?'*_]$/.test(url) || (url.endsWith(")") && (url.match(/\(/g)?.length ?? 0) < (url.match(/\)/g)?.length ?? 0))) url = url.slice(0, -1);
    const start = m.index!;
    if (/^www\.$/i.test(url) || /^https?:\/\/$/i.test(url)) continue;
    if (start > last) out.push({ text: text.slice(last, start) });
    out.push({ text: url, href: /^https?:\/\//i.test(url) ? url : `https://${url}` });
    last = start + url.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/** Whether there's at least one link in the text. */
export const hasLink = (text: string) => splitLinks(text).some((p) => p.href);
