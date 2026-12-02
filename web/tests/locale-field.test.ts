import { describe, expect, it } from "vitest";
import {
  displayDateTimeToLocal,
  displayDateToIso,
  isoDateToDisplay,
  localToDisplayDateTime,
} from "@/lib/time/locale-field";

describe("locale date fields", () => {
  it("shows a Spanish day as dd/mm/aaaa and keeps the ISO date", () => {
    expect(isoDateToDisplay("2026-12-02", "es")).toBe("02/12/2026");
    expect(displayDateToIso("02/12/2026", "es")).toBe("2026-12-02");
    expect(displayDateToIso("2/12/2026", "es")).toBe("2026-12-02");
    expect(displayDateToIso("2026-12-02", "es")).toBe("2026-12-02");
    expect(displayDateToIso("31/02/2026", "es")).toBe("");
    expect(displayDateToIso("", "es")).toBe("");
  });

  it("shows 16:42 as 4:42 p. m. and reads that text back", () => {
    expect(localToDisplayDateTime("2026-12-02T16:42", "es")).toBe("02/12/2026, 4:42 p. m.");
    expect(displayDateTimeToLocal("02/12/2026, 4:42 p. m.", "es")).toBe("2026-12-02T16:42");
    expect(displayDateTimeToLocal("2026-12-02T16:42", "es")).toBe("2026-12-02T16:42");
    expect(localToDisplayDateTime("2026-12-02T04:42", "es")).toBe("02/12/2026, 4:42 a. m.");
    expect(localToDisplayDateTime("2026-12-02T00:00", "es")).toBe("02/12/2026, 12:00 a. m.");
    expect(localToDisplayDateTime("2026-12-02T12:00", "es")).toBe("02/12/2026, 12:00 p. m.");
    expect(displayDateTimeToLocal("02/12/2026, 12:00 a. m.", "es")).toBe("2026-12-02T00:00");
    expect(displayDateTimeToLocal("02/12/2026, 12:00 p. m.", "es")).toBe("2026-12-02T12:00");
  });

  it("keeps an English month-first date and a PM time", () => {
    expect(isoDateToDisplay("2026-12-02", "en")).toBe("12/02/2026");
    expect(displayDateToIso("12/02/2026", "en")).toBe("2026-12-02");
    expect(localToDisplayDateTime("2026-12-02T16:42", "en")).toBe("12/02/2026, 4:42 PM");
    expect(displayDateTimeToLocal("12/02/2026, 4:42 PM", "en")).toBe("2026-12-02T16:42");
  });
});
