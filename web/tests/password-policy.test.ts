import { describe, expect, it } from "vitest";
import { validatePassword, MIN_PASSWORD_LENGTH, MAX_PASSWORD_BYTES } from "@/lib/auth/password-policy";

describe("validatePassword", () => {
  it("rejects passwords shorter than the minimum", () => {
    expect(validatePassword("short")).toEqual({ ok: false, key: "passwordTooShort" });
  });
  it("accepts passwords at the minimum length", () => {
    expect(validatePassword("x".repeat(MIN_PASSWORD_LENGTH)).ok).toBe(true);
  });
  it("accepts passwords up to 72 UTF-8 bytes and rejects over 72 UTF-8 bytes", () => {
    expect(validatePassword("a".repeat(MAX_PASSWORD_BYTES)).ok).toBe(true);
    expect(validatePassword("ñ".repeat(36)).ok).toBe(true);
    expect(validatePassword("a".repeat(MAX_PASSWORD_BYTES + 1))).toEqual({ ok: false, key: "passwordTooLong" });
    expect(validatePassword("ñ".repeat(37))).toEqual({ ok: false, key: "passwordTooLong" });
  });
});
