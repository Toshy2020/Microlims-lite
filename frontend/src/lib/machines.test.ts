import { describe, expect, it } from "vitest";
import { guessField, guessMapping, machineLine, methodChips, missingRequired, summaryEquation } from "./machines";

describe("import column guess", () => {
  it("maps the usual headers", () => {
    expect(guessField("Equipment name")).toBe("machine");
    expect(guessField("Equipment code")).toBe("machineCode");
    expect(guessField("Part name")).toBe("part");
    expect(guessField("Part code")).toBe("partCode");
    expect(guessField("Micro sample type")).toBe("method");
    expect(guessField("Sample type")).toBe("method");
    expect(guessField("Method")).toBe("method");
    expect(guessField("Department")).toBe("department");
    expect(guessField("Notes / Sample count")).toBeNull();
  });

  it("uses each field once and leaves other columns unmapped", () => {
    const m = guessMapping(["Equipment name", "Equipment code", "Part name", "Part code", "Micro sample type", "Notes", "Machine"]);
    expect(m).toEqual({ machine: 0, machineCode: 1, department: null, part: 2, partCode: 3, method: 4 });
    expect(missingRequired(m, false)).toEqual([]);
    expect(missingRequired({ ...m, method: null, machine: null }, false)).toEqual(["Machine", "Method"]);
    expect(missingRequired({ ...m, machine: null }, true)).toEqual([]);
  });
});

describe("machine summaries", () => {
  it("shows only the methods a machine has", () => {
    expect(methodChips({ swabParts: 14, rinseParts: 0, bothParts: 2 })).toEqual([
      { method: "Swab", label: "Swab", count: 14 }, { method: "Swab+Rinse", label: "S+R", count: 2 }]);
  });

  it("describes parts, test rows and missing tests", () => {
    expect(machineLine({ partCount: 21, testRows: 23, partsWithoutTest: 0 })).toBe("21 parts · 23 test rows · all parts have a test");
    expect(machineLine({ partCount: 1, testRows: 0, partsWithoutTest: 1 })).toBe("1 part · 0 test rows · 1 part without a test");
  });

  it("writes an equation that adds up", () => {
    expect(summaryEquation({ totalRows: 10, newParts: 5, updatedParts: 1, duplicatesSkipped: 2, skippedByDecision: 1, errors: 1, needsDecision: 0 }))
      .toBe("10 rows = 5 new + 1 updated + 2 duplicates skipped + 1 skipped (inactive machine) + 1 with errors");
  });
});
