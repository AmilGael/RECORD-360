"use client";
import { ALLOWED, attachmentKindForType } from "@/lib/storage/upload-types";
import { FileField } from "@/components/file-field";
import { useEffect, useMemo, useRef, useState, useId, type ChangeEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, FileText, Mic, Trash, Video } from "@/components/icons";
import { CustomSelect } from "@/components/ui/select";
import { IndexedDbQueue } from "@/lib/offline/queue";
import type { QueuedRegistro } from "@/lib/offline/types";
import { SYNC_PROGRESS_EVENT } from "@/lib/offline/sync-events";
import { SYNC_ACCEPTED_EVENT, nextCaptureState, syncErrorText, type CaptureState, type SyncErrorLabels } from "@/lib/offline/capture-status";
import type { Lang } from "@/i18n/dictionaries";
import { classifyDictationError, mergeTranscript } from "@/lib/dictation";
import { LocaleDateTimeInput } from "@/components/locale-date-input";
import { useDatetimeLocalMin, validateClientReminder } from "@/lib/time/local-input";
import { SealChip } from "@/components/seal-chip";
import { GpsStatus, type GpsCopy } from "@/components/gps-status";
import { useGpsFix } from "@/components/use-gps-fix";

// Minimal structural type for the Web Speech API recogniser — avoids `any`.
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((e: { results: { length: number; [i: number]: { 0: { transcript: string } } } }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};
type WindowWithSpeech = {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

type ComposerT = {
  placeholder: string;
  noteLabel: string;
  submit: string;
  attach: string;
  sending: string;
  error: string;
  category: string;
  noCategory: string;
  location: string;
  locationLabel: string;
  reminder?: string;
  captureVoice: string;
  capturePhoto: string;
  captureVideo: string;
  captureNote: string;
  removeAttachment: string;
  unsupportedAttachments: string;
  listening?: string;
  dictateUnsupported?: string;
  dictateErrorPermission?: string;
  dictateErrorNoSpeech?: string;
  dictateErrorNetwork?: string;
  dictateErrorAborted?: string;
  dictateErrorOther?: string;
  savedOnDevice: string;
  savedSealed: string;
  savedFailed: string;
  savedFailedHint: string;
  categories: Record<string, string>;
};

const SEALED_NOTICE_MS = 4000;

// Lazy browser-only singleton — IndexedDB is only touched inside event handlers.
let _queue: IndexedDbQueue | null = null;
function getQueue(): IndexedDbQueue {
  if (!_queue) _queue = new IndexedDbQueue();
  return _queue;
}
function emitQueueChanged() {
  window.dispatchEvent(new Event("raphl:queue-changed"));
}

function AttachmentPreview({ file, removeLabel, disabled, onRemove }: {
  file: File;
  removeLabel: string;
  disabled: boolean;
  onRemove: () => void;
}) {
  const media = useRef<HTMLImageElement | HTMLVideoElement | null>(null);
  const bindMedia = (el: HTMLImageElement | HTMLVideoElement | null) => { media.current = el; };
  useEffect(() => {
    if (!media.current) return;
    const url = URL.createObjectURL(file);
    media.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <li className="capture-attachment">
      {file.type.startsWith("image/") && (
        // eslint-disable-next-line @next/next/no-img-element
        <img ref={bindMedia} alt="" />
      )}
      {file.type.startsWith("video/") && <video ref={bindMedia} muted playsInline preload="auto" />}
      <span>{file.name}</span>
      <button type="button" className="btn btn-ghost" aria-label={`${removeLabel} (${file.name})`} disabled={disabled} onClick={onRemove}>
        <Trash size={16} />
      </button>
    </li>
  );
}

export function LogComposer({
  partidaId, userId, t, gpsCopy, syncErrors, locations, correction, reply, lang,
}: {
  partidaId: string;
  userId: string;
  t: ComposerT;
  gpsCopy: GpsCopy;
  syncErrors: SyncErrorLabels;
  locations: string[];
  correction?: TargetEntry | null;
  reply?: TargetEntry | null;
  lang?: Lang;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  const categoryId = useId();
  const [category, setCategory] = useState("");
  const [attachments, setAttachments] = useState<{ id: string; file: File }[]>([]);
  const router = useRouter();
  const gps = useGpsFix();
  const coords = gps.coords;
  // Asked once the user submits with no fix; the next submit may go without.
  const [askNoLocation, setAskNoLocation] = useState(false);
  const allowNoLocation = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [capture, setCapture] = useState<{ id: string; state: CaptureState } | null>(null);
  const reminderMin = useDatetimeLocalMin();

  const [speechSupported, setSpeechSupported] = useState(false);
  const [showUnsupportedHint, setShowUnsupportedHint] = useState(false);
  const [listening, setListening] = useState(false);
  const [dictationError, setDictationError] = useState<string | null>(null);
  const recRef = useRef<SpeechRecognitionLike | null>(null);

  const categoryOptions = useMemo(
    () => [
      { value: "", label: t.noCategory },
      ...Object.entries(t.categories).map(([value, label]) => ({ value, label })),
    ],
    [t.noCategory, t.categories],
  );

  useEffect(() => {
    const w = window as unknown as WindowWithSpeech;
    setSpeechSupported(Boolean(w.SpeechRecognition ?? w.webkitSpeechRecognition));
  }, []);

  // Stop any in-flight recognition and release the instance on unmount (route
  // change, tab close) so the mic isn't left listening after the composer is gone.
  useEffect(() => {
    return () => {
      recRef.current?.stop();
      recRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (window.location.hash !== "#composer") return;
    formRef.current?.scrollIntoView({ block: "start" });
    textRef.current?.focus();
  }, []);

  // Sealed only on the server's acceptance. Mounted for the composer's whole
  // life, not per capture: an online sync can accept the item before the
  // per-capture effect below has subscribed.
  useEffect(() => {
    const onAccepted = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      setCapture((c) => (c && c.id === id ? { id, state: { kind: "sealed" } } : c));
    };
    window.addEventListener(SYNC_ACCEPTED_EVENT, onAccepted);
    return () => window.removeEventListener(SYNC_ACCEPTED_EVENT, onAccepted);
  }, []);

  // Follow the registro just queued until the server seals it or refuses it.
  const captureId = capture?.id ?? null;
  useEffect(() => {
    if (!captureId) return;
    const check = () => {
      void getQueue().all().then((queued) => {
        setCapture((c) => (c && c.id === captureId ? { id: c.id, state: nextCaptureState(c.state, c.id, queued) } : c));
      }).catch(() => {});
    };
    check();
    window.addEventListener(SYNC_PROGRESS_EVENT, check);
    window.addEventListener("raphl:queue-changed", check);
    return () => {
      window.removeEventListener(SYNC_PROGRESS_EVENT, check);
      window.removeEventListener("raphl:queue-changed", check);
    };
  }, [captureId]);

  const captureKind = capture?.state.kind ?? null;
  useEffect(() => {
    if (captureKind !== "sealed") return;
    const timer = window.setTimeout(() => setCapture(null), SEALED_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [captureKind]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    setError(null);
    const form = formRef.current;
    if (!form) return;
    const fd = new FormData(form);
    const text = String(fd.get("text") ?? "").trim() || null;
    const files = attachments.map(({ file }) => file);
    if (!text && files.length === 0) {
      setError(t.error);
      return;
    }
    const reminderCheck = validateClientReminder(String(fd.get("reminderDueAt") ?? ""));
    if (!reminderCheck.ok) {
      setError(reminderCheck.reason === "past" ? syncErrors.reminder_future : syncErrors.reminder_invalid);
      return;
    }
    if (!coords && !allowNoLocation.current) {
      gps.start();
      setAskNoLocation(true);
      return;
    }
    allowNoLocation.current = false;
    setAskNoLocation(false);
    const item: QueuedRegistro = {
      id: crypto.randomUUID(),
      partidaId,
      userId,
      text,
      category: (String(fd.get("category") ?? "").trim()) || null,
      gpsLat: coords?.lat ?? null,
      gpsLng: coords?.lng ?? null,
      locationLabel: (String(fd.get("location") ?? "").trim()) || null,
      correctionOfId: correction?.id ?? null,
      replyToId: reply?.id ?? null,
      reminderDueAt: reminderCheck.iso,
      clientCapturedAt: new Date().toISOString(),
      attachments: files.map((f) => ({ blob: f, filename: f.name, contentType: f.type })),
      status: "pending",
      attempts: 0,
    };
    setPending(true);
    try {
      await getQueue().enqueue(item);
      form.reset();
      setCategory("");
      setAttachments([]);
      gps.reset();
      setCapture({ id: item.id, state: { kind: "on-device" } });
      // OfflineProvider syncs on this event and refreshes the feed only once
      // the server has accepted the item.
      emitQueueChanged();
      if (correction || reply) router.replace(`/app/partidas/${partidaId}`);
    } catch {
      setError(t.error);
    } finally {
      setPending(false);
    }
  }

  function addAttachments(event: ChangeEvent<HTMLInputElement>, scrollToComposer = false) {
    const files = Array.from(event.currentTarget.files ?? []).filter((file) => file.size > 0);
    if (!files.length) return;
    event.currentTarget.value = "";
    const rejected = files.filter((file) => !attachmentKindForType(file.type));
    const accepted = files.filter((file) => attachmentKindForType(file.type));
    setError(rejected.length
      ? t.unsupportedAttachments.replace("{files}", rejected.map((file) => file.name).join(", "))
      : null);
    setAttachments((current) => [...current, ...accepted.map((file) => ({ id: crypto.randomUUID(), file }))]);
    if (scrollToComposer) formRef.current?.scrollIntoView({ block: "start" });
  }

  function dictationErrorMessage(kind: ReturnType<typeof classifyDictationError>): string {
    switch (kind) {
      case "permission": return t.dictateErrorPermission ?? "Microphone permission denied.";
      case "no-speech": return t.dictateErrorNoSpeech ?? "No speech detected.";
      case "network": return t.dictateErrorNetwork ?? "Network error during dictation.";
      case "aborted": return t.dictateErrorAborted ?? "Dictation cancelled.";
      default: return t.dictateErrorOther ?? "Couldn't dictate.";
    }
  }

  function toggleDictation() {
    // Guard against concurrent instances: if one is already running (or a
    // start is in flight), stop it rather than layering a second recognizer.
    if (recRef.current) {
      recRef.current.stop();
      recRef.current = null;
      setListening(false);
      return;
    }
    const w = window as unknown as WindowWithSpeech;
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      setShowUnsupportedHint(true);
      return;
    }
    setShowUnsupportedHint(false);
    setDictationError(null);
    const rec = new Ctor();
    // es-DO is the locale contract for Spanish dictation; browsers without an
    // exact es-DO voice model fall back to their closest es-* recognizer —
    // that fallback is entirely browser-side, nothing to do here.
    rec.lang = lang === "es" ? "es-DO" : "en-US";
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (ev) => {
      const transcripts: string[] = [];
      for (let i = 0; i < ev.results.length; i++) transcripts.push(ev.results[i][0].transcript);
      if (textRef.current) {
        textRef.current.value = mergeTranscript(textRef.current.value, transcripts.join(" "));
      }
    };
    const finish = () => { recRef.current = null; setListening(false); };
    rec.onend = finish;
    rec.onerror = (ev) => {
      setDictationError(dictationErrorMessage(classifyDictationError(ev.error)));
      finish();
    };
    try {
      rec.start();
    } catch {
      // start() can throw synchronously (e.g. a previous session hasn't fully
      // torn down yet). Never report "listening" for a session that never began.
      recRef.current = null;
      setDictationError(dictationErrorMessage("other"));
      return;
    }
    recRef.current = rec;
    setListening(true);
  }

  return (
    <form id="composer" ref={formRef} onSubmit={handleSubmit} {...gps.startProps} className="composer-card">
      <div className="partida-capture-bar">
        <button
          type="button"
          className="btn btn-ghost"
          aria-pressed={listening}
          title={speechSupported ? undefined : t.dictateUnsupported}
          onClick={() => {
            formRef.current?.scrollIntoView({ block: "start" });
            toggleDictation();
          }}
        >
          {listening ? <span className="live-dot" aria-hidden="true" /> : <Mic size={18} />}
          <span>{listening ? (t.listening ?? t.captureVoice) : t.captureVoice}</span>
        </button>
        <FileField name="capturePhoto" accept="image/*" capture="environment" label={t.capturePhoto} icon={<Camera size={18} />} disabled={pending} onChange={(event) => addAttachments(event, true)} />
        <FileField name="captureVideo" accept="video/*" capture="environment" label={t.captureVideo} icon={<Video size={18} />} disabled={pending} onChange={(event) => addAttachments(event, true)} />
        <button type="button" className="btn btn-ghost" onClick={() => textRef.current?.focus()}>
          <FileText size={18} />
          <span>{t.captureNote}</span>
        </button>
      </div>
      {listening && <p role="status" className="mono text-steel capture-dictation-hint">{t.listening}</p>}
      {showUnsupportedHint && !speechSupported && (
        <p role="status" className="mono text-steel capture-dictation-hint">{t.dictateUnsupported}</p>
      )}
      {correction && <TargetBanner target={correction} href={`/app/partidas/${partidaId}`} />}
      {reply && <TargetBanner target={reply} href={`/app/partidas/${partidaId}`} />}
      <div className="form-group mb-2.5">
        <label className="form-label" htmlFor={`note-${partidaId}`}>{t.noteLabel}</label>
        <textarea ref={textRef} id={`note-${partidaId}`} name="text" placeholder={t.placeholder} rows={3} className="input w-full" />
      </div>
      {attachments.length > 0 && (
        <ul className="capture-attachments">
          {attachments.map(({ id, file }) => (
            <AttachmentPreview
              key={id}
              file={file}
              removeLabel={t.removeAttachment}
              disabled={pending}
              onRemove={() => setAttachments((current) => current.filter((entry) => entry.id !== id))}
            />
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="form-error mb-2.5">
          {error}
        </p>
      )}
      {capture?.state.kind === "on-device" && (
        <p role="status" className="capture-notice is-on-device">{t.savedOnDevice}</p>
      )}
      {capture?.state.kind === "sealed" && (
        <p role="status" className="capture-notice is-sealed">{t.savedSealed}</p>
      )}
      {capture?.state.kind === "failed" && (
        <p role="alert" className="capture-notice is-failed">
          {[t.savedFailed, syncErrorText(capture.state.item, syncErrors)].filter(Boolean).join(": ")}
          <span className="capture-notice-hint">{t.savedFailedHint}</span>
        </p>
      )}
      {dictationError && (
        <p role="alert" className="form-error mb-2.5">
          {dictationError}
        </p>
      )}
      <GpsStatus state={gps.state} t={gpsCopy} onRetry={gps.acquire} />
      {askNoLocation && !coords && (
        <div role="alert" className="gps-confirm">
          <p>{gpsCopy.confirm}</p>
          <button
            type="button"
            className="btn btn-ink"
            onClick={() => {
              allowNoLocation.current = true;
              formRef.current?.requestSubmit();
              allowNoLocation.current = false;
            }}
          >
            {gpsCopy.saveWithout}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setAskNoLocation(false)}>{gpsCopy.cancel}</button>
        </div>
      )}
      <div className="composer-meta-grid">
        <div className="form-group m-0 min-w-[165px]">
          <label className="form-label" htmlFor={categoryId}>{t.category}</label>
          <CustomSelect
            id={categoryId}
            name="category"
            value={category}
            onChange={setCategory}
            options={categoryOptions}
            placeholder={t.noCategory}
            ariaLabel={t.category}
          />
        </div>
        <label className="form-group composer-location m-0">
          <span className="form-label">{t.locationLabel}</span>
          <input name="location" list={listId} placeholder={t.location} className="input w-full" />
        </label>
        <datalist id={listId}>
          {locations.map((l) => <option key={l} value={l} />)}
        </datalist>
        <div className="form-group m-0 composer-reminder">
          <label className="form-label" htmlFor={`reminder-${partidaId}`}>{t.reminder ?? "Reminder"}</label>
          <LocaleDateTimeInput
            id={`reminder-${partidaId}`}
            name="reminderDueAt"
            lang={lang ?? "es"}
            min={reminderMin}
            futureMessage={syncErrors.reminder_future}
            className="input"
          />
        </div>
        <FileField name="photos" multiple accept={Object.keys(ALLOWED).join(",")} label={t.attach} disabled={pending} onChange={(event) => addAttachments(event)} />
        <div className="composer-submit-wrap">
          <button type="submit" disabled={pending} aria-busy={pending} className="btn btn-accent">
            {pending ? t.sending : <>{t.submit} <span className="arrow">→</span></>}
          </button>
        </div>
      </div>
    </form>
  );
}

type TargetEntry = {
  id: string; notice: string; cancelLabel: string;
  /** When the entry was sealed, then the start of its text. */
  label: string; snippet: string;
  hash: string; sealWord: string;
};

/** Which entry this note corrects or answers, with its seal. */
function TargetBanner({ target, href }: { target: TargetEntry; href: string }) {
  return (
    <div className="mono composer-target">
      <span className="composer-target-body">
        {target.notice} {target.label}
        <span className="composer-target-text">{target.snippet}</span>
        <SealChip app label={target.sealWord} hash={target.hash} />
      </span>
      <Link href={href}>{target.cancelLabel}</Link>
    </div>
  );
}
