"use client";
import { useState } from "react";
import { Check, Copy, Download } from "@/components/icons";
import { useToast } from "@/components/ui/toast";

export function EquipoCodeCard({
  code,
  qrDataUrl,
  qrAlt,
  t,
}: {
  code: string;
  qrDataUrl: string;
  qrAlt: string;
  t: {
    copyCode: string;
    copied: string;
    downloadQr: string;
    qrHint: string;
  };
}) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      toast({ message: `${t.copied}: ${code}`, variant: "success" });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable in non-secure context; ignore gracefully.
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="code-copy-box">
        <span className="mono font-bold tracking-wider text-sm select-all team-code">{code}</span>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={handleCopy}
          aria-label={copied ? t.copied : t.copyCode}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
          <span>{copied ? t.copied : t.copyCode}</span>
        </button>
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <div className="qr-plate">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qrDataUrl} alt={qrAlt} width={152} height={152} />
        </div>
        <div className="flex flex-col gap-2 flex-1 min-w-[160px]">
          <p className="text-xs text-[var(--steel)] m-0 leading-relaxed">{t.qrHint}</p>
          <a
            href={qrDataUrl}
            download={`qr-${code}.png`}
            className="btn btn-ghost btn-sm self-start no-underline"
          >
            <Download size={14} />
            <span>{t.downloadQr}</span>
          </a>
        </div>
      </div>
    </div>
  );
}
