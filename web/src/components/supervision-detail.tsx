"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { DownloadLink } from "@/components/download-link";

type Photo = { id: string; url: string };
type Observation = { id: string; title: string; description: string; photos: Photo[] };
type Reply = { id: string; author: string; when: string; text: string };
type Reader = { id: string; name: string; when: string };

export function SupervisionDetail({
  supervisionId,
  observations,
  replies,
  readers,
  labels,
}: {
  supervisionId: string;
  observations: Observation[];
  replies: Reply[];
  readers: Reader[];
  labels: {
    readBy: string;
    replies: string;
    replyPlaceholder: string;
    replySend: string;
    noReplies: string;
    enlarge: string;
    closePhoto: string;
    download: string;
    downloadError: string;
    pdfHref: string;
  };
}) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/supervisiones/${supervisionId}/read`, { method: "POST" }).then(() => {
      if (!cancelled) router.refresh();
    });
    return () => {
      cancelled = true;
    };
  }, [supervisionId, router]);

  async function sendReply(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/supervisiones/${supervisionId}/replies`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(typeof body.error === "string" ? body.error : labels.replySend);
        return;
      }
      setText("");
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="supervision-detail">
      <p className="m-0">
        <DownloadLink href={labels.pdfHref} errorMessage={labels.downloadError} className="btn btn-ink">
          {labels.download}
        </DownloadLink>
      </p>
      <ol className="supervision-observations">
        {observations.map((observation) => (
          <li key={observation.id} className="card supervision-observation">
            <h2 className="h-md m-0">{observation.title}</h2>
            <p>{observation.description}</p>
            <ul className="supervision-photos">
              {observation.photos.map((photo) => (
                <li key={photo.id}>
                  <button type="button" className="supervision-thumb" aria-label={labels.enlarge} onClick={() => setOpen(photo.url)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photo.url} alt="" />
                  </button>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>

      {open && (
        <dialog className="supervision-lightbox" open onClick={() => setOpen(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={open} alt="" />
          <button type="button" className="btn btn-ghost" onClick={() => setOpen(null)}>{labels.closePhoto}</button>
        </dialog>
      )}

      <section>
        <h2 className="h-md">{labels.readBy}</h2>
        <ul>
          {readers.map((reader) => (
            <li key={reader.id}>{reader.name} · {reader.when}</li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="h-md">{labels.replies}</h2>
        {replies.length === 0 ? <p>{labels.noReplies}</p> : (
          <ol>
            {replies.map((reply) => (
              <li key={reply.id}>
                <strong>{reply.author}</strong> · {reply.when}
                <p className="m-0">{reply.text}</p>
              </li>
            ))}
          </ol>
        )}
        <form className="form-stack" onSubmit={(event) => void sendReply(event)}>
          <label className="form-label" htmlFor="supervision-reply">{labels.replies}</label>
          <textarea
            id="supervision-reply"
            className="form-input"
            required
            maxLength={2000}
            rows={3}
            placeholder={labels.replyPlaceholder}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          {error && <p role="alert" className="form-error">{error}</p>}
          <button type="submit" className="btn btn-ink" disabled={pending}>{labels.replySend}</button>
        </form>
      </section>
    </div>
  );
}
