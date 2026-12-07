import path from "node:path";
import { ALLOWED } from "./upload-types";

export { attachmentKindForType, extensionForType } from "./upload-types";

const EXT_TO_TYPE: Record<string, string> = Object.fromEntries(
  Object.entries(ALLOWED).map(([type, { ext }]) => [ext, type]),
);

/** Content-Type for a stored key, derived from its extension, or undefined. */
export function contentTypeForKey(key: string): string | undefined {
  const ext = path.extname(path.basename(key)).toLowerCase();
  return EXT_TO_TYPE[ext];
}
