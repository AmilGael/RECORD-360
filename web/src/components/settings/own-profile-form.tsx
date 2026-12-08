"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { updateOwnProfileForm } from "@/app/actions/profile";
import { ActionForm } from "@/components/action-form";
import { FilePreviewField, type FilePreviewLabels } from "@/components/member-profile-form";
import { SubmitButton } from "@/components/submit-button";
import { useToast } from "@/components/ui/toast";

type Result =
  | { ok: true; seq: number; resetSeq: number }
  | { ok: false; error: string; seq: number; resetSeq: number };

async function submitOwnProfile(prev: Result | null, formData: FormData): Promise<Result> {
  const result = await updateOwnProfileForm(null, formData);
  const seq = (prev?.seq ?? 0) + 1;
  if (result?.error) return { ok: false, error: result.error, seq, resetSeq: prev?.resetSeq ?? 0 };
  return { ok: true, seq, resetSeq: seq };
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
  const [state, formAction, pending] = useActionState<Result | null, FormData>(submitOwnProfile, null);
  const formRef = useRef<HTMLFormElement>(null);
  const [nameValue, setNameValue] = useState(name);
  const [phoneValue, setPhoneValue] = useState(phone ?? "");
  const [photoError, setPhotoError] = useState<string | null>(null);
  const errorId = useId();
  const hasError = Boolean(state && !state.ok);

  useEffect(() => {
    if (state?.ok) formRef.current?.reset();
  }, [state]);

  useEffect(() => {
    setNameValue(name);
  }, [name]);

  useEffect(() => {
    setPhoneValue(phone ?? "");
  }, [phone]);

  useSavedToast(state, labels.savedChanges);

  return (
    <ActionForm ref={formRef} onAction={formAction} pending={pending} className="form-stack">
      <div className="form-group">
        <label className="form-label" htmlFor="settings-name">{labels.name}</label>
        <input
          id="settings-name"
          name="name"
          value={nameValue}
          onChange={(e) => setNameValue(e.target.value)}
          required
          maxLength={80}
          autoComplete="name"
          aria-invalid={hasError || undefined}
          aria-describedby={hasError ? errorId : undefined}
          className="input w-full mt-1"
        />
      </div>
      <div className="form-group">
        <label className="form-label" htmlFor="settings-phone">{labels.phone}</label>
        <input
          id="settings-phone"
          name="phone"
          value={phoneValue}
          onChange={(e) => setPhoneValue(e.target.value)}
          maxLength={30}
          placeholder={labels.phoneHint}
          inputMode="tel"
          autoComplete="tel"
          aria-invalid={hasError || undefined}
          aria-describedby={hasError ? errorId : undefined}
          className="input w-full mt-1"
        />
      </div>
      <FilePreviewField
        key={state?.resetSeq ?? 0}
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
        formErrorId={hasError ? errorId : undefined}
      />
      {hasError && state && !state.ok && (
        <p id={errorId} role="alert" className="form-error m-0">{state.error}</p>
      )}
      <SubmitButton className="btn btn-accent" pendingLabel={labels.saving} disabled={Boolean(photoError)}>
        {labels.save}
      </SubmitButton>
    </ActionForm>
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
  const [state, formAction, pending] = useActionState<Result | null, FormData>(submitOwnProfile, null);
  const [fileError, setFileError] = useState<string | null>(null);
  // Reset only on a successful save; errors preserve the picked file and preview.
  const resetKey = state?.resetSeq ?? 0;
  const [pickedIn, setPickedIn] = useState<number | null>(null);
  const errorId = useId();
  const hasFile = pickedIn === resetKey;
  const hasError = Boolean(state && !state.ok);
  useSavedToast(state, labels.savedChanges);

  return (
    <ActionForm
      key={resetKey}
      onAction={formAction}
      pending={pending}
      className="form-stack"
      onChange={(e) => {
        const input = e.currentTarget.elements.namedItem("signature");
        const picked = input instanceof HTMLInputElement && Boolean(input.files?.length);
        setPickedIn(picked ? resetKey : null);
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
        formErrorId={hasError ? errorId : undefined}
      />
      {hasError && state && !state.ok && (
        <p id={errorId} role="alert" className="form-error m-0">{state.error}</p>
      )}
      <SubmitButton className="btn btn-accent" pendingLabel={labels.saving} disabled={!hasFile || Boolean(fileError)}>
        {labels.save}
      </SubmitButton>
    </ActionForm>
  );
}
