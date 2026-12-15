import { FILE_MAX_BYTES } from "./cells";
import { budgetKindForType } from "@/lib/storage/upload-types";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const XLS = "application/vnd.ms-excel";
const CSV = "text/csv";

export function budgetContentType(fileName: string, declared: string): string | null {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  const fromName = ext === "xlsx" ? XLSX : ext === "xls" ? XLS : ext === "csv" ? CSV : null;
  if (!fromName) return null;
  if (!declared || declared === "application/octet-stream") return fromName;
  return budgetKindForType(declared) ? declared : null;
}

/** Rejects a bad spreadsheet before it is stored as evidence. */
export function inspectBudgetBytes(bytes: Uint8Array, contentType: string): "ok" | "password" | "format" | "size" {
  if (bytes.byteLength === 0 || bytes.byteLength > FILE_MAX_BYTES) return "size";
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, Math.min(bytes.length, 2_000_000)));
  if (head.includes("EncryptionInfo") || head.includes("EncryptedPackage")) return "password";
  if (contentType === XLSX) {
    return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04 ? "ok" : "format";
  }
  if (contentType === XLS) {
    return bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0 ? "ok" : "format";
  }
  if (contentType === CSV) {
    if (bytes.includes(0)) return "format";
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) return "format";
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf) return "format";
    return "ok";
  }
  return "format";
}
