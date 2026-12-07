import { describe, expect, it } from "vitest";
import { normaliseDate } from "./receiving";

describe("normaliseDate", () => {
  it("normalises common date formats", () => {
    expect(normaliseDate("2026-11-03", false)).toBe("2026-11-03");
    expect(normaliseDate("3/11/2026", false)).toBe("2026-11-03");
    expect(normaliseDate("03.11.2026 14:05", true)).toBe("2026-11-03T14:05");
    expect(normaliseDate("2026-11-03", true)).toBe("2026-11-03T08:00");
  });

  it("reads mm/yyyy as the first day of that month", () => {
    expect(normaliseDate("11/2026", false)).toBe("2026-11-01");
    expect(normaliseDate("3.2027", false)).toBe("2027-03-01");
    expect(normaliseDate("13/2026", false)).toBe("13/2026");
  });

  it("leaves unknown text as typed", () => {
    expect(normaliseDate("next week", false)).toBe("next week");
  });
});
