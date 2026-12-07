import { describe, expect, it } from "vitest";
import { buildCells, buildColumns, cellKey, columnKey, cyclePresence, fillDownValue, fitToPoints, limitsText, nextCellDown, previewCell, shortcutValue, zeroPlate } from "./matrix";
import type { MatrixResult } from "./types";

const res = (o: Partial<MatrixResult>): MatrixResult => ({
  id: 1, locationId: 1, testDefId: 1, testCode: "TAMC", kind: "Count", sampleType: "", reviewState: "Pending", rawValue: "", status: "LimitsNotConfigured",
  readings: "", unit: "", alertLimit: "", actionLimit: "", specLimit: "", samplingPoints: null, ...o,
});

describe("columns", () => {
  const results = [
    res({ id: 1, locationId: 1, testDefId: 1, sampleType: "PassiveAirSample", unit: "" }),
    res({ id: 2, locationId: 2, testDefId: 1, sampleType: "PassiveAirSample", unit: "CFU/plate/4 hours" }),
    res({ id: 3, locationId: 1, testDefId: 1, sampleType: "SurfaceAirSample" }),
    res({ id: 4, locationId: 1, testDefId: 2, testCode: "S.aureus", kind: "PresenceAbsence", sampleType: "SurfaceAirSample" }),
  ];

  it("splits a test by sample type and keeps first-appearance order", () => {
    const cols = buildColumns(results);
    expect(cols.map((c) => c.key)).toEqual(["1|PassiveAirSample", "1|SurfaceAirSample", "2|SurfaceAirSample"]);
    expect(cols[0].unit).toBe("CFU/plate/4 hours");
  });

  it("indexes cells by location and column, leaving gaps for not applicable", () => {
    const cells = buildCells(results);
    expect(cells.get(cellKey(1, columnKey(results[2])))?.id).toBe(3);
    expect(cells.get(cellKey(2, columnKey(results[2])))).toBeUndefined();
  });
});

describe("limits and preview", () => {
  it("shows limits or 'no limit'", () => {
    expect(limitsText(res({ alertLimit: "50", actionLimit: "70", specLimit: "100" }))).toBe("A 50 · Ac 70 · S 100");
    expect(limitsText(res({}))).toBe("no limit");
  });

  it("flags counts from the average of the readings", () => {
    const r = res({ alertLimit: "50", actionLimit: "70", specLimit: "100" });
    expect(previewCell("40", r)).toBe("WithinLimits");
    expect(previewCell("60, 70", r)).toBe("AlertLimitExceeded");
    expect(previewCell("80", r)).toBe("ActionLimitExceeded");
    expect(previewCell("120", r)).toBe("OutOfSpecification");
    expect(previewCell("<1", r)).toBe("WithinLimits");
    expect(previewCell("TNTC", r)).toBe("ActionLimitExceeded");
    expect(previewCell(",,", r)).toBeNull();
    expect(previewCell("abc", r)).toBeNull();
  });

  it("flags presence/absence against an Absent spec only", () => {
    const r = res({ kind: "PresenceAbsence", specLimit: "Absent" });
    expect(previewCell("Absent", r)).toBe("WithinLimits");
    expect(previewCell("Detected", r)).toBe("OutOfSpecification");
    expect(previewCell("Detected", res({ kind: "PresenceAbsence" }))).toBe("LimitsNotConfigured");
  });
});

describe("keyboard navigation", () => {
  const editable = [
    [true, true],
    [false, true],
    [true, false],
  ];

  it("Enter goes down the same column, skipping read-only and missing cells", () => {
    expect(nextCellDown(editable, 0, 0)).toEqual([2, 0]);
    expect(nextCellDown(editable, 0, 1)).toEqual([1, 1]);
  });

  it("continues at the top of the next column, then stops", () => {
    expect(nextCellDown(editable, 2, 0)).toEqual([0, 1]);
    expect(nextCellDown(editable, 1, 1)).toBeNull();
    expect(nextCellDown([], 0, 0)).toBeNull();
  });
});

describe("fill down and shortcuts", () => {
  it("takes the nearest typed value above", () => {
    expect(fillDownValue(["5", "", "7", undefined, undefined], 4)).toBe("7");
    expect(fillDownValue(["5", ",", undefined], 2)).toBe("5");
    expect(fillDownValue([undefined, undefined], 1)).toBeNull();
    expect(fillDownValue(["5"], 0)).toBeNull();
  });

  it("fits copied readings to the number of sampling boxes", () => {
    expect(fitToPoints("12,,8", 3)).toBe("12,,8");
    expect(fitToPoints("12,5,8", 2)).toBe("12,5");
    expect(fitToPoints("12", 3)).toBe("12,,");
    expect(fitToPoints("<1", 3)).toBe("<1");
    expect(fitToPoints("12, 15", null)).toBe("12, 15");
  });

  it("maps keys to values per cell kind", () => {
    expect(shortcutValue("a", "PresenceAbsence")).toBe("Absent");
    expect(shortcutValue("P", "PresenceAbsence")).toBe("Detected");
    expect(shortcutValue("d", "PresenceAbsence")).toBe("Detected");
    expect(shortcutValue("Backspace", "PresenceAbsence")).toBe("");
    expect(shortcutValue("x", "PresenceAbsence")).toBeNull();
    expect(shortcutValue("<", "Count")).toBe("<1");
    expect(shortcutValue("a", "Count")).toBeNull();
    expect(shortcutValue("<", "Count", 1)).toBe("<1");
  });

  it("'<' in a multi-box cell is not a raw <1 but a 0 in the focused box", () => {
    expect(shortcutValue("<", "Count", 3)).toBeNull();
    expect(zeroPlate("", 3, 0)).toBe("0,,");
    expect(zeroPlate("12,,8", 3, 1)).toBe("12,0,8");
    expect(zeroPlate("<1", 2, 1)).toBe(",0");
  });

  it("cycles presence/absence on click", () => {
    expect(cyclePresence("")).toBe("Absent");
    expect(cyclePresence("Absent")).toBe("Detected");
    expect(cyclePresence("Detected")).toBe("");
  });
});
