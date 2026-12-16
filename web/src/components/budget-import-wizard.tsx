"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { BudgetGrid, ColumnMap, DecimalMark } from "@/lib/budget/cells";
import { fold } from "@/lib/budget/cells";
import { parseSheet, parseWorkbook, type ReviewRow, type SheetParse } from "@/lib/budget/parse";
import { previewDecimal } from "@/lib/budget/quantity";
import { BudgetReadError, readBudgetBytes } from "@/lib/budget/read";
import { budgetContentType } from "@/lib/budget/file";
import {
  finalizeBudgetUpload,
  importBudget,
  storeBudgetFile,
  undoBudgetImport,
  type BudgetLineInput,
} from "@/app/actions/budget-import";
import type { BudgetFactCopy } from "@/components/budget-facts";

type Copy = BudgetFactCopy & {
  title: string;
  intro: string;
  file: string;
  uploading: string;
  sameFile: string;
  continue: string;
  decimalTitle: string;
  decimalDot: string;
  decimalComma: string;
  decimalPreview: string;
  decimalUnreadable: string;
  sheetsTitle: string;
  sheetHidden: string;
  sheetEmpty: string;
  sheetSummary: string;
  mapTitle: string;
  headerRow: string;
  colCode: string;
  colDescription: string;
  colUnit: string;
  colQuantity: string;
  colNone: string;
  noHeader: string;
  reviewTitle: string;
  useChapters: string;
  omitted: string;
  confirm: string;
  confirming: string;
  created: string;
  undo: string;
  undoing: string;
  undone: string;
  undoUnavailable: string;
  closedBlock: string;
  newBlock: string;
  warnings: Record<string, string>;
};

type SegmentChoice = { id: string; name: string; closedAt: string | null };

type DraftLine = ReviewRow & { include: boolean; partidaName: string };

const ROLES = ["code", "description", "unit", "quantity"] as const;

async function readGrids(file: File): Promise<BudgetGrid[]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return readBudgetBytes(bytes, file.name, async () => {
    const loaded = await import("xlsx");
    return loaded as never;
  });
}

function columnCount(grid: BudgetGrid): number {
  return grid.rows.reduce((max, row) => Math.max(max, row.length), 0);
}

