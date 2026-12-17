import { splitLinks } from "@/lib/links";

/** Text with its web links clickable; they open in a new tab (owner request 2026-12-17). `inherit` keeps the text color
 *  (for colored bubbles). Clicking a link doesn't also trigger whatever it sits in. */
export function Linked({ text, inherit = false }: { text: string; inherit?: boolean }) {
  return (
    <>
      {splitLinks(text).map((p, i) => p.href
        ? <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}
            className={`underline [overflow-wrap:anywhere] ${inherit ? "" : "text-accent hover:text-charcoal"}`}>{p.text}</a>
        : p.text)}
    </>
  );
}
