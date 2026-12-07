// PWA manifest. A route handler rather than app/manifest.ts, which cannot see
// the request: the language comes from ?lang= (see lib/i18n/app-meta.ts).
// Spanish when absent, which covers apps installed with the bare URL.
import { appManifest } from "@/lib/i18n/app-meta";

export function GET(req: Request): Response {
  const lang = new URL(req.url).searchParams.get("lang") === "en" ? "en" : "es";
  return new Response(JSON.stringify(appManifest(lang)), {
    headers: {
      "Content-Type": "application/manifest+json",
      "Cache-Control": "public, max-age=0, must-revalidate",
    },
  });
}
