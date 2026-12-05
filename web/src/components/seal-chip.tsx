"use client";

import { useId, useState } from "react";
import { Check } from "@/components/icons";

const LANDING = { root: "lp-seal", chip: "lp-seal-chip", value: "lp-hash" };
const APP = { root: "seal-line", chip: "seal-chip", value: "seal-hash" };

/** A plain seal label. The hash stays closed until a tap or the keyboard opens it. */
export function SealChip({
  label, hash, app = false, extra, className,
}: {
  label: string;
  hash: string;
  /** Signed-in screens. The default is the landing page's sample. */
  app?: boolean;
  /** A second value the seal covers, shown with the hash. */
  extra?: { label: string; value: string };
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const hashId = useId();
  const names = app ? APP : LANDING;
  return (
    <span className={className ? `${names.root} ${className}` : names.root}>
      <button
        type="button"
        className={names.chip}
        aria-expanded={open}
        aria-controls={hashId}
        onClick={() => setOpen((value) => !value)}
      >
        <Check size={14} />
        {label}
      </button>
      <span id={hashId} className={names.value} hidden={!open}>
        <span className="seal-digest">{hash}</span>
        {extra && (
          <span className="seal-extra">
            {extra.label}: <span className="seal-digest">{extra.value}</span>
          </span>
        )}
      </span>
    </span>
  );
}
