import { requireUser } from "@/server/auth";
import { hasPermission } from "@/server/permissions";
import { loadCardLines, loadFileForm, loadPipeline, loadStatuses, loadTicker } from "@/server/files";
import { lineOptions } from "@/lib/cardLine";
import { isoFromDate, todayCentral } from "@/lib/normalize";
import { PipelineBoard } from "./PipelineBoard";

export const dynamic = "force-dynamic";

export default async function PipelinePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const [user, sp] = await Promise.all([requireUser(), searchParams]);
  const [board, statuses, ticker, lines, buyerForm, listingForm] = await Promise.all([loadPipeline(user), loadStatuses(), loadTicker(user.id), loadCardLines(user.id), loadFileForm("buyer"), loadFileForm("listing")]);
  const types = (form: typeof buyerForm) => Object.fromEntries(form.flatMap((sec) => sec.fields.map((f) => [f.key, f.type])));
  const cardLine = { lines, options: { buyer: lineOptions(buyerForm), listing: lineOptions(listingForm) }, types: { buyer: types(buyerForm), listing: types(listingForm) } };
  const tab = sp.tab === "sellers" || sp.tab === "uc" ? sp.tab : "buyers";
  return <PipelineBoard cards={board.files} contracts={board.contracts} closed={board.closed} statuses={statuses} today={isoFromDate(todayCentral())} initialTab={tab} canEditStages={hasPermission(user.permissions, "manageUsers")} ticker={ticker} cardLine={cardLine} />;
}
