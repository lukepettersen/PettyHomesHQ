import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/server/auth";
import { clientReportSchema } from "@/lib/errorReports";
import { recordClientReport } from "@/server/errorReports";

export const dynamic = "force-dynamic";

/** The error screen reports what went wrong (Admin → Problems). Signed-in team members only; up to 10 at once (saved while offline). */
export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const u = session?.user as { id?: string; viewAsBy?: string | null } | undefined;
  if (!u?.id) return Response.json({ error: "Sign in first" }, { status: 401 });
  const parsed = z.array(clientReportSchema).max(10).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Bad report" }, { status: 400 });
  const who = u.viewAsBy ?? u.id; // "View as": it was the owner's browser
  let saved = 0;
  for (const r of parsed.data) if (await recordClientReport(who, r, req.headers.get("user-agent"))) saved++;
  return Response.json({ saved });
}
