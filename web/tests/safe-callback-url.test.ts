import { describe, expect, it } from "vitest";
import { safeCallbackUrl } from "@/app/login/safe-callback-url";

describe("safeCallbackUrl", () => {
  it("keeps same-origin paths under /app with query and hash", () => {
    expect(safeCallbackUrl("/app")).toBe("/app");
    expect(safeCallbackUrl("/app/projects/abc?tab=planos#top")).toBe("/app/projects/abc?tab=planos#top");
  });

  it("falls back to /app for missing or non-string input", () => {
    expect(safeCallbackUrl(undefined)).toBe("/app");
    expect(safeCallbackUrl("")).toBe("/app");
    expect(safeCallbackUrl(["/app/pending", "/app"])).toBe("/app");
  });

  it("rejects other origins and protocol-relative URLs", () => {
    expect(safeCallbackUrl("https://evil.example/app")).toBe("/app");
    expect(safeCallbackUrl("//evil.example/app")).toBe("/app");
    expect(safeCallbackUrl("javascript:alert(1)")).toBe("/app");
  });

  it("rejects raw backslashes before the parser can turn them into slashes", () => {
    expect(safeCallbackUrl("/\\evil.example/app")).toBe("/app");
    expect(safeCallbackUrl("/app\\..\\admin")).toBe("/app");
  });

  it("rejects control characters the parser would strip", () => {
    expect(safeCallbackUrl("/a\tpp")).toBe("/app");
    expect(safeCallbackUrl("/app/\npending")).toBe("/app");
    expect(safeCallbackUrl("/app\u0000")).toBe("/app");
    expect(safeCallbackUrl("/app\u007f")).toBe("/app");
  });

  it("validates the normalized path, not the raw prefix", () => {
    expect(safeCallbackUrl("/app/../admin")).toBe("/app");
    expect(safeCallbackUrl("/app/%2e%2e/admin")).toBe("/app");
    expect(safeCallbackUrl("/application")).toBe("/app");
    expect(safeCallbackUrl("/admin/../app/pending")).toBe("/app/pending");
  });
});
