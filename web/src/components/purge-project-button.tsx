"use client";

import { purgeProjectForm } from "@/app/actions/admin";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Trash } from "@/components/icons";

type T = {
  purge: string;
  purgeConfirm: string;
  yes: string;
  no: string;
  cancel?: string;
  confirmTypeLabel?: string;
};

export function PurgeProjectButton({
  projectId,
  name,
  t,
}: {
  projectId: string;
  name?: string;
  t: T;
}) {
  const typedConfirmation = name
    ? {
        label: t.confirmTypeLabel ? `${t.confirmTypeLabel} (${name})` : name,
        value: name,
      }
    : undefined;

  return (
    <ConfirmDialog
      action={purgeProjectForm}
      fields={{ projectId }}
      trigger={
        <>
          <Trash size={13} />
          <span>{t.purge}</span>
        </>
      }
      triggerClassName="btn btn-danger-soft btn-sm"
      title={name ? `${t.purge}: ${name}` : t.purge}
      body={t.purgeConfirm}
      confirmLabel={t.purge}
      cancelLabel={t.cancel ?? t.no}
      typedConfirmation={typedConfirmation}
      variant="danger"
    />
  );
}
