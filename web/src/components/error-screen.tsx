"use client";
import { startTransition, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { errorsCopy } from "@/i18n/errors-copy";
import { langFromHtml } from "@/lib/i18n/error-lang";
import { AlertTriangle, RotateCw } from "@/components/icons";

const subscribeNever = () => () => {};

/**
 * Body of the error.tsx boundaries. Never renders error.message: in production
 * it is either generic or, for client errors, may carry internals. The digest
 * is the only identifier shown, so support can match it to the server log.
 */
export function ErrorScreen({
  error,
  reset,
  scope,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  scope: "site" | "app";
}) {
  const router = useRouter();
  // <html lang> is set by the root layout from r360_lang; the server snapshot
  // (Spanish) keeps SSR and hydration consistent.
  const lang = useSyncExternalStore(
    subscribeNever,
    () => langFromHtml(document.documentElement.lang),
    () => "es" as const,
  );
  const T = errorsCopy[lang];

  // reset() alone re-renders with the cached server payload; refreshing first
  // re-fetches server components, which is what most failures need.
  const retry = () => startTransition(() => { router.refresh(); reset(); });

  // Site screens stand alone. App screens render inside the shell's own main.
  const Wrapper = scope === "site" ? "main" : "div";
  const wrapperClass =
    scope === "site"
      ? "grid-bg min-h-screen grid place-items-center px-4 py-7"
      : "grid place-items-center px-4 py-12";

  return (
    <Wrapper className={wrapperClass}>
      <div
        role="alert"
        className="card w-full max-w-[440px] rounded-xl border-t-2 border-t-[var(--accent)] p-6 sm:p-7 shadow-[var(--shadow-card)]"
      >
        <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--line-strong)] bg-[var(--paper-3)] text-[var(--accent-text)] mb-4" aria-hidden="true">
          <AlertTriangle size={20} />
        </div>
        <div className="kicker">{T.kicker}</div>
        <h1 className="h-md text-2xl font-bold tracking-tight mt-1.5 mb-2.5">{T.title}</h1>
        <p className="text-sm leading-relaxed text-[var(--ink-soft)] mb-5">{T.body}</p>
        {error.digest && (
          <p className="mono text-xs tracking-wider text-[var(--steel)] bg-[var(--paper-3)] rounded-md px-3 py-2 mb-5 break-all">
            {T.code}: {error.digest}
          </p>
        )}
        <div className="flex flex-wrap gap-2.5">
          <button type="button" className="btn btn-ink" onClick={retry}>
            <RotateCw size={15} />
            <span>{T.retry}</span>
          </button>
          <Link href={scope === "app" ? "/app" : "/"} className="btn btn-ghost">
            {scope === "app" ? T.backToApp : T.home}
          </Link>
        </div>
      </div>
    </Wrapper>
  );
}
