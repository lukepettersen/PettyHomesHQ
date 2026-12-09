import { adminGate } from "../gate";
import { loadAllForms } from "@/server/fieldMap";
import { DealQuestionTabs } from "../DealQuestionTabs";
import { FieldMapClient } from "./FieldMapClient";

export const dynamic = "force-dynamic";

export default async function Page() {
  const denied = await adminGate();
  if (denied) return denied;
  const forms = await loadAllForms();
  return (
    <>
      <DealQuestionTabs on="map" />
      <p className="mb-4 max-w-3xl text-sm muted">
        Everything HQ reads from your deal questions, which question it comes from on each form, and what HQ does with it.
        Pick a different question to re-link one: answers already saved on past deals move with it, and calendar invites,
        checklists and Sales update. Rewording a question in the other tabs never breaks a link.
      </p>
      <FieldMapClient forms={forms} />
    </>
  );
}
