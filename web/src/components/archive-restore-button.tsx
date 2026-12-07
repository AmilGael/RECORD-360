"use client";
import { useState } from "react";
import { archiveUserForm, restoreUserForm } from "@/app/actions/admin";
import { SubmitButton } from "@/components/submit-button";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { InlineActionForm } from "@/components/inline-action-form";

type T = {
  archiveMember: string; archiveTitle: string; archiveConfirm: string; cancel: string;
  restoreMember: string; restoreConfirm: string; yes: string; no: string;
};

/**
 * ADMIN-only archive/restore control for a team row (R3 WS2A). The server
 * actions (archiveUser/restoreUser, Agent 1) are the actual authority: this
 * is presentation only. Archiving asks in a dialog that names the person and
 * role; restoring confirms inline.
 */
export function ArchiveRestoreButton({ userId, mode, name, role, t }: {
  userId: string;
  mode: "archive" | "restore";
  name: string;
  role: string;
  t: T;
}) {
  const [confirming, setConfirming] = useState(false);

  if (mode === "archive") {
    return (
      <ConfirmDialog
        action={archiveUserForm}
        fields={{ userId }}
        trigger={t.archiveMember}
        triggerClassName="icon-action"
        title={t.archiveTitle.replace("{name}", name)}
        body={t.archiveConfirm.replace("{name}", name).replace("{role}", role)}
        confirmLabel={t.archiveMember}
        cancelLabel={t.cancel}
      />
    );
  }

  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)} className="icon-action">
        {t.restoreMember}
      </button>
    );
  }

  return (
    <InlineActionForm action={restoreUserForm} className="inline-confirm">
      <input type="hidden" name="userId" value={userId} />
      <span className="mono" style={{ fontSize: "0.75rem", color: "var(--accent-text, var(--accent-deep))" }}>{t.restoreConfirm}</span>
      <SubmitButton className="btn btn-accent" style={{ padding: "0.25rem 0.65rem", fontSize: "0.75rem" }}>{t.yes}</SubmitButton>
      <button type="button" onClick={() => setConfirming(false)} className="btn btn-ghost" style={{ padding: "0.25rem 0.65rem", fontSize: "0.75rem" }}>
        {t.no}
      </button>
    </InlineActionForm>
  );
}
