// The words the browser and the operating system show for the app: tab title,
// meta description and install name, in the app's language (owner decision 4B).
import type { Metadata, MetadataRoute } from "next";
import { dictionaries, type Lang } from "@/i18n/dictionaries";

const SHORT_NAME = "Raphel";

export function appMetadata(lang: Lang): Metadata {
  const t = dictionaries[lang].appMeta;
  return {
    title: t.title,
    description: t.description,
    appleWebApp: { capable: true, title: SHORT_NAME, statusBarStyle: "black-translucent" },
    // Browsers fetch the manifest without cookies and may cache it, so the
    // language is part of the URL.
    manifest: `/manifest.webmanifest?lang=${lang}`,
    icons: { apple: "/apple-touch-icon.png" },
  };
}

/** Makes Raphel installable to a phone or desktop home screen for on-site use. */
export function appManifest(lang: Lang): MetadataRoute.Manifest {
  const t = dictionaries[lang].appMeta;
  return {
    // The identity of the installed app. It is what start_url gave before, so
    // apps already installed are not taken for a different one.
    id: "/app",
    lang,
    name: t.title,
    short_name: SHORT_NAME,
    description: t.description,
    start_url: "/app",
    scope: "/",
    display: "standalone",
    background_color: "#0b0b0c",
    theme_color: "#0b0b0c",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
