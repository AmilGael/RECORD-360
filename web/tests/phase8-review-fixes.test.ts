import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { dictionaries } from "@/i18n/dictionaries";
import { asciiHeaderValue, missingSealResponse, SEAL_WARNING_HEADER } from "@/lib/report/params";
import { runConfirmAction, visibleDialogError, type ConfirmDialogState } from "@/components/confirm-dialog";
import { SealChip } from "@/components/seal-chip";

const APP_CSS = readFileSync(path.resolve(__dirname, "../src/app/app/raphel-app.css"), "utf8");
const GLOBALS_CSS = readFileSync(path.resolve(__dirname, "../src/app/globals.css"), "utf8");

describe("missingSealResponse header encoding", () => {
  it("keeps the full UTF-8 message in the body and writes printable ASCII to X-Seal-Warning", async () => {
    const notice = `${dictionaries.es.informes.noSealNotice} Año…`;
    const res = missingSealResponse(notice);
    expect(res.status).toBe(409);
    expect(await res.text()).toBe(notice);
    const header = res.headers.get(SEAL_WARNING_HEADER);
    expect(header).toBe(asciiHeaderValue(notice));
    expect(header).toMatch(/^[\x20-\x7e]+$/);
    expect(header).toContain("ningun PDF");
    expect(header).toContain("Ano");
  });
});

describe("ConfirmDialog state and close handling", () => {
  it("hides a previous error once the dialog closes and reopens", async () => {
    let session = 1;
    let closed = 0;
    const failed = await runConfirmAction(
      async () => ({ error: "No se pudo archivar." }),
      null,
      new FormData(),
      () => session,
      () => { closed++; },
    );
    expect(closed).toBe(0);
    expect(visibleDialogError(failed, session)).toBe("No se pudo archivar.");

    // Cancel / Escape then reopen increments the dialog session.
    session++;
    expect(visibleDialogError(failed, session)).toBeNull();
  });

  it("closes immediately when a fast or synchronous action succeeds", async () => {
    const session = 1;
    let closed = 0;
    const next = await runConfirmAction(
      () => undefined,
      null,
      new FormData(),
      () => session,
      () => { closed++; },
    );
    expect(next).toBeNull();
    expect(closed).toBe(1);
  });

  it("ignores a stale in-flight completion if the dialog was cancelled and reopened", async () => {
    let session = 1;
    let closed = 0;
    let resolveAction!: (value: { error: string } | null) => void;
    const slow = runConfirmAction(
      () => new Promise<{ error: string } | null>((resolve) => { resolveAction = resolve; }),
      null,
      new FormData(),
      () => session,
      () => { closed++; },
    );

    // User closes and reopens before the first request finishes.
    session = 3;
    resolveAction(null);
    await slow;
    expect(closed).toBe(0);

    let resolveError!: (value: { error: string }) => void;
    const prevSession = session;
    const slowErr = runConfirmAction(
      () => new Promise<{ error: string }>((resolve) => { resolveError = resolve; }),
      null,
      new FormData(),
      () => prevSession,
      () => { closed++; },
    );
    session = 5;
    resolveError({ error: "Error viejo" });
    const state: ConfirmDialogState = await slowErr;
    expect(visibleDialogError(state, session)).toBeNull();
  });
});

describe("SealChip digest selection and panel signatures styling", () => {
  it("wraps primary hash and extra value in separate .seal-digest spans and scopes user-select: all to them", () => {
    const html = renderToStaticMarkup(createElement(SealChip, {
      label: "Sello",
      hash: "aaa111",
      app: true,
      extra: { label: "Estado del Cuaderno", value: "bbb222" },
    }));
    expect(html).toContain('<span class="seal-digest">aaa111</span>');
    expect(html).toContain('Estado del Cuaderno: <span class="seal-digest">bbb222</span>');

    const sealHashRule = APP_CSS.match(/\.raphel-app\s+\.seal-hash\s*\{[^}]*\}/)?.[0] ?? "";
    expect(sealHashRule).not.toContain("user-select: all");
    expect(APP_CSS).toMatch(/\.raphel-app\s+\.seal-digest\s*\{[^}]*user-select:\s*all/);
  });

  it("styles .panel-signatures and .panel-signature inside .raphel-app", () => {
    expect(APP_CSS).toMatch(/\.raphel-app\s+\.panel-signatures\s*\{/);
    expect(APP_CSS).toMatch(/\.raphel-app\s+\.panel-signature\s*\{/);
  });

  it("scopes Tailwind scanning in globals.css to src/ so e2e screenshots never trigger dev rebuilds", () => {
    expect(GLOBALS_CSS.split("\n")[0]?.trim()).toBe('@import "tailwindcss" source("..");');
  });
});
