import Link from "next/link";
import { getDict } from "@/i18n/server";
import { AlertCircle, ArrowLeft } from "@/components/icons";

/** Shared by app/not-found.tsx (public, links home) and app/app/not-found.tsx (inside the app shell, links to Obras). */
export async function NotFoundScreen({ scope }: { scope: "site" | "app" }) {
  const { t } = await getDict();
  const T = t.errors;
  // Site screens stand alone. App screens render inside the shell's own main.
  const Wrapper = scope === "site" ? "main" : "div";
  const wrapperClass =
    scope === "site"
      ? "grid-bg min-h-screen grid place-items-center px-4 py-7"
      : "grid place-items-center px-4 py-12";

  return (
    <Wrapper className={wrapperClass}>
      <div className="card w-full max-w-[440px] rounded-xl border-t-2 border-t-[var(--accent)] p-6 sm:p-7 shadow-[var(--shadow-card)]">
        <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--line-strong)] bg-[var(--paper-3)] text-[var(--steel)] mb-4" aria-hidden="true">
          <AlertCircle size={20} />
        </div>
        <div className="kicker">{T.notFoundKicker}</div>
        <h1 className="h-md text-2xl font-bold tracking-tight mt-1.5 mb-2.5">{T.notFoundTitle}</h1>
        <p className="text-sm leading-relaxed text-[var(--ink-soft)] mb-5">{T.notFoundBody}</p>
        <Link href={scope === "app" ? "/app" : "/"} className="btn btn-ghost">
          <ArrowLeft size={15} />
          <span>{scope === "app" ? T.backToApp : T.home}</span>
        </Link>
      </div>
    </Wrapper>
  );
}
