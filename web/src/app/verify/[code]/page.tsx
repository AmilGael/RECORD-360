import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDict } from "@/i18n/server";
import { isValidRegistrationCode } from "@/lib/project/registration-code";
import { registrationQrDataUrl } from "@/lib/project/qr";
import { formatTimestamp } from "@/lib/format/datetime";
import type { Lang } from "@/i18n/dictionaries";
import { AuthShell } from "@/components/auth-shell";
import { CopyTextButton } from "@/components/copy-text-button";
import { AlertTriangle, CheckCircle, Download } from "@/components/icons";

// PUBLIC certificate page — proves a registration code belongs to a real obra.
// Leaks nothing beyond obra name, company name and registration date.
export default async function VerifyPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const { lang, t } = await getDict();
  const V = t.verify;

  const project = isValidRegistrationCode(code)
    ? await prisma.project.findUnique({
        where: { registrationCode: code },
        select: { name: true, createdAt: true, company: { select: { name: true } } },
      })
    : null;

  const qrDataUrl = project ? await registrationQrDataUrl(code, 160) : null;

  return (
    <AuthShell lang={lang} blackBox={t.common.blackBox} wide>
      <div className="auth-card-body">
        <div className="auth-kicker">
          <span className="auth-kicker-dot" aria-hidden="true" />
          <span>Raphel</span>
        </div>
        <h1 className="auth-title">{V.title}</h1>

        {project && qrDataUrl ? (
          <>
            <div className="verify-badge is-valid mt-3">
              <CheckCircle size={14} />
              <span>{V.valid}</span>
            </div>

            <div className="mono text-lg font-bold tracking-widest text-[var(--ink)] break-all">
              {code}
            </div>

            <dl className="verify-dl">
              <div className="verify-dl-row">
                <dt>{V.obra}</dt>
                <dd>{project.name}</dd>
              </div>
              <div className="verify-dl-row">
                <dt>{V.company}</dt>
                <dd>{project.company.name}</dd>
              </div>
              <div className="verify-dl-row">
                <dt>{V.validSince}</dt>
                <dd>{formatTimestamp(project.createdAt, lang as Lang)}</dd>
              </div>
            </dl>

            <div className="flex justify-center">
              <div className="verify-qr-plate">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qrDataUrl} alt={code} />
              </div>
            </div>

            <p className="text-xs leading-relaxed text-[var(--steel)] text-center">
              {V.tagline}
            </p>

            <div className="verify-actions">
              <CopyTextButton
                text={code}
                label={t.ui.copyCode}
                copiedLabel={t.ui.copied}
                className="btn btn-ghost flex-1"
              />
              <a
                href={qrDataUrl}
                download={`raphel-${code}.png`}
                className="btn btn-ghost flex-1"
              >
                <Download size={15} />
                <span>{t.ui.downloadQr}</span>
              </a>
            </div>
          </>
        ) : (
          <>
            <div className="verify-badge is-invalid mt-3">
              <AlertTriangle size={14} />
              <span>{V.invalid}</span>
            </div>
            <p className="auth-lead">{V.invalidBody}</p>
          </>
        )}
      </div>

      <div className="auth-card-foot">
        <Link href="/">{t.ui.goToHome}</Link>
      </div>
    </AuthShell>
  );
}
