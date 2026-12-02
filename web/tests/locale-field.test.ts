import { describe, expect, it } from "vitest";
import {
  displayDateTimeToLocal,
  displayDateToIso,
  isoDateToDisplay,
  localToDisplayDateTime,
  maskDateText,
  maskDateTimeText,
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

// A phone's numeric keypad has no "/" or ":", so digits alone must be enough.
const type = (mask: (text: string) => string, keys: string) =>
  [...keys].reduce((text, key) => mask(text + key), "");

describe("typing a date with digits only", () => {
  it("inserts the separators as the digits arrive", () => {
    expect(type(maskDateText, "02")).toBe("02");
    expect(type(maskDateText, "021")).toBe("02/1");
    expect(type(maskDateText, "02122026")).toBe("02/12/2026");
    expect(maskDateText("02122026")).toBe("02/12/2026");
  });

  it("keeps separators and ISO values the person typed or pasted", () => {
    expect(type(maskDateText, "2/12/2026")).toBe("2/12/2026");
    expect(maskDateText("2.12.2026")).toBe("2/12/2026");
    expect(maskDateText("2026-12-02")).toBe("2026-12-02");
    expect(maskDateText("   ")).toBe("");
  });

  it("never drops an extra digit, so a typo stays visible", () => {
    expect(maskDateText("021220267")).toBe("02/12/20267");
    expect(displayDateToIso("02/12/20267", "es")).toBe("");
  });

  it("continues into a 24 hour time", () => {
    expect(type(maskDateTimeText, "021220261642")).toBe("02/12/2026, 16:42");
    expect(type(maskDateTimeText, "02122026442")).toBe("02/12/2026, 4:42");
    expect(type(maskDateTimeText, "021220260905")).toBe("02/12/2026, 09:05");
  });

  it("leaves a typed 12 hour time alone", () => {
    for (const text of ["02/12/2026, 4:42 p. m.", "02/12/2026 4:42pm", "02/12/2026, 4 pm"]) {
      expect(type(maskDateTimeText, text)).toBe(text);
    }
    expect(maskDateTimeText("2026-12-02T16:42")).toBe("2026-12-02T16:42");
  });
});

describe("tolerant time reading", () => {
  const read = (time: string) => displayDateTimeToLocal(`02/12/2026, ${time}`, "es");

  it("reads pm, p. m. and 24 hour forms as the same instant", () => {
    for (const time of ["4:42 p. m.", "4:42 p.m.", "4:42 pm", "4:42PM", "4:42p", "16:42", "16.42", "16h42"]) {
      expect(read(time), time).toBe("2026-12-02T16:42");
    }
    expect(read("4 pm")).toBe("2026-12-02T16:00");
    expect(read("4:42")).toBe("2026-12-02T04:42");
    expect(read("4:42 am")).toBe("2026-12-02T04:42");
    expect(displayDateTimeToLocal("02/12/2026 16:42", "es")).toBe("2026-12-02T16:42");
  });

  it("rejects times that do not exist", () => {
    for (const time of ["24:00", "16:60", "16:42 p. m.", "0 pm", "4", "4:4", "tarde"]) {
      expect(read(time), time).toBe("");
    }
  });
});
