/**
 * Elements a focus trap may land on. Skips anything taken out of the tab
 * order (`tabindex="-1"`) or hidden from assistive tech (`aria-hidden`), such
 * as the required-field proxy input inside CustomSelect.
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

/** Visible focusable descendants of `root`, in DOM order. */
export function focusableIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement,
  );
}
