import { describe, expect, it } from "vitest";
import { datetimeLocalValue, validateClientReminder } from "@/lib/time/local-input";
import { hasRecoverableReminder } from "@/lib/offline/capture-status";

describe("validateClientReminder", () => {
  const now = new Date(2026, 5, 10, 14, 30, 0).getTime();

  it("allows empty or whitespace-only values", () => {
    expect(validateClientReminder("", now)).toEqual({ ok: true, iso: null });
    expect(validateClientReminder("   ", now)).toEqual({ ok: true, iso: null });
  });

  it("rejects a reminder in the past or equal to now", () => {
    const past = datetimeLocalValue(new Date(now - 60_000));
    const sameMinute = datetimeLocalValue(new Date(now));
    expect(validateClientReminder(past, now)).toEqual({ ok: false, reason: "past" });
    expect(validateClientReminder(sameMinute, now)).toEqual({ ok: false, reason: "past" });
  });

  it("accepts a future reminder and returns its ISO instant", () => {
    const futureDate = new Date(now + 10 * 60_000);
    const future = datetimeLocalValue(futureDate);
    const res = validateClientReminder(future, now);
    expect(res).toEqual({ ok: true, iso: futureDate.toISOString() });
  });

  it("rejects unparseable values as invalid", () => {
    expect(validateClientReminder("not-a-date", now)).toEqual({ ok: false, reason: "invalid" });
  });
});

describe("hasRecoverableReminder", () => {
  it("is true for errored items rejected for reminder_future or reminder_invalid when a reminder is set", () => {
    expect(hasRecoverableReminder({ status: "error", errorCode: "reminder_future", reminderDueAt: "2026-01-01T10:00:00.000Z" })).toBe(true);
    expect(hasRecoverableReminder({ status: "error", errorCode: "reminder_invalid", reminderDueAt: "bad" })).toBe(true);
  });

  it("is false for non-reminder errors, missing reminders, or non-error statuses", () => {
    expect(hasRecoverableReminder({ status: "error", errorCode: "file_type", reminderDueAt: "2026-01-01T10:00:00.000Z" })).toBe(false);
    expect(hasRecoverableReminder({ status: "error", errorCode: "reminder_future", reminderDueAt: null })).toBe(false);
    expect(hasRecoverableReminder({ status: "pending", errorCode: "reminder_future", reminderDueAt: "2026-01-01T10:00:00.000Z" })).toBe(false);
    expect(hasRecoverableReminder({ status: "blocked", errorCode: "session_expired", reminderDueAt: "2026-01-01T10:00:00.000Z" })).toBe(false);
  });
});
