import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth/operator";
import { approveRequest, rejectRequest, resendActivation } from "@/app/actions/access";
import { BackButton } from "@/components/back-button";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { CheckCircle, Clock, ExternalLink } from "@/components/icons";
import { InlineActionForm } from "@/components/inline-action-form";
import { SubmitButton } from "@/components/submit-button";
import { formResult, type FormError } from "@/lib/errors/form-result";
import { formatTimestamp } from "@/lib/format/datetime";
import { getDict } from "@/i18n/server";
import type { Lang } from "@/i18n/dictionaries";

function safeWebsiteHref(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(candidate);
    if (url.protocol === "https:" || url.protocol === "http:") return url.href;
  } catch {
    return null;
  }
  return null;
}

function statusBadgeClass(status: string): string {
  if (status === "APPROVED") return "state-badge is-ready";
  if (status === "REJECTED") return "state-badge is-failed";
  return "state-badge is-pending";
}

export default async function AccessRequestsPage() {
  try {
    await requireSuperAdmin();
  } catch {
    redirect("/app");
  }

  const [pending, resolved, { lang, t }] = await Promise.all([
    prisma.accessRequest.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" } }),
    prisma.accessRequest.findMany({
      where: { status: { not: "PENDING" } },
      orderBy: { reviewedAt: "desc" },
      take: 25,
    }),
    getDict(),
  ]);

  const O = t.operator;
  const U = t.ui;

  async function approveAction(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
    "use server";
    return formResult("approveRequest", () => approveRequest(formData));
  }

  async function rejectAction(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
    "use server";
    return formResult("rejectRequest", () => rejectRequest(formData));
  }

  async function resendAction(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
    "use server";
    return formResult("resendActivation", () => resendActivation(formData));
  }

  return (
    <div className="reveal page-narrow">
      <BackButton fallbackHref="/app" labels={{ label: t.nav.back, aria: t.nav.backAria }} />

      <header className="page-head">
        <div className="page-head-copy">
          <div className="kicker">{O.kicker}</div>
          <div className="page-head-title">
            <h1 className="h-lg">{O.title}</h1>
            <span className="page-count-pill">
              {O.pendingCount.replace("{count}", String(pending.length))}
            </span>
          </div>
        </div>
      </header>

      {pending.length === 0 ? (
        <EmptyState
          icon={<CheckCircle size={18} />}
          title={O.empty}
          hint={O.history}
          action={{ href: "/app", label: U.goToHome }}
        />
      ) : (
        <div className="inbox-list">
          {pending.map((r) => {
            const websiteHref = safeWebsiteHref(r.website);
            return (
              <div key={r.id} className="inbox-row flex-col sm:flex-row">
                <div className="inbox-row-main gap-1.5">
                  <div className="inbox-row-head">
                    <span className="font-bold text-[1rem] text-[var(--ink)]">
                      {r.businessName}
                    </span>
                    <span className="state-badge is-pending">{O.status[r.status]}</span>
                  </div>

                  <div className="inbox-row-meta">
                    <span>{r.contactName}</span>
                    <span>{" · "}</span>
                    <a
                      href={`mailto:${r.email}`}
                      className="text-[var(--accent-text)] hover:underline no-underline"
                    >
                      {r.email}
                    </a>
                    <span>{" · "}</span>
                    <span>{r.phone}</span>
                    {websiteHref && (
                      <>
                        <span>{" · "}</span>
                        <a
                          href={websiteHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[var(--accent-text)] hover:underline no-underline"
                        >
                          <span>{r.website}</span>
                          <ExternalLink size={12} />
                        </a>
                      </>
                    )}
                  </div>

                  <div className="inbox-row-meta">
                    <span className="inline-flex items-center gap-1">
                      <Clock size={12} />
                      <span>{formatTimestamp(r.createdAt, lang as Lang)}</span>
                    </span>
                  </div>

                  {r.message && (
                    <p className="text-[0.86rem] text-[var(--ink-soft)] m-0 mt-1 leading-relaxed">
                      {r.message}
                    </p>
                  )}
                </div>

                <div className="inbox-row-actions self-start sm:self-center">
                  <ConfirmDialog
                    action={approveAction}
                    fields={{ requestId: r.id }}
                    trigger={O.approve}
                    triggerClassName="btn btn-accent btn-sm"
                    title={U.approveConfirmTitle}
                    body={U.approveConfirmBody.replace("{email}", r.email)}
                    confirmLabel={O.approve}
                    cancelLabel={t.dash.cancel}
                    variant="accent"
                  />
                  <ConfirmDialog
                    action={rejectAction}
                    fields={{ requestId: r.id }}
                    trigger={O.reject}
                    triggerClassName="btn btn-danger-soft btn-sm"
                    title={U.rejectConfirmTitle}
                    body={U.rejectConfirmBody.replace("{name}", r.contactName)}
                    confirmLabel={O.reject}
                    cancelLabel={t.dash.cancel}
                    variant="danger"
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {resolved.length > 0 && (
        <section className="mt-7">
          <h2 className="kicker m-0 mb-2.5">{O.history}</h2>
          <div className="inbox-list">
            {resolved.map((r) => (
              <div key={r.id} className="inbox-row">
                <div className="inbox-row-main">
                  <div className="inbox-row-head">
                    <span className="font-semibold text-[var(--ink)]">{r.businessName}</span>
                    <span className={statusBadgeClass(r.status)}>{O.status[r.status]}</span>
                  </div>
                  <div className="inbox-row-meta">
                    <a
                      href={`mailto:${r.email}`}
                      className="text-[var(--ink-soft)] hover:text-[var(--ink)] no-underline"
                    >
                      {r.email}
                    </a>
                    {r.reviewedAt && (
                      <>
                        <span>{" · "}</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock size={12} />
                          <span>{formatTimestamp(r.reviewedAt, lang as Lang)}</span>
                        </span>
                      </>
                    )}
                  </div>
                </div>
                {r.status === "APPROVED" && r.createdUserId && (
                  <div className="inbox-row-actions">
                    <InlineActionForm action={resendAction}>
                      <input type="hidden" name="requestId" value={r.id} />
                      <SubmitButton className="btn btn-ghost btn-sm">{O.resendLink}</SubmitButton>
                    </InlineActionForm>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
