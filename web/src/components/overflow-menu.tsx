"use client";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { More } from "@/components/icons";

const VIEWPORT_MARGIN = 12;

/**
 * The "more actions" button and its panel. A plain disclosure, not an ARIA
 * menu: the items are ordinary links, buttons and forms reached with Tab.
 * Escape and a press outside close it; following a link does too.
 */
export function OverflowMenu({
  label,
  children,
  closeOnSubmit = false,
}: {
  label: string;
  children: ReactNode;
  /** Close (and return focus to the button) when a form that is not an inline editor is submitted. */
  closeOnSubmit?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [alignLeft, setAlignLeft] = useState(false);
  const [above, setAbove] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) {
      setAlignLeft(false);
      setAbove(false);
      return;
    }
    const triggerEl = trigger.current;
    const panelEl = panel.current;
    if (!triggerEl || !panelEl) return;

    const triggerRect = triggerEl.getBoundingClientRect();
    const panelRect = panelEl.getBoundingClientRect();

    // Default CSS aligns panel's right edge to trigger's right edge (extends leftward).
    // Flip to left-aligned if it clips past the left viewport edge and there is more room on the right.
    const clipsLeft = panelRect.left < VIEWPORT_MARGIN;
    const spaceRight = window.innerWidth - triggerRect.left - VIEWPORT_MARGIN;
    const spaceLeft = triggerRect.right - VIEWPORT_MARGIN;
    setAlignLeft(clipsLeft && spaceRight > spaceLeft);

    // Default CSS opens below trigger. Flip above if it clips the bottom edge and fits better above.
    const clipsBottom = panelRect.bottom > window.innerHeight - VIEWPORT_MARGIN;
    const spaceAbove = triggerRect.top - VIEWPORT_MARGIN;
    const spaceBelow = window.innerHeight - triggerRect.bottom - VIEWPORT_MARGIN;
    setAbove(clipsBottom && spaceAbove > spaceBelow);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      // A dialog opened from the menu closes itself first.
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (root.current?.querySelector("dialog[open]")) return;
      // A sheet opened after this menu (and not holding it) owns this Escape.
      const sheet = document.querySelector(".sheet-panel");
      if (sheet && !sheet.contains(root.current)) return;
      // Claim the press so an enclosing sheet's own Escape handler leaves it alone.
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    // Capture phase: runs before the sheet's bubble-phase listener on the same node.
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key, true);
    };
  }, [open]);

  return (
    <div ref={root} className="overflow-menu">
      <button
        ref={trigger}
        type="button"
        className="btn btn-ghost overflow-trigger"
        aria-label={label}
        title={label}
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
      >
        <More size={16} />
      </button>
      {open && (
        <div
          ref={panel}
          className={`overflow-panel${alignLeft ? " is-align-left" : ""}${above ? " is-above" : ""}`}
          onClick={(event) => {
            if ((event.target as HTMLElement).closest("a[href]")) setOpen(false);
          }}
          onSubmit={
            closeOnSubmit
              ? (event) => {
                  if ((event.target as HTMLElement).closest(".inline-edit")) return;
                  setOpen(false);
                  trigger.current?.focus();
                }
              : undefined
          }
        >
          {children}
        </div>
      )}
    </div>
  );
}
