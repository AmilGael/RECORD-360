import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth/operator";
import { approveRequest, rejectRequest, resendActivation } from "@/app/actions/access";
import { SubmitButton } from "@/components/submit-button";
import { BackButton } from "@/components/back-button";
import { getDict } from "@/i18n/server";

export default async function AccessRequestsPage() {
  try {
    await requireSuperAdmin();
  } catch {
    redirect("/app");
  }

  const pending = await prisma.accessRequest.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" } });
  const resolved = await prisma.accessRequest.findMany({ where: { status: { not: "PENDING" } }, orderBy: { reviewedAt: "desc" }, take: 25 });
  const { t } = await getDict();
  const O = t.operator;

  return (
    <div className="reveal" style={{ maxWidth: 720, margin: "0 auto" }}>
      <BackButton fallbackHref="/app" labels={{ label: t.nav.back, aria: t.nav.backAria }} />
      <div className="dash-header">
        <div>
          <div className="kicker">{O.kicker}</div>
          <h1 className="h-lg" style={{ fontSize: "clamp(1.8rem, 4vw, 2.6rem)", margin: "6px 0 0" }}>{O.title}</h1>
        </div>
        <span className="counter">{O.pendingCount.replace("{count}", String(pending.length))}</span>
      </div>

      {pending.length === 0 && (
        <p className="mono text-steel" style={{ fontSize: "0.8rem" }}>{O.empty}</p>
      )}

      {pending.map((r) => (
        <div key={r.id} className="card" style={{ padding: 16, marginBottom: 14 }}>
          <div style={{ fontWeight: 600 }}>{r.businessName}</div>
          <div className="mono text-steel" style={{ fontSize: "0.75rem", marginTop: 4 }}>
            {r.contactName} · {r.email} · {r.phone}
            {r.website ? ` · ${r.website}` : ""}
          </div>
          {r.message && <p style={{ fontSize: "0.82rem", margin: "8px 0 0" }}>{r.message}</p>}
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <form action={approveRequest}>
              <input type="hidden" name="requestId" value={r.id} />
              <SubmitButton className="btn btn-accent">{O.approve}</SubmitButton>
            </form>
            <form action={rejectRequest}>
              <input type="hidden" name="requestId" value={r.id} />
              <SubmitButton className="btn btn-ghost">{O.reject}</SubmitButton>
            </form>
          </div>
        </div>
      ))}

      {resolved.length > 0 && (
        <div className="team-section" style={{ marginTop: 24 }}>
          <div className="team-section-head">{O.history}</div>
          {resolved.map((r) => (
            <div key={r.id} className="member-card">
              <div className="member-info">
                <div className="member-name">{r.businessName}</div>
                <div className="member-email">{r.email} · {O.status[r.status]}</div>
              </div>
              {r.status === "APPROVED" && r.createdUserId && (
                <form action={resendActivation}>
                  <input type="hidden" name="requestId" value={r.id} />
                  <SubmitButton className="btn btn-ghost" style={{ fontSize: "0.75rem" }}>{O.resendLink}</SubmitButton>
                </form>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
