import { describe, expect, it } from "vitest";
import { normaliseDate, parsePaste, receiveColumns } from "./receiving";

describe("receiving paste", () => {
  it("normalises common date formats", () => {
    expect(normaliseDate("2026-11-03", false)).toBe("2026-11-03");
    expect(normaliseDate("3/11/2026", false)).toBe("2026-11-03");
    expect(normaliseDate("03.11.2026 14:05", true)).toBe("2026-11-03T14:05");
    expect(normaliseDate("2026-11-03", true)).toBe("2026-11-03T08:00");
  });

  it("fills columns from Excel rows and reports unknown items", () => {
    const cols = receiveColumns("FinishedProduct");
    const { rows, unmatched } = parsePaste(
      "Osteocare Tablet\tB-1\tRoutine\tCTL-1\nUnknown thing\tB-2\tRetest\n",
      cols, 0, (t) => (t === "Osteocare Tablet" ? 3 : null), { sampledAt: "2026-11-03T08:00" });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ subjectId: 3, batchLot: "B-1", causeOfTesting: "Routine", controlNumber: "CTL-1", sampledAt: "2026-11-03T08:00" });
    expect(rows[1].subjectId).toBeNull();
    expect(unmatched).toEqual(["Unknown thing"]);
  });

  it("starts at the focused column", () => {
    const cols = receiveColumns("Water");
    const { rows } = parsePaste("Routine\tCTL-7", cols, 1, () => null, {});
    expect(rows[0]).toMatchObject({ causeOfTesting: "Routine", controlNumber: "CTL-7" });
  });
});
