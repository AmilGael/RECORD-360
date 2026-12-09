import { describe, expect, it } from "vitest";
import { parseRangeParam, parseRangeValue } from "@/lib/report/params";

function url(qs: string): URL {
  return new URL(`http://test/${qs}`);
}

describe("parseRangeParam / parseRangeValue", () => {
  it("'to' with a date-only value ends at the last ms of that day in Santo Domingo", () => {
    const result = parseRangeParam(url("?to=2026-02-28"), "to");
    expect(result).toBeInstanceOf(Date);
    expect((result as Date).toISOString()).toBe("2026-03-01T03:59:59.999Z");
  });

  it("'from' with a date-only value starts at local midnight in Santo Domingo", () => {
    const result = parseRangeParam(url("?from=2026-02-01"), "from");
    expect(result).toBeInstanceOf(Date);
    expect((result as Date).toISOString()).toBe("2026-02-01T04:00:00.000Z");
  });

  it("trims leading and trailing whitespace around valid values", () => {
    const from = parseRangeValue("  2026-02-01  ", "from");
    expect(from).toBeInstanceOf(Date);
    expect((from as Date).toISOString()).toBe("2026-02-01T04:00:00.000Z");

    const to = parseRangeValue("\t2026-02-28\n", "to");
    expect(to).toBeInstanceOf(Date);
    expect((to as Date).toISOString()).toBe("2026-03-01T03:59:59.999Z");

    const dt = parseRangeValue(" 2026-02-28T15:30 ", "to");
    expect(dt).toBeInstanceOf(Date);
    expect((dt as Date).toISOString()).toBe("2026-02-28T19:30:00.000Z");
  });

  it("interprets YYYY-MM-DDTHH:mm and YYYY-MM-DDTHH:mm:ss in Santo Domingo local time", () => {
    const hm = parseRangeParam(url("?from=2026-02-28T09:15"), "from");
    expect(hm).toBeInstanceOf(Date);
    expect((hm as Date).toISOString()).toBe("2026-02-28T13:15:00.000Z");

    const hms = parseRangeParam(url("?to=2026-02-28T23:59:59"), "to");
    expect(hms).toBeInstanceOf(Date);
    expect((hms as Date).toISOString()).toBe("2026-03-01T03:59:59.000Z");
  });

  it("rejects impossible calendar dates (including with surrounding spaces or time)", () => {
    expect(parseRangeParam(url("?to=2026-02-30"), "to")).toBe("invalid");
    expect(parseRangeValue(" 2026-02-30 ", "to")).toBe("invalid");
    expect(parseRangeValue("2026-02-30T10:00", "from")).toBe("invalid");
    expect(parseRangeValue("2026-04-31T12:00:00", "to")).toBe("invalid");
    expect(parseRangeValue("2026-02-28T24:00", "to")).toBe("invalid");
    expect(parseRangeValue("2026-02-28T12:60", "to")).toBe("invalid");
  });

  it("rejects non-strict formats, offsets, Z suffixes, and internal spaces", () => {
    expect(parseRangeValue("2026-02-28T15:30:00.000Z", "to")).toBe("invalid");
    expect(parseRangeValue("2026-02-28T15:30:00-04:00", "to")).toBe("invalid");
    expect(parseRangeValue("2026-02-28 15:30", "to")).toBe("invalid");
    expect(parseRangeValue("Feb 28, 2026", "from")).toBe("invalid");
    expect(parseRangeValue("2026/02/28", "from")).toBe("invalid");
    expect(parseRangeValue("   ", "from")).toBe("invalid");
  });

  it("returns null when the key is absent", () => {
    expect(parseRangeParam(url("?"), "to")).toBeNull();
    expect(parseRangeParam(url("?"), "from")).toBeNull();
  });

  it("returns 'invalid' for a non-date string", () => {
    expect(parseRangeParam(url("?to=not-a-date"), "to")).toBe("invalid");
    expect(parseRangeParam(url("?from=banana"), "from")).toBe("invalid");
  });
});
