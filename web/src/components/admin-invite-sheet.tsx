"use client";

import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { ActionForm } from "@/components/action-form";
import { Plus } from "@/components/icons";
import { Sheet } from "@/components/sheet";
import { SubmitButton } from "@/components/submit-button";
import { RadioCardGroup } from "@/components/ui/segmented-control";
import { useToast } from "@/components/ui/toast";
import type { FormError } from "@/lib/errors/form-result";

export type RoleOption = {
  value: "ADMIN" | "MANAGER" | "SUPERVISOR" | "RESIDENT";
  title: string;
  description: string;
};

export type AdminInviteSheetCopy = {
  inviteCta: string;
  inviteTitle: string;
  name: string;
  memberNamePlaceholder: string;
  email: string;
  emailPlaceholder: string;
  selectRole: string;
  create: string;
  close: string;
  inviteSent: string;
};

type InviteState =
  | { status: "idle"; seq: number }
  | { status: "ok"; seq: number }
  | { status: "error"; message: string; seq: number };

export function AdminInviteSheet({
  action,
  roles,
  t,
}: {
  action: (prev: FormError | null, formData: FormData) => Promise<FormError | null>;
  roles: RoleOption[];
  t: AdminInviteSheetCopy;
}) {
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const handledSeq = useRef(0);
  const { toast } = useToast();

  const [state, formAction, pending] = useActionState<InviteState, FormData>(
    async (prev, formData) => {
      const result = await action(null, formData);
      const seq = prev.seq + 1;
      if (result?.error) return { status: "error", message: result.error, seq };
      return { status: "ok", seq };
    },
    { status: "idle", seq: 0 },
  );

  // The error of an earlier attempt belongs to that attempt: reopening starts clean.
  const [staleSeq, setStaleSeq] = useState(0);
  const showError = state.status === "error" && state.seq !== staleSeq;
  const close = useCallback(() => setOpen(false), []);
  const openSheet = () => {
    setStaleSeq(state.seq);
    setOpen(true);
  };

  useEffect(() => {
    if (state.status !== "ok" || state.seq === handledSeq.current) return;
    handledSeq.current = state.seq;
    toast({ message: t.inviteSent, variant: "success" });
    setOpen(false);
    setFormKey((k) => k + 1);
  }, [state, t.inviteSent, toast]);

  return (
    <>
      <button type="button" className="btn btn-accent" onClick={openSheet}>
        <Plus size={15} />
        <span>{t.inviteCta}</span>
      </button>

      <Sheet
        open={open}
        onClose={close}
        title={t.inviteTitle}
        closeLabel={t.close}
        size="lg"
      >
        <ActionForm key={formKey} onAction={formAction} pending={pending} className="flex flex-col gap-4">
          {showError && state.status === "error" && (
            <p role="alert" className="form-error m-0">
              {state.message}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="form-group m-0">
              <label className="form-label" htmlFor="team-name">
                {t.name}
              </label>
              <input
                id="team-name"
                name="name"
                placeholder={t.memberNamePlaceholder}
                required
                className="input w-full mt-1"
              />
            </div>

            <div className="form-group m-0">
              <label className="form-label" htmlFor="team-email">
                {t.email}
              </label>
              <input
                id="team-email"
                name="email"
                type="email"
                placeholder={t.emailPlaceholder}
                required
                className="input w-full mt-1"
              />
            </div>
          </div>

          <div className="form-group m-0">
            <span className="form-label block mb-2">{t.selectRole}</span>
            <RadioCardGroup
              name="role"
              defaultValue="RESIDENT"
              columns={2}
              required
              ariaLabel={t.selectRole}
              options={roles.map((r) => ({
                value: r.value,
                title: r.title,
                description: r.description,
              }))}
            />
          </div>

          <SubmitButton className="btn btn-accent w-full mt-1">{t.create}</SubmitButton>
        </ActionForm>
      </Sheet>
    </>
  );
}
