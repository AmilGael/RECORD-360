"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Lang } from "@/i18n/dictionaries";

export function LanguageSwitcher({ current, label }: { current: Lang; label?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function set(lang: Lang) {
    if (lang === current) return;
    document.cookie = `r360_lang=${lang}; path=/; max-age=31536000; samesite=lax`;
    startTransition(() => router.refresh());
  }

  const ariaLabel = label ?? (current === "es" ? "Idioma" : "Language");

  return (
    <div className="lang-switch" role="group" data-pending={pending} aria-label={ariaLabel}>
      <button type="button" data-active={current === "es"} aria-pressed={current === "es"} onClick={() => set("es")}>ES</button>
      <span className="lang-sep" aria-hidden="true">·</span>
      <button type="button" data-active={current === "en"} aria-pressed={current === "en"} onClick={() => set("en")}>EN</button>
    </div>
  );
}
