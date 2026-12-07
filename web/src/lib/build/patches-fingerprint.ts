import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

/** Changes whenever a patch-package patch is added, removed or edited. Build-time only. */
export function patchesFingerprint(dir: string): string {
  if (!existsSync(dir)) return "none";
  const hash = createHash("sha256");
  for (const name of readdirSync(dir).sort()) {
    hash.update(name).update("\0").update(readFileSync(path.join(dir, name))).update("\0");
  }
  return hash.digest("hex").slice(0, 16);
}
