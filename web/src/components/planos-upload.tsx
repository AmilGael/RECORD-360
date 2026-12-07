"use client";
import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createDocument, registerDocument, type DocResult } from "@/app/actions/documents";
import { FileField } from "@/components/file-field";
import { Upload } from "@/components/icons";
import { useToast } from "@/components/ui/toast";
import type { DocumentKind } from "@prisma/client";
import { putViaPresign, thumbFile } from "@/lib/thumbs/presign-put";

type T = {
  upload: string;
  file: string;
  choose: string;
  fileRequired: string;
  title: string;
  error: string;
  hint?: string;
  success?: string;
};

type PresignResponse =
  | { direct: false; error?: string }
  | { direct: true; url: string; key: string; fileType: string; exp: number; token: string };

function hex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Upload path: try a presigned direct-to-storage PUT first — server actions on
 * Netlify sit behind a ~4.4 MB function body ceiling, well under a real plano
 * PDF, so routing bytes through the action 413s in prod. The presign route
 * validates type/size and hands back a grant; the file goes straight to the
 * bucket and registerDocument records only metadata. When presign isn't
 * available (local disk storage in dev) or fails (e.g. missing bucket CORS),
 * fall back to the original server-action upload, which still works for files
 * under the platform ceiling. Thumbnails are generated in the browser first;
 * a failed miniature never blocks the file.
 */
export function PlanosUpload({
  projectId,
  segmentId,
  kind = "PLANO",
  t,
  embedded = false,
  onSuccess,
}: {
  projectId: string;
  segmentId?: string | null;
  kind?: DocumentKind;
  t: T;
  /** True when rendered inside a Sheet (omits nested card framing). */
  embedded?: boolean;
  onSuccess?: () => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const formRef = useRef<HTMLFormElement>(null);
  const titleId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function uploadDirect(file: File, fd: FormData, thumb: Blob | null): Promise<DocResult | null> {
    let presign: PresignResponse;
    try {
      const res = await fetch("/api/uploads/presign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contentType: file.type, size: file.size }),
      });
      const body = (await res.json()) as PresignResponse & { error?: string };
      // Validation rejections (bad type / too large) are final — the server
      // action would refuse the same file, so surface the message instead of
      // falling back and re-uploading doomed bytes.
      if (res.status === 413 || res.status === 415) return { ok: false, error: body.error ?? t.error };
      if (!res.ok) return null;
      presign = body;
    } catch {
      return null; // network/route failure — try the server-action path
    }
    if (!presign.direct) return null;

    const bytes = await file.arrayBuffer();
    try {
      const put = await fetch(presign.url, { method: "PUT", headers: { "Content-Type": file.type }, body: bytes });
      if (!put.ok) return null;
    } catch {
      return null; // CORS/network — fall back
    }

    const rfd = new FormData();
    rfd.set("projectId", String(fd.get("projectId") ?? ""));
    const seg = fd.get("segmentId");
    if (typeof seg === "string" && seg) rfd.set("segmentId", seg);
    rfd.set("kind", String(fd.get("kind") ?? "PLANO"));
    rfd.set("title", String(fd.get("title") ?? ""));
    rfd.set("fileName", file.name);
    rfd.set("key", presign.key);
    rfd.set("fileType", presign.fileType);
    rfd.set("exp", String(presign.exp));
    rfd.set("token", presign.token);
    rfd.set("sha256", hex(await crypto.subtle.digest("SHA-256", bytes)));

    if (thumb) {
      const grant = await putViaPresign(thumb, thumb.type || "image/jpeg");
      if (grant) {
        rfd.set("thumbKey", grant.key);
        rfd.set("thumbFileType", grant.fileType);
        rfd.set("thumbExp", String(grant.exp));
        rfd.set("thumbToken", grant.token);
      }
    }
    return registerDocument(null, rfd);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const form = e.currentTarget;
    const fd = new FormData(form);
    const file = fd.get("file");
    setPending(true);
    setError(null);
    try {
      let thumb: Blob | null = null;
      if (file instanceof File && file.size > 0) {
        try {
          const { generateThumbnail } = await import("@/lib/thumbs/generate");
          thumb = await generateThumbnail(file);
        } catch {
          thumb = null;
        }
      }
      let result: DocResult | null = null;
      if (file instanceof File && file.size > 0) result = await uploadDirect(file, fd, thumb);
      if (!result) {
        if (thumb) fd.set("thumb", thumbFile(thumb));
        result = await createDocument(null, fd);
      }
      if (result.ok) {
        form.reset();
        toast({ message: t.success ?? t.upload, variant: "success" });
        router.refresh();
        onSuccess?.();
      } else {
        setError(result.error || t.error);
      }
    } catch {
      setError(t.error);
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      className={embedded ? "flex flex-col gap-4" : "card p-4 mb-5 flex flex-col gap-3.5"}
    >
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="kind" value={kind} />
      {segmentId && <input type="hidden" name="segmentId" value={segmentId} />}

      {error && (
        <p role="alert" className="form-error m-0">
          {error}
        </p>
      )}

      <div className="form-group">
        <label htmlFor={titleId} className="form-label">
          {t.title}
        </label>
        <input id={titleId} name="title" className="input w-full" disabled={pending} />
      </div>

      <div className="rounded-[var(--radius)] border border-dashed border-[var(--line-strong)] bg-[var(--paper)] p-4 flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <FileField
            name="file"
            required
            requiredMessage={t.fileRequired}
            accept="application/pdf,image/jpeg,image/png,image/webp"
            disabled={pending}
            aria-label={t.file}
            label={t.choose}
          />
        </div>
        {t.hint && <p className="text-xs text-[var(--steel)] m-0">{t.hint}</p>}
      </div>

      {pending && (
        <div className="progress-track h-1.5 overflow-hidden" role="progressbar" aria-label={t.upload}>
          <div className="progress-fill pulse-band h-full w-2/3" />
        </div>
      )}

      <div className="flex items-center justify-end gap-2.5 pt-1">
        <button type="submit" className="btn btn-accent" disabled={pending} aria-busy={pending}>
          <Upload size={14} />
          <span>{t.upload}</span>
        </button>
      </div>
    </form>
  );
}
