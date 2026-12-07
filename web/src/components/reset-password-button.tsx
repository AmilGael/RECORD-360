"use client";

import { resetUserPasswordForm } from "@/app/actions/admin";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Key } from "@/components/icons";

type T = {
  resetPw: string;
  resetConfirm: string;
  yes: string;
  no: string;
  cancel?: string;
};

export function ResetPasswordButton({
  userId,
  name,
  t,
}: {
  userId: string;
  name?: string;
  t: T;
}) {
  return (
    <ConfirmDialog
      action={resetUserPasswordForm}
      fields={{ userId }}
      trigger={
        <>
          <Key size={13} />
          <span>{t.resetPw}</span>
        </>
      }
      triggerClassName="icon-action"
      title={name ? `${t.resetPw}: ${name}` : t.resetPw}
      body={t.resetConfirm}
      confirmLabel={t.resetPw}
      cancelLabel={t.cancel ?? t.no}
    />
  );
}
