"use client";

import { useActionState, useCallback, useEffect, useId, useRef, useState } from "react";
import { updateUserEmailForm } from "@/app/actions/admin";
import { updateUserProfileForm } from "@/app/actions/profile";
import { ActionForm } from "@/components/action-form";
import { FileField } from "@/components/file-field";
import { Pencil } from "@/components/icons";
import { Sheet } from "@/components/sheet";
import { SubmitButton } from "@/components/submit-button";
import { useToast } from "@/components/ui/toast";

type T = {
  editProfile: string;
  emailLabel?: string;
  emailHint?: string;
  emailSavedProfileError?: string;
  phone: string;
  phoneHint: string;
  photo: string;
  signature: string;
  saveProfile: string;
  photoHint: string;
  signatureHint: string;
  invalidFormat: string;
  fileTooLarge: string;
  currentSignature: string;
  newSignaturePreview: string;
  currentPhoto: string;
  newPhotoPreview: string;
  chooseFile: string;
  close?: string;
  savedChanges?: string;
};

type Result =
  | { ok: true; changed: boolean; seq: number }
  | { ok: false; error: string; seq: number };

// Mirrors uploadBrandedImage's server-side limit (lib/storage/image-upload.ts).
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const SIGNATURE_TYPES = new Set(["image/png"]);

/** Labels the file preview field reads; MemberProfileForm's `t` and the Settings forms both satisfy it. */
export type FilePreviewLabels = Pick<T, "invalidFormat" | "fileTooLarge" | "chooseFile">;

export function validateFile(file: File, kind: "photo" | "signature", t: FilePreviewLabels): string | null {
  const allowed = kind === "signature" ? SIGNATURE_TYPES : PHOTO_TYPES;
  if (!allowed.has(file.type)) return t.invalidFormat;
  if (file.size > MAX_IMAGE_BYTES) return t.fileTooLarge;
  return null;
}

