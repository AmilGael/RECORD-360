"use client";

import { useActionState, useEffect, useId, useRef } from "react";
import { updateNotificationPrefsForm } from "@/app/actions/notification-prefs";
import { ActionForm } from "@/components/action-form";
import { MUTABLE_EVENT_KEYS, type MutableEventKey } from "@/lib/notifications/event-keys";
import { SubmitButton } from "@/components/submit-button";
import { useToast } from "@/components/ui/toast";

export type NotificationPrefsLabels = {
  intro: string;
  always: string;
  groupLabel: string;
  save: string;
  saving: string;
  savedChanges: string;
  mute: Record<MutableEventKey, string>;
};

type Result =
  | { ok: true; seq: number }
  | { ok: false; error: string; seq: number };

async function submitPrefs(prev: Result | null, formData: FormData): Promise<Result> {
  const result = await updateNotificationPrefsForm(null, formData);
  const seq = (prev?.seq ?? 0) + 1;
  if (result?.error) return { ok: false, error: result.error, seq };
  return { ok: true, seq };
}

/**
 * Settings -> #notificaciones. One checkbox per mutable activity event; the
 * page passes the user's current `mutedEventKeys`. Saving posts one `muted`
 * value per checked box (nothing checked unmutes everything).
 */
export function NotificationPrefsForm({ muted, labels }: { muted: string[]; labels: NotificationPrefsLabels }) {
  const [state, formAction, pending] = useActionState<Result | null, FormData>(submitPrefs, null);
  const handledSeq = useRef(0);
  const introId = useId();
  const alwaysId = useId();
  const errorId = useId();
  const { toast } = useToast();
  const mutedSet = new Set(muted);
  const hasError = Boolean(state && !state.ok);

  useEffect(() => {
    if (!state?.ok || state.seq === handledSeq.current) return;
    handledSeq.current = state.seq;
    toast({ message: labels.savedChanges, variant: "success" });
  }, [state, labels.savedChanges, toast]);

  const describedBy = [introId, alwaysId, hasError ? errorId : undefined].filter(Boolean).join(" ");

  return (
    <ActionForm onAction={formAction} pending={pending} className="grid gap-3.5">
      <p id={introId} className="m-0 text-sm">{labels.intro}</p>
      <fieldset
        className="grid gap-2 m-0 p-0 border-0"
        aria-describedby={describedBy}
        aria-invalid={hasError || undefined}
      >
        <legend className="form-label mb-1.5">{labels.groupLabel}</legend>
        {MUTABLE_EVENT_KEYS.map((key) => (
          <label key={key} className="settings-check-option inline-flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" name="muted" value={key} defaultChecked={mutedSet.has(key)} />
            <span>{labels.mute[key]}</span>
          </label>
        ))}
      </fieldset>
      <p id={alwaysId} className="m-0 text-[0.8125rem] text-[var(--steel)]">{labels.always}</p>
      {hasError && state && !state.ok && (
        <p id={errorId} role="alert" className="form-error m-0">
          {state.error}
        </p>
      )}
      <div>
        <SubmitButton className="btn btn-ink btn-sm" pendingLabel={labels.saving}>
          {labels.save}
        </SubmitButton>
      </div>
    </ActionForm>
  );
}
