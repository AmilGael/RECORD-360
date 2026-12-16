"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { downscalePhoto } from "@/lib/supervision/downscale";
import {
  MAX_DESCRIPTION,
  MAX_OBSERVATIONS,
  MAX_PHOTOS_PER_OBSERVATION,
  MAX_PHOTOS_PER_SUPERVISION,
} from "@/lib/supervision/limits";
import { SupervisionDraftStore } from "@/lib/offline/supervision-queue";
import type { DraftObservation, DraftPhoto, SupervisionPriority } from "@/lib/offline/supervision-types";

const PRIORITIES: SupervisionPriority[] = ["LOW", "MEDIUM", "CRITICAL"];
const COLOR: Record<SupervisionPriority, string> = {
  LOW: "var(--state-active)",
  MEDIUM: "var(--brass)",
  CRITICAL: "var(--state-blocked)",
};

type Labels = {
  priorityLow: string;
  priorityMedium: string;
  priorityCritical: string;
  priorityLabel: string;
  area: string;
  closed: string;
  ungrouped: string;
  description: string;
  descriptionRequired: string;
  descriptionPlaceholder: string;
  addAnother: string;
  review: string;
  save: string;
  saving: string;
  takePhoto: string;
  pickPhoto: string;
  removePhoto: string;
  leftObservations: string;
  leftObservationPhotos: string;
  leftSupervisionPhotos: string;
  reviewTitle: string;
  observation: string;
  quota: string;
  pending: string;
  needPhoto: string;
  photos: string;
  back: string;
};

type Bloque = { id: string; name: string; closed: boolean };

let store: SupervisionDraftStore | undefined;
function draftStore() {
  // Constructing the store opens IndexedDB. The server render of this client
  // component must not touch it; the first call is an event handler.
  store ??= new SupervisionDraftStore();
  return store;
}

function fill(template: string, count: number) {
  return template.replace("{count}", String(count));
}

function photoCount(observations: DraftObservation[], current: DraftPhoto[]) {
  return observations.reduce((sum, observation) => sum + observation.photos.length, 0) + current.length;
}

