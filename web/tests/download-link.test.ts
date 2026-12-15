import { describe, expect, it } from "vitest";
import { filenameFrom, shouldUseNativeDownload } from "@/components/download-link";

describe("filenameFrom", () => {
  it("extracts a quoted filename", () => {
    expect(filenameFrom('attachment; filename="obra-reporte-2026.pdf"')).toBe("obra-reporte-2026.pdf");
    expect(filenameFrom('inline; filename="informe; final.pdf"')).toBe("informe; final.pdf");
  });

  it("extracts an unquoted filename", () => {
    expect(filenameFrom("attachment; filename=obra-reporte.pdf")).toBe("obra-reporte.pdf");
    expect(filenameFrom("attachment; filename=obra-reporte.pdf; size=1024")).toBe("obra-reporte.pdf");
  });

  it("prefers quoted filename over unquoted when both appear", () => {
    expect(filenameFrom('attachment; filename=plain.pdf; filename="quoted.pdf"')).toBe("quoted.pdf");
  });

  it("decodes RFC 5987 filename* without a language tag", () => {
    expect(filenameFrom("attachment; filename*=UTF-8''informe%20ni%C3%B1o.pdf")).toBe("informe niño.pdf");
    expect(filenameFrom('attachment; filename="ascii.pdf"; filename*=UTF-8\'\'espa%C3%B1ol.pdf')).toBe("español.pdf");
  });

  it("decodes RFC 5987 filename* with a language tag", () => {
    expect(filenameFrom("attachment; filename*=UTF-8'es'informe%20abril.pdf")).toBe("informe abril.pdf");
    expect(filenameFrom("attachment; filename*=utf-8'en-US'site%20report.pdf")).toBe("site report.pdf");
  });

  it("handles malformed percent-encoding without throwing", () => {
    expect(filenameFrom("attachment; filename*=UTF-8''bad%ZZ.pdf")).toBe("document.pdf");
    expect(filenameFrom('attachment; filename="safe.pdf"; filename*=UTF-8\'\'bad%E0%A4%A.pdf')).toBe("safe.pdf");
  });

  it("returns the fallback when the header is missing or has no usable filename", () => {
    expect(filenameFrom(null)).toBe("document.pdf");
    expect(filenameFrom(null, "reporte.pdf")).toBe("reporte.pdf");
    expect(filenameFrom("inline")).toBe("document.pdf");
    expect(filenameFrom('attachment; filename=""', "partida.pdf")).toBe("partida.pdf");
  });
});

describe("shouldUseNativeDownload", () => {
  const noStandalone = () => ({ matches: false });

  it("returns true for iOS user agents", () => {
    expect(
      shouldUseNativeDownload(
        { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", platform: "iPhone", maxTouchPoints: 5 },
        noStandalone,
      ),
    ).toBe(true);
    expect(
      shouldUseNativeDownload(
        { userAgent: "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)", platform: "iPad", maxTouchPoints: 5 },
        noStandalone,
      ),
    ).toBe(true);
  });

  it("returns true for iPadOS desktop mode (MacIntel with touch points)", () => {
    expect(
      shouldUseNativeDownload(
        { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 5 },
        noStandalone,
      ),
    ).toBe(true);
  });

  it("returns true in standalone PWA display mode", () => {
    expect(
      shouldUseNativeDownload(
        { userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/130.0", platform: "Linux armv8l", maxTouchPoints: 5 },
        (q) => ({ matches: q === "(display-mode: standalone)" }),
      ),
    ).toBe(true);
  });

  it("returns false for desktop browsers outside standalone mode", () => {
    expect(
      shouldUseNativeDownload(
        { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130.0", platform: "MacIntel", maxTouchPoints: 0 },
        noStandalone,
      ),
    ).toBe(false);
  });
});
