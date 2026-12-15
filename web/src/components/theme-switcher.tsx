"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "@/components/icons";

const THEME_COOKIE = "r360_theme";
const THEME_EVENT = "r360:theme-change";

type Theme = "light" | "dark";

function readDocumentTheme(fallback: Theme): Theme {
  if (typeof document === "undefined") return fallback;
  const attr = document.body.dataset.theme;
  if (attr === "light" || attr === "dark") return attr;
  return fallback;
}

export function ThemeSwitcher({
  initialTheme,
  labels,
}: {
  initialTheme: Theme;
  labels: { light: string; dark: string };
}) {
  const [theme, setTheme] = useState<Theme>(initialTheme);

  useEffect(() => {
    setTheme(readDocumentTheme(initialTheme));
    function onThemeChange(e: Event) {
      const next = (e as CustomEvent<Theme>).detail;
      setTheme(next === "light" || next === "dark" ? next : readDocumentTheme(initialTheme));
    }
    window.addEventListener(THEME_EVENT, onThemeChange);
    return () => window.removeEventListener(THEME_EVENT, onThemeChange);
  }, [initialTheme]);

  function toggle() {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    document.body.dataset.theme = next;
    window.dispatchEvent(new CustomEvent<Theme>(THEME_EVENT, { detail: next }));
  }

  const dark = theme === "dark";

  return (
    <button
      type="button"
      className="sidebar-icon-button"
      onClick={toggle}
      aria-label={dark ? labels.light : labels.dark}
      title={dark ? labels.light : labels.dark}
    >
      {dark ? <Sun size={15} /> : <Moon size={15} />}
      <span>{dark ? labels.light : labels.dark}</span>
    </button>
  );
}