export function SupervisionCapture({
  projectId,
  userId,
  bloques,
  labels,
}: {
  projectId: string;
  userId: string;
  bloques: Bloque[];
  labels: Labels;
}) {
  const router = useRouter();
  const [draftId] = useState(() => crypto.randomUUID());
  const [startedAt] = useState(() => new Date().toISOString());
  const [observations, setObservations] = useState<DraftObservation[]>([]);
  const [segmentId, setSegmentId] = useState("");
  const [priority, setPriority] = useState<SupervisionPriority>("MEDIUM");
  const [description, setDescription] = useState("");
  const [photos, setPhotos] = useState<DraftPhoto[]>([]);
  const [reviewing, setReviewing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const names = useMemo(
    () => ({ LOW: labels.priorityLow, MEDIUM: labels.priorityMedium, CRITICAL: labels.priorityCritical }),
    [labels],
  );

  const usedPhotos = photoCount(observations, photos);
  const currentValid = photos.length > 0 && description.trim().length > 0 && description.trim().length <= MAX_DESCRIPTION;

  async function persist(
    nextObservations: DraftObservation[],
    status: "draft" | "pending",
    editing: { segmentId: string | null; priority: SupervisionPriority; description: string; photos: DraftPhoto[] } | null,
  ) {
    const draft = {
      id: draftId,
      userId,
      projectId,
      startedAt,
      clientCapturedAt: status === "pending" ? new Date().toISOString() : null,
      observations: nextObservations,
      editing,
      status,
      attempts: 0,
    };
    try {
      await draftStore().put(draft);
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === "QuotaExceededError") {
        setMessage(labels.quota);
        return false;
      }
      throw error;
    }
  }

  async function addFiles(list: FileList | null) {
    if (!list?.length) return;
    setMessage(null);
    const roomObservation = MAX_PHOTOS_PER_OBSERVATION - photos.length;
    const roomTotal = MAX_PHOTOS_PER_SUPERVISION - usedPhotos;
    const room = Math.min(roomObservation, roomTotal);
    const files = [...list].slice(0, Math.max(0, room));
    if (files.length === 0) return;
    const added: DraftPhoto[] = [];
    for (const file of files) {
      try {
        const sized = await downscalePhoto(file);
        added.push({ clientPhotoId: crypto.randomUUID(), view: sized.view, pdf: sized.pdf });
      } catch {
        setMessage(labels.needPhoto);
      }
    }
    if (added.length === 0) return;
    const nextPhotos = [...photos, ...added];
    const kept = await persist(observations, "draft", {
      segmentId: segmentId || null,
      priority,
      description: description.trim(),
      photos: nextPhotos,
    });
    if (!kept) return;
    setPhotos(nextPhotos);
  }

  function currentObservation(nextPhotos = photos): DraftObservation | null {
    const text = description.trim();
    if (!text || nextPhotos.length === 0) return null;
    return {
      clientId: "current",
      segmentId: segmentId || null,
      priority,
      description: text,
      photos: nextPhotos,
    };
  }

  async function commitCurrent() {
    const observation = currentObservation();
    if (!observation) {
      setMessage(photos.length === 0 ? labels.needPhoto : labels.descriptionRequired);
      return false;
    }
    if (observations.length >= MAX_OBSERVATIONS) return false;
    const next = [...observations, { ...observation, clientId: crypto.randomUUID() }];
    const kept = await persist(next, "draft", null);
    if (!kept) return false;
    setObservations(next);
    setSegmentId("");
    setPriority("MEDIUM");
    setDescription("");
    setPhotos([]);
    setMessage(null);
    return true;
  }

  async function save() {
    setSaving(true);
    try {
      let next = observations;
      if (photos.length > 0 || description.trim()) {
        const observation = currentObservation();
        if (!observation) {
          setMessage(photos.length === 0 ? labels.needPhoto : labels.descriptionRequired);
          setSaving(false);
          return;
        }
        next = [...observations, { ...observation, clientId: crypto.randomUUID() }];
      }
      if (next.length === 0) {
        setMessage(labels.needPhoto);
        setSaving(false);
        return;
      }
      const kept = await persist(next, "pending", null);
      if (!kept) {
        setSaving(false);
        return;
      }
      window.dispatchEvent(new Event("raphl:queue-changed"));
      if (navigator.onLine) {
        router.push(`/app/projects/${projectId}/supervisiones`);
        router.refresh();
      } else {
        setMessage(labels.pending);
      }
    } finally {
      setSaving(false);
    }
  }

  function onPriorityKey(event: KeyboardEvent) {
    const index = PRIORITIES.indexOf(priority);
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      setPriority(PRIORITIES[(index + 1) % PRIORITIES.length]);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      setPriority(PRIORITIES[(index + PRIORITIES.length - 1) % PRIORITIES.length]);
    }
  }

  const reviewList: DraftObservation[] = [
    ...observations,
    ...(currentValid
      ? [{ clientId: "pending", segmentId: segmentId || null, priority, description: description.trim(), photos }]
      : []),
  ];

  return (
    <div className="supervision-capture">
      <p className="mono text-[0.8125rem] m-0">{fill(labels.leftObservations, MAX_OBSERVATIONS - observations.length - (currentValid ? 1 : 0))}</p>
      <p className="mono text-[0.8125rem] m-0">{fill(labels.leftObservationPhotos, MAX_PHOTOS_PER_OBSERVATION - photos.length)}</p>
      <p className="mono text-[0.8125rem] m-0 mb-3">{fill(labels.leftSupervisionPhotos, MAX_PHOTOS_PER_SUPERVISION - usedPhotos)}</p>
      {message && <p role="alert" className="form-error">{message}</p>}

      {reviewing ? (
        <section>
          <h2 className="h-md">{labels.reviewTitle}</h2>
          <ol className="supervision-review">
            {reviewList.map((observation, index) => (
              <li key={`${observation.clientId}-${index}`}>
                <strong>{labels.observation.replace("{number}", String(index + 1))}</strong>
                {" · "}
                {observation.segmentId ? bloques.find((bloque) => bloque.id === observation.segmentId)?.name ?? labels.ungrouped : labels.ungrouped}
                {" · "}
                <span style={{ color: COLOR[observation.priority] }}>{names[observation.priority]}</span>
                {" · "}
                {labels.photos.replace("{count}", String(observation.photos.length))}
                <p className="m-0">{observation.description}</p>
              </li>
            ))}
          </ol>
          <div className="flex gap-2 flex-wrap">
            <button type="button" className="btn btn-ghost" onClick={() => setReviewing(false)}>{labels.back}</button>
            <button type="button" className="btn btn-ink" disabled={saving} onClick={() => void save()}>
              {saving ? labels.saving : labels.save}
            </button>
          </div>
        </section>
      ) : (
        <form
          className="form-stack"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            if (photos.length > 0 && !description.trim()) setMessage(labels.descriptionRequired);
            else if (currentValid || observations.length > 0) setReviewing(true);
            else setMessage(labels.needPhoto);
          }}
        >
          <div className="flex gap-2 flex-wrap">
            <label className="btn btn-ghost">
              {labels.takePhoto}
              <input
                className="sr-only"
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(event) => {
                  void addFiles(event.target.files);
                  event.target.value = "";
                }}
              />
            </label>
            <label className="btn btn-ghost">
              {labels.pickPhoto}
              <input
                className="sr-only"
                type="file"
                accept="image/*"
                multiple
                onChange={(event) => {
                  void addFiles(event.target.files);
                  event.target.value = "";
                }}
              />
            </label>
          </div>
          {photos.length > 0 && (
            <ul className="supervision-photos">
              {photos.map((photo) => (
                <li key={photo.clientPhotoId}>
                  {/* blob URLs are revoked when the photo leaves the list */}
                  <PhotoThumb photo={photo} removeLabel={labels.removePhoto} onRemove={() => setPhotos(photos.filter((item) => item.clientPhotoId !== photo.clientPhotoId))} />
                </li>
              ))}
            </ul>
          )}

          <label className="form-label" htmlFor="supervision-bloque">{labels.area}</label>
          <select id="supervision-bloque" className="form-input" value={segmentId} onChange={(event) => setSegmentId(event.target.value)}>
            <option value="">{labels.ungrouped}</option>
            {bloques.map((bloque) => (
              <option key={bloque.id} value={bloque.id}>
                {bloque.closed ? `${bloque.name} (${labels.closed})` : bloque.name}
              </option>
            ))}
          </select>

          <div role="radiogroup" aria-label={labels.priorityLabel} className="supervision-priorities" onKeyDown={onPriorityKey}>
            {PRIORITIES.map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={priority === value}
                className="supervision-priority"
                style={{ color: COLOR[value], borderColor: priority === value ? COLOR[value] : undefined }}
                onClick={() => setPriority(value)}
              >
                <span className="supervision-swatch" style={{ background: COLOR[value] }} aria-hidden="true" />
                {names[value]}
              </button>
            ))}
          </div>

          <label className="form-label" htmlFor="supervision-description">{labels.description}</label>
          <textarea
            id="supervision-description"
            className="form-input"
            required={observations.length === 0 || photos.length > 0}
            maxLength={MAX_DESCRIPTION}
            rows={4}
            placeholder={labels.descriptionPlaceholder}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            onBlur={() => {
              void persist(observations, "draft", {
                segmentId: segmentId || null,
                priority,
                description: description.trim(),
                photos,
              });
            }}
          />

          <div className="flex gap-2 flex-wrap">
            <button
              type="button"
              className="btn btn-ghost"
              disabled={observations.length + 1 >= MAX_OBSERVATIONS}
              onClick={() => void commitCurrent()}
            >
              {labels.addAnother}
            </button>
            <button type="submit" className="btn btn-ink">{labels.review}</button>
          </div>
        </form>
      )}
    </div>
  );
}

function PhotoThumb({ photo, removeLabel, onRemove }: { photo: DraftPhoto; removeLabel: string; onRemove: () => void }) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  useEffect(() => {
    const img = imgRef.current;
    if (!img) return;
    const url = URL.createObjectURL(photo.view);
    img.src = url;
    return () => {
      img.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [photo.view]);
  return (
    <figure className="supervision-thumb">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img ref={imgRef} alt="" />
      <button type="button" className="btn btn-ghost btn-sm" onClick={onRemove}>{removeLabel}</button>
    </figure>
  );
}
