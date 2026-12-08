import { updateCompanySealForm } from "@/app/actions/profile";
import { FileField } from "@/components/file-field";
import { Upload } from "@/components/icons";
import { InlineActionForm } from "@/components/inline-action-form";
import { SubmitButton } from "@/components/submit-button";

/**
 * Settings -> #empresa (ADMIN only): the company seal that lands on every
 * exported PDF. The page supplies the card, anchor and heading.
 */
export function CompanySealCard({
  sealKey,
  labels,
}: {
  sealKey: string | null;
  labels: {
    sealTitle: string;
    sealHint: string;
    noSeal: string;
    sealUpload: string;
    chooseFile: string;
    fileRequired: string;
  };
}) {
  return (
    <div>
      <h3 id="seal-title" className="form-label m-0 mb-1.5">{labels.sealTitle}</h3>
      <p id="seal-hint" className="mono text-[0.75rem] text-[var(--steel)] m-0 mb-3.5">{labels.sealHint}</p>
      <div className="flex items-center gap-4 flex-wrap">
        {sealKey ? (
          <div className="seal-preview-plate">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/media/${sealKey}`} alt={labels.sealTitle} />
          </div>
        ) : (
          <span className="mono text-[0.75rem] text-[var(--steel)]">{labels.noSeal}</span>
        )}
        <InlineActionForm
          action={updateCompanySealForm}
          className="inline-flex items-center gap-2.5 flex-wrap max-w-full"
        >
          <FileField
            name="seal"
            required
            requiredMessage={labels.fileRequired}
            accept="image/png"
            label={labels.chooseFile}
            aria-labelledby="seal-title"
            aria-describedby="seal-hint"
          />
          <SubmitButton className="btn btn-ghost btn-sm">
            <Upload size={13} />
            <span>{labels.sealUpload}</span>
          </SubmitButton>
        </InlineActionForm>
      </div>
    </div>
  );
}