export function BudgetImportWizard({
  projectId,
  canUndo,
  segments,
  undo,
  t,
  errors,
}: {
  projectId: string;
  canUndo: boolean;
  segments: SegmentChoice[];
  undo: { importId: string; reason: string | null } | null;
  t: Copy;
  errors: Record<string, string>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [grids, setGrids] = useState<BudgetGrid[] | null>(null);
  const [decimal, setDecimal] = useState<DecimalMark | null>(null);
  const [documentId, setDocumentId] = useState<string | null>(null);
  const [sameFile, setSameFile] = useState(false);
  const [acceptedSame, setAcceptedSame] = useState(false);
  const [sheets, setSheets] = useState<SheetParse[]>([]);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [step, setStep] = useState<"pick" | "sheets" | "review" | "done">("pick");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [useChapters, setUseChapters] = useState(false);
  const [destinations, setDestinations] = useState<Record<string, { segmentId: string | null; segmentName: string }>>({});
  const [created, setCreated] = useState<{ importId: string; count: number } | null>(null);
  const [undone, setUndone] = useState(false);

  const samples = useMemo(() => {
    if (!grids) return [];
    return parseWorkbook(grids).decimalSamples;
  }, [grids]);
  const needsDecimal = Boolean(grids) && decimal == null && samples.length > 0;

  async function onFile(file: File) {
    setError(null);
    setBusy(t.uploading);
    setFileName(file.name);
    try {
      const contentType = budgetContentType(file.name, file.type);
      if (!contentType) {
        setError(errors.budgetFileType ?? "");
        return;
      }
      const nextGrids = await readGrids(file);
      const parsed = parseWorkbook(nextGrids);
      setGrids(nextGrids);
      setDecimal(parsed.decimal);
      setSheets(parsed.sheets);
      setChecked(Object.fromEntries(parsed.sheets.map((sheet) => [sheet.name, sheet.checked])));

      const presign = await fetch("/api/uploads/budget/presign", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId, contentType, size: file.size }),
      });
      const payload = await presign.json() as { direct?: boolean; url?: string; key?: string; exp?: number; token?: string; error?: string };
      if (!presign.ok) {
        setError(payload.error ?? errors.generic ?? "");
        return;
      }
      if (payload.direct && payload.url && payload.key && payload.token && payload.exp) {
        const put = await fetch(payload.url, { method: "PUT", headers: { "content-type": contentType }, body: file });
        if (!put.ok) {
          setError(errors.uploadFailed ?? "");
          return;
        }
        const sha256 = await digest(file);
        const saved = await finalizeBudgetUpload({
          projectId, key: payload.key, fileType: "SPREADSHEET", exp: payload.exp, token: payload.token, sha256, fileName: file.name,
        });
        if (!saved.ok) {
          setError(errors[saved.errorKey] ?? "");
          return;
        }
        setDocumentId(saved.documentId);
        setSameFile(saved.alreadyImported);
      } else {
        const saved = await storeBudgetFile(projectId, file);
        if (!saved.ok) {
          setError(errors[saved.errorKey] ?? "");
          return;
        }
        setDocumentId(saved.documentId);
        setSameFile(saved.alreadyImported);
      }
      setAcceptedSame(false);
      setStep(parsed.needsDecimal ? "pick" : "sheets");
    } catch (err) {
      if (err instanceof BudgetReadError) {
        const key = err.code === "password" ? "budgetPassword" : err.code === "size" ? "budgetFileTooBig" : "budgetFileType";
        setError(errors[key] ?? "");
      } else {
        setError(errors.budgetFileType ?? "");
      }
    } finally {
      setBusy(null);
    }
  }

  function chooseDecimal(mark: DecimalMark) {
    if (!grids) return;
    setDecimal(mark);
    const parsed = parseWorkbook(grids, { decimal: mark });
    setSheets(parsed.sheets);
    setChecked(Object.fromEntries(parsed.sheets.map((sheet) => [sheet.name, sheet.checked])));
    setStep("sheets");
  }

  function remap(name: string, headerRow: number, mapping: ColumnMap) {
    if (!grids || !decimal) return;
    const grid = grids.find((item) => item.name === name);
    if (!grid) return;
    const next = parseSheet(grid, decimal, { headerRow, mapping });
    setSheets((current) => current.map((sheet) => (sheet.name === name ? next : sheet)));
  }

  function openReview() {
    const selected = sheets.filter((sheet) => checked[sheet.name]);
    const next: DraftLine[] = selected.flatMap((sheet) => sheet.rows
      .filter((row) => row.role === "item" || row.role === "subline" || row.role === "chapter" || row.role === "total" || row.role === "error" || row.role === "heading" || row.role === "label" || row.role === "level")
      .map((row) => ({ ...row, include: row.checked, partidaName: row.name })));
    const groups = [...new Set(next.filter((row) => row.include && (row.role === "item" || row.role === "subline")).map((row) => row.bloque))];
    const dest: Record<string, { segmentId: string | null; segmentName: string }> = {};
    for (const name of groups) {
      const open = segments.find((segment) => !segment.closedAt && fold(segment.name) === fold(name));
      dest[name] = open ? { segmentId: open.id, segmentName: open.name } : { segmentId: null, segmentName: name };
    }
    setDestinations(dest);
    setLines(next);
    setStep("review");
  }

  const omitted = sheets.filter((sheet) => checked[sheet.name]).flatMap((sheet) => sheet.omitted);
  const groups = useMemo(() => {
    const names = [...new Set(lines.map((line) => line.bloque))];
    return names.map((name) => ({ name, rows: lines.filter((line) => line.bloque === name) }));
  }, [lines]);

  async function confirm() {
    if (!documentId) return;
    setBusy(t.confirming);
    setError(null);
    const payload: BudgetLineInput[] = lines
      .filter((line) => line.include && (line.role === "item" || line.role === "subline"))
      .map((line) => {
        const dest = destinations[line.bloque] ?? { segmentId: null, segmentName: line.bloque };
        return {
          segmentId: dest.segmentId,
          segmentName: dest.segmentName,
          name: line.partidaName,
          budgetCode: line.code,
          budgetDescription: line.budgetDescription,
          budgetUnit: line.unit,
          budgetQuantity: line.quantity == null ? null : String(line.quantity),
          budgetSource: line.source,
          tags: useChapters && line.chapter ? [line.chapter] : [],
        };
      });
    const result = await importBudget({ projectId, documentId, lines: payload });
    setBusy(null);
    if (!result.ok) {
      setError(errors[result.errorKey] ?? "");
      return;
    }
    setCreated({ importId: result.importId, count: result.count });
    setStep("done");
  }

  async function runUndo(importId: string) {
    setBusy(t.undoing);
    setError(null);
    const result = await undoBudgetImport(importId);
    setBusy(null);
    if (!result.ok) {
      setError(errors[result.errorKey] ?? "");
      return;
    }
    setUndone(true);
  }

  const blockedGroup = Object.entries(destinations).some(([name, dest]) => {
    if (dest.segmentId) return false;
    return segments.some((segment) => segment.closedAt && fold(segment.name) === fold(name))
      && !segments.some((segment) => !segment.closedAt && fold(segment.name) === fold(dest.segmentName));
  });

  return (
    <div className="card budget-import">
      <h1 className="h-lg">{t.title}</h1>
      <p className="text-sm">{t.intro}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      {undone && <p role="status">{t.undone}</p>}
      {undo && !created && !undone && (
        <p className="text-sm">
          {undo.reason ? `${t.undoUnavailable} ${errors[undo.reason] ?? ""}` : null}
          {!undo.reason && <button type="button" className="btn btn-ghost" disabled={Boolean(busy)} onClick={() => runUndo(undo.importId)}>{busy === t.undoing ? t.undoing : t.undo}</button>}
        </p>
      )}

      {step === "pick" && (
        <label className="form-label">
          {t.file}
          <input
            className="input"
            type="file"
            accept=".xlsx,.xls,.csv,text/csv"
            disabled={Boolean(busy)}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void onFile(file);
            }}
          />
        </label>
      )}
      {busy === t.uploading && <p>{t.uploading}</p>}

      {needsDecimal && grids && (
        <fieldset>
          <legend className="form-label">{t.decimalTitle}</legend>
          {samples.slice(0, 3).map((sample) => {
            const preview = previewDecimal(sample);
            return (
              <p key={sample} className="text-sm">
                {t.decimalPreview.replace("{sample}", sample).replace("{value}", `${t.decimalDot} ${preview.dot ?? t.decimalUnreadable} / ${t.decimalComma} ${preview.comma ?? t.decimalUnreadable}`)}
              </p>
            );
          })}
          <button type="button" className="btn" onClick={() => chooseDecimal("dot")}>{t.decimalDot}</button>
          <button type="button" className="btn" onClick={() => chooseDecimal("comma")}>{t.decimalComma}</button>
        </fieldset>
      )}

      {sameFile && !acceptedSame && documentId && !needsDecimal && (
        <div>
          <p role="status">{t.sameFile}</p>
          <button type="button" className="btn btn-ink" onClick={() => { setAcceptedSame(true); setStep("sheets"); }}>{t.continue}</button>
        </div>
      )}

      {step === "sheets" && !needsDecimal && (acceptedSame || !sameFile) && (
        <div>
          <h2 className="h-sm">{t.sheetsTitle}</h2>
          {sheets.map((sheet) => (
            <div key={sheet.name} className="budget-sheet">
              <label>
                <input
                  type="checkbox"
                  checked={Boolean(checked[sheet.name])}
                  onChange={(event) => setChecked((current) => ({ ...current, [sheet.name]: event.target.checked }))}
                />
                {sheet.name}
                {sheet.hidden ? ` (${t.sheetHidden})` : ""}
                {sheet.empty ? ` (${t.sheetEmpty})` : ""}
                {sheet.summary ? ` (${t.sheetSummary})` : ""}
              </label>
              {checked[sheet.name] && grids && (
                <div>
                  {sheet.headerRow == null && <p className="text-sm">{t.noHeader}</p>}
                  <label className="form-label">
                    {t.headerRow}
                    <select
                      className="input"
                      value={sheet.headerRow ?? 0}
                      onChange={(event) => remap(sheet.name, Number(event.target.value), sheet.mapping)}
                    >
                      {sheet.preview.map((row, index) => (
                        <option key={index} value={index}>{index + 1}. {row.filter(Boolean).slice(0, 4).join(" | ")}</option>
                      ))}
                    </select>
                  </label>
                  <div className="budget-map">
                    {ROLES.map((role) => (
                      <label key={role} className="form-label">
                        {t[role === "code" ? "colCode" : role === "description" ? "colDescription" : role === "unit" ? "colUnit" : "colQuantity"]}
                        <select
                          className="input"
                          value={sheet.mapping[role] ?? ""}
                          onChange={(event) => {
                            const value = event.target.value === "" ? null : Number(event.target.value);
                            remap(sheet.name, sheet.headerRow ?? 0, { ...sheet.mapping, [role]: value });
                          }}
                        >
                          <option value="">{t.colNone}</option>
                          {Array.from({ length: columnCount(grids.find((grid) => grid.name === sheet.name) ?? { name: sheet.name, rows: [] }) }, (_, index) => (
                            <option key={index} value={index}>{index + 1}</option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
          <button type="button" className="btn btn-ink" onClick={openReview}>{t.reviewTitle}</button>
        </div>
      )}

      {step === "review" && (
        <div>
          <h2 className="h-sm">{t.reviewTitle}</h2>
          <label>
            <input type="checkbox" checked={useChapters} onChange={(event) => setUseChapters(event.target.checked)} />
            {t.useChapters}
          </label>
          {groups.map((group) => {
            const included = group.rows.filter((row) => row.include && (row.role === "item" || row.role === "subline")).length;
            const closed = segments.find((segment) => segment.closedAt && fold(segment.name) === fold(group.name));
            const open = segments.find((segment) => !segment.closedAt && fold(segment.name) === fold(group.name));
            return (
              <details key={group.name}>
                <summary>{group.name} ({included})</summary>
                {closed && !open && (
                  <label className="form-label">
                    {t.closedBlock}
                    <select
                      className="input"
                      value={destinations[group.name]?.segmentId ?? ""}
                      onChange={(event) => {
                        const id = event.target.value;
                        if (!id) {
                          setDestinations((current) => ({ ...current, [group.name]: { segmentId: null, segmentName: group.name } }));
                          return;
                        }
                        const segment = segments.find((item) => item.id === id);
                        setDestinations((current) => ({ ...current, [group.name]: { segmentId: id, segmentName: segment?.name ?? group.name } }));
                      }}
                    >
                      <option value="">{t.newBlock}</option>
                      {segments.filter((segment) => !segment.closedAt).map((segment) => (
                        <option key={segment.id} value={segment.id}>{segment.name}</option>
                      ))}
                    </select>
                  </label>
                )}
                {group.rows.map((row) => (
                  <div key={`${row.sheet}-${row.row}`}>
                    {(row.role === "item" || row.role === "subline") ? (
                      <label>
                        <input
                          type="checkbox"
                          checked={row.include}
                          onChange={(event) => setLines((current) => current.map((line) => line.sheet === row.sheet && line.row === row.row ? { ...line, include: event.target.checked } : line))}
                        />
                        <input
                          className="input"
                          aria-label={row.partidaName}
                          value={row.partidaName}
                          onChange={(event) => setLines((current) => current.map((line) => line.sheet === row.sheet && line.row === row.row ? { ...line, partidaName: event.target.value } : line))}
                        />
                      </label>
                    ) : (
                      <p className="text-sm">{row.code} {row.description}</p>
                    )}
                    {row.warnings.map((warning) => <p key={warning} className="text-sm">{t.warnings[warning] ?? warning}</p>)}
                  </div>
                ))}
              </details>
            );
          })}
          {omitted.length > 0 && (
            <details>
              <summary>{t.omitted.replace("{count}", String(omitted.length))}</summary>
              {omitted.map((row) => <p key={`${row.sheet}-${row.row}`} className="text-sm">{row.sheet} {row.row}</p>)}
            </details>
          )}
          <button type="button" className="btn btn-ink" disabled={Boolean(busy) || blockedGroup || lines.every((line) => !line.include)} onClick={() => void confirm()}>
            {busy === t.confirming ? t.confirming : t.confirm}
          </button>
        </div>
      )}

      {step === "done" && created && (
        <div>
          <p role="status">{undone ? t.undone : t.created.replace("{count}", String(created.count))}</p>
          {!undone && (
            <p>
              <Link href={`/app/projects/${projectId}`}>{fileName}</Link>
            </p>
          )}
          {!undone && canUndo && (
            <button type="button" className="btn btn-ghost" disabled={Boolean(busy)} onClick={() => void runUndo(created.importId)}>
              {busy === t.undoing ? t.undoing : t.undo}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

async function digest(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
