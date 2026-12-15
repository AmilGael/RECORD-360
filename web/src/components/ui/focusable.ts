/**
 * Elements a focus trap may land on. Skips anything taken out of the tab
 * order (`tabindex="-1"`), hidden from assistive tech (`aria-hidden`), inside
 * an `[inert]` subtree, or hidden inside a closed `<details>` (other than that
 * details' own `<summary>`).
 */
const SKIP = ':not([tabindex="-1"]):not([aria-hidden="true"])';

export const FOCUSABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  "summary",
  "video[controls]",
  "[tabindex]",
]
  .map((sel) => `${sel}${SKIP}`)
  .join(", ");

function insideClosedDetails(el: HTMLElement): boolean {
  let cur: Element | null = el;
  while (cur) {
    const closed: Element | null = cur.closest("details:not([open])");
    if (!closed) return false;
    const summary: Element | null = cur.closest("summary");
    if (summary && summary.parentElement === closed) {
      cur = closed.parentElement;
      continue;
    }
    return true;
  }
  return false;
}

/** Visible focusable descendants of `root`, in DOM order. */
export function focusableIn(root: HTMLElement): HTMLElement[] {
  const active = typeof document !== "undefined" ? document.activeElement : null;
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => {
    if (el.closest("[inert]")) return false;
    if (insideClosedDetails(el)) return false;
    return el.offsetParent !== null || el === active;
  });
}
