"use client";

import { archiveUserForm, restoreUserForm } from "@/app/actions/admin";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Archive, RotateCw } from "@/components/icons";

type T = {
  archiveMember: string;
  archiveTitle: string;
  archiveConfirm: string;
  cancel: string;
  restoreMember: string;
  restoreConfirm: string;
  yes: string;
  no: string;
};

/**
 * ADMIN-only archive/restore control for a team row. Both actions confirm
 * consistently through ConfirmDialog; server actions remain the authority.
 */
export function ArchiveRestoreButton({
  userId,
  mode,
  name,
  role,
  t,
}: {
  userId: string;
  mode: "archive" | "restore";
  name: string;
  role: string;
  t: T;
}) {
  if (mode === "archive") {
    return (
      <ConfirmDialog
        action={archiveUserForm}
        fields={{ userId }}
        trigger={
          <>
            <Archive size={13} />
            <span>{t.archiveMember}</span>
          </>
        }
        triggerClassName="icon-action is-danger"
        title={t.archiveTitle.replace("{name}", name)}
        body={t.archiveConfirm.replace("{name}", name).replace("{role}", role)}
        confirmLabel={t.archiveMember}
        cancelLabel={t.cancel}
        variant="danger"
      />
    );
  }

  return (
    <ConfirmDialog
      action={restoreUserForm}
      fields={{ userId }}
      trigger={
        <>
          <RotateCw size={13} />
          <span>{t.restoreMember}</span>
        </>
      }
      triggerClassName="btn btn-ghost btn-sm"
      title={`${t.restoreMember}: ${name}`}
      body={t.restoreConfirm}
      confirmLabel={t.restoreMember}
      cancelLabel={t.cancel || t.no}
      variant="accent"
    />
  );
}
