"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "@/components/icons";

export type DisclosureProps = {
  title: ReactNode;
  count?: number;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  triggerClassName?: string;
  children: ReactNode;
};

export function Disclosure({
  title,
  count,
  defaultOpen = false,
  open,
  onOpenChange,
  className,
  triggerClassName,
  children,
}: DisclosureProps) {
  const controlled = open !== undefined;
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isOpen = controlled ? open : internalOpen;
  const contentId = useId();

  const toggle = () => {
    const next = !isOpen;
    if (!controlled) setInternalOpen(next);
    onOpenChange?.(next);
  };

  return (
    <div className={`ui-disclosure${isOpen ? " is-open" : ""}${className ? ` ${className}` : ""}`}>
      <button
        type="button"
        className={triggerClassName ? `ui-disclosure-trigger ${triggerClassName}` : "ui-disclosure-trigger"}
        aria-expanded={isOpen}
        aria-controls={contentId}
        onClick={toggle}
      >
        <span className="ui-disclosure-title">{title}</span>
        {count !== undefined && <span className="ui-disclosure-count">{count}</span>}
        <ChevronDown size={15} className="ui-disclosure-chevron" />
      </button>
      <div
        id={contentId}
        className="ui-disclosure-content"
        aria-hidden={!isOpen}
        inert={!isOpen ? true : undefined}
      >
        <div className="ui-disclosure-inner">{children}</div>
      </div>
    </div>
  );
}