export function FilePreviewField({
  name,
  accept,
  hint,
  label,
  kind,
  currentUrl,
  currentLabel,
  previewLabel,
  t,
  onValidate,
  formErrorId,
}: {
  name: string;
  accept: string;
  hint: string;
  label: string;
  kind: "photo" | "signature";
  currentUrl: string | null;
  currentLabel: string;
  previewLabel: string;
  t: FilePreviewLabels;
  onValidate: (error: string | null) => void;
  formErrorId?: string;
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const onValidateRef = useRef(onValidate);
  onValidateRef.current = onValidate;
  const labelId = useId();
  const hintId = useId();
  const errorId = useId();

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    const form = wrapRef.current?.closest("form");
    if (!form) return;
    const clear = () => {
      setPreviewUrl(null);
      setLocalError(null);
      onValidateRef.current(null);
    };
    form.addEventListener("reset", clear);
    return () => form.removeEventListener("reset", clear);
  }, []);

  function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) {
      setPreviewUrl(null);
      setLocalError(null);
      onValidate(null);
      return;
    }
    const err = validateFile(file, kind, t);
    if (err) {
      // Clear the rejected file immediately so Save is not permanently locked.
      setPreviewUrl(null);
      setLocalError(err);
      onValidate(null);
      e.target.value = "";
      return;
    }
    setLocalError(null);
    onValidate(null);
    setPreviewUrl(URL.createObjectURL(file));
  }

  const describedBy = [hintId, localError ? errorId : undefined, formErrorId].filter(Boolean).join(" ");

  return (
    <div ref={wrapRef} className="form-group m-0">
      <span id={labelId} className="form-label block">{label}</span>
      <div className="mt-1.5">
        <FileField
          name={name}
          accept={accept}
          onChange={onChange}
          label={t.chooseFile}
          aria-labelledby={labelId}
          aria-describedby={describedBy}
          aria-invalid={Boolean(localError) || undefined}
        />
      </div>
      <p id={hintId} className="mono text-[0.75rem] text-[var(--steel)] mt-1.5 mb-0">{hint}</p>
      {localError && (
        <p id={errorId} role="alert" className="form-error mt-1.5 mb-0">
          {localError}
        </p>
      )}
      {(currentUrl || previewUrl) && (
        <div className="flex items-start gap-3 mt-2.5 flex-wrap">
          {currentUrl && !previewUrl && (
            <div className="flex flex-col items-start gap-1">
              <div className="seal-preview-plate">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={currentUrl}
                  alt={currentLabel}
                  className={kind === "photo" ? "w-16 h-16 object-cover rounded-[var(--radius-sm)]" : "max-h-16 max-w-44 object-contain"}
                />
              </div>
              <span className="mono text-[0.75rem] text-[var(--steel)]">{currentLabel}</span>
            </div>
          )}
          {previewUrl && (
            <div className="flex flex-col items-start gap-1">
              <div className="seal-preview-plate border-[var(--accent)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewUrl}
                  alt={previewLabel}
                  className={kind === "photo" ? "w-16 h-16 object-cover rounded-[var(--radius-sm)]" : "max-h-16 max-w-44 object-contain"}
                />
              </div>
              <span className="mono text-[0.75rem] text-[var(--steel)]">{previewLabel}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function MemberProfileForm({
  userId,
  memberName,
  email,
  isAdmin = false,
  canEditSignature = true,
  phone,
  photoUrl,
  signatureUrl,
  t,
}: {
  userId: string;
  memberName?: string;
  email?: string;
  isAdmin?: boolean;
  /** False on another admin's row: only each admin replaces their own firma. */
  canEditSignature?: boolean;
  phone: string | null;
  photoUrl: string | null;
  signatureUrl: string | null;
  t: T;
}) {
  const [open, setOpen] = useState(false);
  const [emailValue, setEmailValue] = useState(email ?? "");
  const [phoneValue, setPhoneValue] = useState(phone ?? "");
  const formRef = useRef<HTMLFormElement>(null);
  const errorId = useId();
  const emailHintId = useId();

  useEffect(() => {
    setEmailValue(email ?? "");
  }, [email]);

  useEffect(() => {
    setPhoneValue(phone ?? "");
  }, [phone]);

  const [state, formAction, pending] = useActionState<Result | null, FormData>(
    async (prev, formData) => {
      const seq = (prev?.seq ?? 0) + 1;
      const rawEmail = isAdmin && formData.has("email") ? String(formData.get("email") ?? "") : null;
      const emailChanged =
        rawEmail !== null &&
        rawEmail.trim() !== (email ?? "") &&
        rawEmail.trim().toLowerCase().normalize("NFC") !== (email ?? "");

      const rawPhone = String(formData.get("phone") ?? "").trim();
      const phoneChanged = rawPhone !== (phone ?? "");
      const photo = formData.get("photo");
      const hasPhoto = photo instanceof File && photo.size > 0;
      const signature = formData.get("signature");
      const hasSignature = signature instanceof File && signature.size > 0;
      const profileChanged = phoneChanged || hasPhoto || hasSignature;

      if (!emailChanged && !profileChanged) {
        return { ok: true, changed: false, seq };
      }

      if (emailChanged) {
        const emailFd = new FormData();
        emailFd.set("userId", userId);
        emailFd.set("email", rawEmail);
        const emailResult = await updateUserEmailForm(null, emailFd);
        if (emailResult?.error) return { ok: false, error: emailResult.error, seq };
      }

      if (profileChanged) {
        const profileResult = await updateUserProfileForm(null, formData);
        if (profileResult?.error) {
          const message = emailChanged && t.emailSavedProfileError
            ? t.emailSavedProfileError.replace("{error}", profileResult.error)
            : profileResult.error;
          return { ok: false, error: message, seq };
        }
      }

      return { ok: true, changed: true, seq };
    },
    null,
  );
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [signatureError, setSignatureError] = useState<string | null>(null);
  const handledSeq = useRef(0);
  const { toast } = useToast();

  // The error of an earlier attempt belongs to that attempt: reopening starts clean.
  const [staleSeq, setStaleSeq] = useState(0);
  const showError = state !== null && !state.ok && state.seq !== staleSeq;
  const blocked = Boolean(photoError || signatureError);
  const close = useCallback(() => {
    setOpen(false);
    setPhotoError(null);
    setSignatureError(null);
  }, []);

  useEffect(() => {
    if (!state?.ok || state.seq === handledSeq.current) return;
    handledSeq.current = state.seq;
    formRef.current?.reset();
    if (state.changed) {
      toast({ message: t.savedChanges ?? t.saveProfile, variant: "success" });
    }
    setOpen(false);
  }, [state, t.savedChanges, t.saveProfile, toast]);

  const emailDescribedBy = [t.emailHint ? emailHintId : undefined, showError ? errorId : undefined]
    .filter(Boolean)
    .join(" ") || undefined;

  return (
    <>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() => {
          setStaleSeq(state?.seq ?? 0);
          setEmailValue(email ?? "");
          setPhoneValue(phone ?? "");
          setPhotoError(null);
          setSignatureError(null);
          formRef.current?.reset();
          setOpen(true);
        }}
      >
        <Pencil size={13} />
        <span>{t.editProfile}</span>
      </button>

      <Sheet
        open={open}
        onClose={close}
        title={t.editProfile}
        subtitle={memberName}
        closeLabel={t.close ?? "×"}
      >
        <ActionForm ref={formRef} onAction={formAction} pending={pending} className="flex flex-col gap-4">
          <input type="hidden" name="userId" value={userId} />

          {isAdmin && (
            <div className="form-group m-0">
              <label className="form-label" htmlFor={`member-email-${userId}`}>
                {t.emailLabel}
              </label>
              <input
                id={`member-email-${userId}`}
                name="email"
                type="email"
                required
                value={emailValue}
                onChange={(e) => setEmailValue(e.target.value)}
                autoComplete="email"
                aria-describedby={emailDescribedBy}
                aria-invalid={showError || undefined}
                className="input w-full mt-1"
              />
              {t.emailHint && (
                <p id={emailHintId} className="mono text-[0.75rem] text-[var(--steel)] mt-1.5 mb-0">
                  {t.emailHint}
                </p>
              )}
            </div>
          )}

          <div className="form-group m-0">
            <label className="form-label" htmlFor={`member-phone-${userId}`}>
              {t.phone}
            </label>
            <input
              id={`member-phone-${userId}`}
              name="phone"
              value={phoneValue}
              onChange={(e) => setPhoneValue(e.target.value)}
              maxLength={30}
              placeholder={t.phoneHint}
              inputMode="tel"
              autoComplete="tel"
              aria-describedby={showError ? errorId : undefined}
              aria-invalid={showError || undefined}
              className="input w-full mt-1"
            />
          </div>

          <FilePreviewField
            name="photo"
            accept="image/jpeg,image/png,image/webp"
            hint={t.photoHint}
            label={t.photo}
            kind="photo"
            currentUrl={photoUrl}
            currentLabel={t.currentPhoto}
            previewLabel={t.newPhotoPreview}
            t={t}
            onValidate={setPhotoError}
            formErrorId={showError ? errorId : undefined}
          />

          {canEditSignature && (
            <FilePreviewField
              name="signature"
              accept="image/png"
              hint={t.signatureHint}
              label={t.signature}
              kind="signature"
              currentUrl={signatureUrl}
              currentLabel={t.currentSignature}
              previewLabel={t.newSignaturePreview}
              t={t}
              onValidate={setSignatureError}
              formErrorId={showError ? errorId : undefined}
            />
          )}

          {showError && state && !state.ok && (
            <p id={errorId} role="alert" className="form-error m-0">
              {state.error}
            </p>
          )}

          <SubmitButton className="btn btn-accent w-full mt-1" disabled={blocked}>
            {t.saveProfile}
          </SubmitButton>
        </ActionForm>
      </Sheet>
    </>
  );
}
