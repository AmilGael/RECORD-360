"use client";
import { deleteSegmentForm } from "@/app/actions/admin";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Trash } from "@/components/icons";

type T = { deleteBloque: string; deleteBloqueConfirm: string; yes: string; no: string };

export function DeleteSegmentButton({ segmentId, t }: { segmentId: string; t: T }) {
  return (
    <ConfirmDialog
      action={deleteSegmentForm}
      fields={{ segmentId }}
      trigger={
        <>
          <Trash size={14} />
          {t.deleteBloque}
        </>
      }
      triggerClassName="btn btn-danger-soft"
      title={t.deleteBloque}
      body={t.deleteBloqueConfirm}
      confirmLabel={t.deleteBloque}
      cancelLabel={t.no}
      variant="danger"
    />
  );
}
