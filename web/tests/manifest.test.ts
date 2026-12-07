import { describe, expect, it } from "vitest";
import { GET } from "@/app/manifest.webmanifest/route";
import { appMetadata } from "@/lib/i18n/app-meta";

// R-22 (owner decision 4B): the tab title and the install name follow the app
// language. Browsers fetch the manifest without cookies, so its language is in
// the URL, and Spanish is the default.

const manifest = async (query = "") => {
  const res = GET(new Request(`http://test/manifest.webmanifest${query}`));
  expect(res.headers.get("Content-Type")).toBe("application/manifest+json");
  return res.json();
};

const COPY = {
  es: { title: "Raphel: la caja negra de tu obra", description: "Cada nota, foto y decisión de tu obra, registrada para siempre." },
  en: { title: "Raphel: the black box for your site", description: "Every note, photo and decision on your site, recorded for good." },
};

describe("PWA manifest", () => {
  it("is installable: standalone display, scope, icons, theme", async () => {
    const m = await manifest();
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe("/app");
    // Pins the install identity: the manifest URL now carries the language, and
    // an app installed before must stay the same app.
    expect(m.id).toBe("/app");
    expect(m.scope).toBe("/");
    expect(m.theme_color).toBe("#0b0b0c");
    // Chrome install criteria: 192 + 512 icons, plus a maskable one.
    const sizes = m.icons?.map((i: { sizes: string }) => i.sizes);
    expect(sizes).toContain("192x192");
    expect(sizes).toContain("512x512");
    expect(m.icons?.some((i: { purpose: string }) => i.purpose === "maskable")).toBe(true);
  });

  it.each([["", "es"], ["?lang=es", "es"], ["?lang=en", "en"], ["?lang=fr", "es"]] as const)(
    "names the app for %s",
    async (query, lang) => {
      const m = await manifest(query);
      expect(m.name).toBe(COPY[lang].title);
      expect(m.description).toBe(COPY[lang].description);
      expect(m.lang).toBe(lang);
      expect(m.short_name).toBe("Raphel");
    },
  );
});

describe("document metadata", () => {
  it.each(["es", "en"] as const)("follows the language (%s)", (lang) => {
    const meta = appMetadata(lang);
    expect(meta.title).toBe(COPY[lang].title);
    expect(meta.description).toBe(COPY[lang].description);
    expect(meta.appleWebApp).toMatchObject({ capable: true, title: "Raphel" });
    expect(meta.manifest).toBe(`/manifest.webmanifest?lang=${lang}`);
    expect(JSON.stringify(meta)).not.toMatch(/[–—]/);
  });
});
