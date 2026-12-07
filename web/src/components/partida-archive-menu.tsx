"use client";

import { useRouter } from "next/navigation";
import { deletePartidaForm } from "@/app/actions/partida-crud";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { OverflowMenu } from "@/components/overflow-menu";

export function PartidaArchiveMenu({ partidaId, projectId, t }: {
  partidaId: string;
  projectId: string;
  t: { more: string; archive: string; title: string; body: string; typeLabel: string; cancel: string };
}) {
  const router = useRouter();

  return (
    <OverflowMenu label={t.more}>
      <ConfirmDialog
        action={async (prev, formData) => {
          const result = await deletePartidaForm(prev, formData);
          if (!result?.error) router.push(`/app/projects/${projectId}`);
          return result;
        }}
        fields={{ partidaId }}
        trigger={t.archive}
        title={t.title}
        body={t.body}
        confirmLabel={t.archive}
        cancelLabel={t.cancel}
        typedConfirmation={{ label: t.typeLabel, value: t.archive }}
        variant="danger"
      />
    </OverflowMenu>
  );
}
