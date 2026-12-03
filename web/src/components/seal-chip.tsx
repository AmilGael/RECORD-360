"use client";

import { useId, useState } from "react";
import { Check } from "@/components/icons";

/** Sample seal. The hash stays closed until a tap or the keyboard opens it. */
export function SealChip({ label, hash }: { label: string; hash: string }) {
  const [open, setOpen] = useState(false);
  const hashId = useId();
  return (
    <span className="lp-seal">
      <button
        type="button"
        className="lp-seal-chip"
        aria-expanded={open}
        aria-controls={hashId}
        onClick={() => setOpen((value) => !value)}
      >
        <Check size={14} />
        {label}
      </button>
      <span id={hashId} className="lp-hash" hidden={!open}>{hash}</span>
    </span>
  );
}
