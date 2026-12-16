import { FILE_MAX_BYTES } from "./cells";
import { budgetKindForType } from "@/lib/storage/upload-types";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const XLS = "application/vnd.ms-excel";
const CSV = "text/csv";
const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] as const;

function utf16leBytes(ascii: string): Uint8Array {
  const out = new Uint8Array(ascii.length * 2);
  for (let i = 0; i < ascii.length; i += 1) {
    out[i * 2] = ascii.charCodeAt(i);
    out[i * 2 + 1] = 0;
  }
  return out;
}

function containsSubarray(haystack: Uint8Array, needle: Uint8Array): boolean {
  if (needle.length === 0 || haystack.length < needle.length) return false;
  outer: for (let i = 0; i <= haystack.length - needle.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return true;
  }
  return false;
}

const ENCRYPTION_INFO_UTF16 = utf16leBytes("EncryptionInfo");
const ENCRYPTED_PACKAGE_UTF16 = utf16leBytes("EncryptedPackage");

export function isOle2Container(bytes: Uint8Array): boolean {
  if (bytes.byteLength < OLE2_MAGIC.length) return false;
  for (let i = 0; i < OLE2_MAGIC.length; i += 1) {
    if (bytes[i] !== OLE2_MAGIC[i]) return false;
  }
  return true;
}

/** True when a binary workbook carries OOXML encryption stream markers (ASCII or UTF-16LE). */
export function hasWorkbookEncryptionMarker(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, Math.min(bytes.length, 2_000_000));
  const head = new TextDecoder("latin1").decode(sample);
  if (head.includes("EncryptionInfo") || head.includes("EncryptedPackage")) return true;
  return containsSubarray(sample, ENCRYPTION_INFO_UTF16) || containsSubarray(sample, ENCRYPTED_PACKAGE_UTF16);
}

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
  if (contentType === CSV) {
    if (bytes.includes(0)) return "format";
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) return "format";
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf) return "format";
    return "ok";
  }
  if (contentType === XLSX) {
    // Password-protected .xlsx files are wrapped in an OLE2 Compound File container.
    if (isOle2Container(bytes) || hasWorkbookEncryptionMarker(bytes)) return "password";
    return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04 ? "ok" : "format";
  }
  if (contentType === XLS) {
    if (hasWorkbookEncryptionMarker(bytes)) return "password";
    return isOle2Container(bytes) ? "ok" : "format";
  }
  return "format";
}
