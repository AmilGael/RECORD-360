"use client";

/**
 * Scrolls to a section of this page without adding a history entry, so Volver
 * and the browser's back still leave the page.
 */
export function JumpLink({ targetId, label }: { targetId: string; label: string }) {
  return (
    <a
      href={`#${targetId}`}
      className="jump-link btn btn-ghost"
      onClick={(event) => {
        const target = document.getElementById(targetId);
        if (!target) return;
        event.preventDefault();
        target.focus({ preventScroll: true });
        const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
      }}
    >
      {label}
    </a>
  );
}
