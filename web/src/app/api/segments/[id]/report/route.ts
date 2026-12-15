// Deterministic time-range PDF report for a bloque/segment (R2.1).
import { assembleReportData } from "@/lib/report/data";
import { buildReportPdf } from "@/lib/report/pdf";
import { requireFreshSession } from "@/lib/auth/session";
import { pdfRateLimitResponse } from "@/lib/report/rate-limit";
import { missingSealResponse, parseRangeParam, sanitizeFilename } from "@/lib/report/params";
import { loadCompanySealPng } from "@/lib/report/seal";
import { getDict } from "@/i18n/server";
import { zonedDate } from "@/lib/time/zone";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const user = await requireFreshSession();
    const limited = await pdfRateLimitResponse(user.id);
    if (limited) return limited;
    const url = new URL(req.url);
    const from = parseRangeParam(url, "from");
    const to = parseRangeParam(url, "to");
    if (from === "invalid" || to === "invalid") {
      const { t } = await getDict();
      return new Response(t.serverErrors.informeDateInvalid, { status: 400 });
    }

    const data = await assembleReportData(
      { id: user.id, companyId: user.companyId, role: user.role },
      { type: "segment", id },
      from, to,
    );
    if (!data) return new Response("Not found", { status: 404 });

    // R3 WS11: company seal on every page, scoped to the caller's own tenant.
    const { lang, t } = await getDict();
    const sealPng = await loadCompanySealPng(user.companyId);
    if (!sealPng) return missingSealResponse(t.informes.noSealNotice);
    const pdf = await buildReportPdf({ data, lang, generatedBy: user.name, sealPng });
    const filename = `${sanitizeFilename(`${t.pdf.fileBlock}: ${data.scope.name}`)}-${t.pdf.fileReport}-${zonedDate(new Date())}.pdf`;
    return new Response(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    const { t } = await getDict();
    if (e instanceof Error && (e.message === "Unauthorized" || e.message === "Forbidden")) {
      return new Response(t.serverErrors.unauthorized, { status: e.message === "Forbidden" ? 403 : 401 });
    }
    console.error("[segment report]", e);
    return new Response(t.serverErrors.generic, { status: 500 });
  }
}
