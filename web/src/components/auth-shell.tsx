import "@/app/raphel-auth.css";
import Link from "next/link";
import type { ReactNode } from "react";
import { dictionaries, type Lang } from "@/i18n/dictionaries";
import { LanguageSwitcher } from "@/components/language-switcher";

export function AuthShell({
  lang,
  blackBox,
  wide = false,
  children,
}: {
  lang: Lang;
  blackBox: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="raphel-auth">
      <header className="auth-bar">
        <div className="auth-bar-inner">
          <Link href="/" className="brand">
            <b>
              Raphel<span className="dot" aria-hidden="true">.</span>
            </b>
            <span className="tag">{blackBox}</span>
          </Link>
          <LanguageSwitcher current={lang} label={dictionaries[lang].ui.languageLabel} />
        </div>
      </header>

      <main className="auth-main">
        <div className={wide ? "auth-card is-wide" : "auth-card"}>{children}</div>
      </main>
    </div>
  );
}
