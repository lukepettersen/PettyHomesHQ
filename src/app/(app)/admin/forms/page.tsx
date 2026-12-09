import { adminGate } from "../gate";
import { loadForm } from "@/server/pa";
import { FormsClient } from "./FormsClient";
import { DealQuestionTabs } from "../DealQuestionTabs";

export const dynamic = "force-dynamic";

export default async function Page() {
  const denied = await adminGate();
  if (denied) return denied;
  const [buyer, seller] = await Promise.all([loadForm("buyer"), loadForm("seller")]);
  return (
    <>
      <DealQuestionTabs on="pa" />
      <p className="mb-4 text-sm muted">The questions asked when adding a purchase agreement. The first section is step 2 of the form; the rest is step 3. Questions marked &quot;HQ uses this&quot; feed the Pipeline, calendar invites, checklists or Sales: see the Field map tab for exactly what each does.</p>
      <FormsClient forms={{ buyer, seller }} />
    </>
  );
}
