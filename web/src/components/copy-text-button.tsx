"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "@/components/icons";

export function CopyTextButton({
  text,
  label,
  copiedLabel,
  className = "btn btn-ghost",
}: {
  text: string;
  label: string;
  copiedLabel: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable (e.g. insecure context); fail silently.
    }
  }

  return (
    <button
      type="button"
      className={className}
      onClick={handleCopy}
      aria-live="polite"
    >
      {copied ? <Check size={15} /> : <Copy size={15} />}
      <span>{copied ? copiedLabel : label}</span>
    </button>
  );
}
