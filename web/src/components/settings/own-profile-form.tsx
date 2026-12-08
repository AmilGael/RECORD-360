"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { updateOwnProfileForm } from "@/app/actions/profile";
import { FilePreviewField, type FilePreviewLabels } from "@/components/member-profile-form";
import { SubmitButton } from "@/components/submit-button";
import { useToast } from "@/components/ui/toast";

type Result =
  | { ok: true; seq: number }
  | { ok: false; error: string; seq: number };

async function submitOwnProfile(prev: Result | null, formData: FormData): Promise<Result> {
  const result = await updateOwnProfileForm(null, formData);
  const seq = (prev?.seq ?? 0) + 1;
  if (result?.error) return { ok: false, error: result.error, seq };
  return { ok: true, seq };
}

/** Toast once per successful save; the error of the latest attempt stays inline. */
function useSavedToast(state: Result | null, message: string) {
  const handledSeq = useRef(0);
  const { toast } = useToast();
  useEffect(() => {
    if (!state?.ok || state.seq === handledSeq.current) return;
    handledSeq.current = state.seq;
    toast({ message, variant: "success" });
  }, [state, message, toast]);
}

/**
 * React resets the form after every submission, which empties the file inputs;
 * remounting on each attempt clears the previews to match.
 */
function attemptKey(state: Result | null): number {
  return state?.seq ?? 0;
}

export type OwnProfileLabels = FilePreviewLabels & {
  name: string;
  phone: string;
  phoneHint: string;
  photo: string;
  photoHint: string;
  currentPhoto: string;
  newPhotoPreview: string;
  save: string;
  saving: string;
  savedChanges: string;
};

/** Settings -> #perfil: the signed-in user's name, phone and photo. */
export function OwnProfileForm({
  name,
  phone,
  photoUrl,
  labels,
}: {
  name: string;
  phone: string | null;
  photoUrl: string | null;
  labels: OwnProfileLabels;
}) {
  const [state, formAction] = useActionState<Result | null, FormData>(submitOwnProfile, null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  useSavedToast(state, labels.savedChanges);

  return (
    <form key={attemptKey(state)} action={formAction} className="form-stack">
      <div className="form-group">
        <label className="form-label" htmlFor="settings-name">{labels.name}</label>
        <input
          id="settings-name"
          name="name"
          defaultValue={name}
          required
          maxLength={80}
          autoComplete="name"
          className="input w-full mt-1"
        />
      </div>
      <div className="form-group">
        <label className="form-label" htmlFor="settings-phone">{labels.phone}</label>
        <input
          id="settings-phone"
          name="phone"
          defaultValue={phone ?? ""}
          maxLength={30}
          placeholder={labels.phoneHint}
          inputMode="tel"
          autoComplete="tel"
          className="input w-full mt-1"
        />
      </div>
      <FilePreviewField
        name="photo"
        accept="image/jpeg,image/png,image/webp"
        hint={labels.photoHint}
        label={labels.photo}
        kind="photo"
        currentUrl={photoUrl}
        currentLabel={labels.currentPhoto}
        previewLabel={labels.newPhotoPreview}
        t={labels}
        onValidate={setPhotoError}
      />
      {state && !state.ok && (
        <p role="alert" className="form-error m-0">{state.error}</p>
      )}
      <SubmitButton className="btn btn-accent" pendingLabel={labels.saving} disabled={Boolean(photoError)}>
        {labels.save}
      </SubmitButton>
    </form>
  );
}

export type OwnSignatureLabels = FilePreviewLabels & {
  signature: string;
  signatureHint: string;
  currentSignature: string;
  newSignaturePreview: string;
  save: string;
  saving: string;
  savedChanges: string;
};

/** Settings -> #firma: posts only the PNG firma to the self-service action. */
export function OwnSignatureForm({
  signatureUrl,
  labels,
}: {
  signatureUrl: string | null;
  labels: OwnSignatureLabels;
}) {
  const [state, formAction] = useActionState<Result | null, FormData>(submitOwnProfile, null);
  const [fileError, setFileError] = useState<string | null>(null);
  // The attempt during which a file was picked; any later attempt has an empty input.
  const [pickedIn, setPickedIn] = useState<number | null>(null);
  const hasFile = pickedIn === attemptKey(state);
  useSavedToast(state, labels.savedChanges);

  return (
    <form
      key={attemptKey(state)}
      action={formAction}
      className="form-stack"
      onChange={(e) => {
        const input = e.currentTarget.elements.namedItem("signature");
        const picked = input instanceof HTMLInputElement && Boolean(input.files?.length);
        setPickedIn(picked ? attemptKey(state) : null);
      }}
    >
      <FilePreviewField
        name="signature"
        accept="image/png"
        hint={labels.signatureHint}
        label={labels.signature}
        kind="signature"
        currentUrl={signatureUrl}
        currentLabel={labels.currentSignature}
        previewLabel={labels.newSignaturePreview}
        t={labels}
        onValidate={setFileError}
      />
      {state && !state.ok && (
        <p role="alert" className="form-error m-0">{state.error}</p>
      )}
      <SubmitButton className="btn btn-accent" pendingLabel={labels.saving} disabled={!hasFile || Boolean(fileError)}>
        {labels.save}
      </SubmitButton>
    </form>
  );
}
