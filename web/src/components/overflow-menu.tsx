"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { More } from "@/components/icons";

/**
 * The "more actions" button and its panel. A plain disclosure, not an ARIA
 * menu: the items are ordinary links, buttons and forms reached with Tab.
 * Escape and a press outside close it; following a link does too.
 */
export function OverflowMenu({ label, children, closeOnSubmit = false }: {
  label: string;
  children: ReactNode;
  /** Close (and return focus to the button) when a form that is not an inline editor is submitted. */
  closeOnSubmit?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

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
          className="overflow-panel"
          onClick={(event) => {
            if ((event.target as HTMLElement).closest("a[href]")) setOpen(false);
          }}
          onSubmit={closeOnSubmit ? (event) => {
            if ((event.target as HTMLElement).closest(".inline-edit")) return;
            setOpen(false);
            trigger.current?.focus();
          } : undefined}
        >
          {children}
        </div>
      )}
    </div>
  );
}
