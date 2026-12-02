// Text / Email on the contact card (and Reply on a timeline email) open one composer at the top of the middle column,
// above whatever tab is showing (owner request 2026-10-28). FileTabs listens for COMPOSE_EVENT.
export const COMPOSE_EVENT = "hq-compose";
// `to`: Email on a deal's People row writes to just that person, in HQ's composer (owner request 2026-12-02).
export type ComposeTo = { value: string; label: string; personId: string | null };
export type ComposeRequest = { kind: "send" | "email"; subject?: string; to?: ComposeTo };
export function requestCompose(kind: "send" | "email", subject?: string, to?: ComposeTo) {
  window.dispatchEvent(new CustomEvent<ComposeRequest>(COMPOSE_EVENT, { detail: { kind, subject, to } }));
}
