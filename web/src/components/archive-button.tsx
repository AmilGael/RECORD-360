import { archiveProject } from "@/app/actions/admin";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Archive } from "@/components/icons";

type T = { archive: string; title: string; body: string; cancel: string };

/** Archives an obra, after naming it in a confirmation. */
export function ArchiveButton({ projectId, name, t }: { projectId: string; name: string; t: T }) {
  return (
    <ConfirmDialog
      action={archiveProject}
      fields={{ projectId }}
      trigger={<><Archive size={11} />{t.archive}</>}
      triggerClassName="icon-action"
      title={t.title.replace("{name}", name)}
      body={t.body}
      confirmLabel={t.archive}
      cancelLabel={t.cancel}
    />
  );
}
