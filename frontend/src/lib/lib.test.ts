import { describe, expect, it } from "vitest";
import { buildCsv } from "./exportCsv";
import { buildPdfHtml } from "./exportPdf";
import { buildGridRows, gridEntries } from "./grid";
import { cleanFilter, periodRange } from "./format";
import type { ApplicableTest, Location } from "./types";

const loc = (id: number, positions = ""): Location => ({ id, category: "EnvironmentalMonitoring", group: "OSD II", name: `Room ${id}`, subType: "", grade: "D", positions, isActive: true });
const test = (id: number, sampleType = ""): ApplicableTest => ({ testDefId: id, code: `T${id}`, name: "", kind: "Count", unit: "", sampleType, alert: "", action: "", spec: "" });

describe("grid entry", () => {
  it("makes one row per location × position × test and filters by sample type", () => {
    const rows = buildGridRows([
      { location: loc(1, "Door, Bench"), tests: [test(10, "PassiveAirSample"), test(11, "SurfaceAirSample")] },
      { location: loc(2), tests: [test(10, "PassiveAirSample")] },
    ], "PassiveAirSample");
    expect(rows.map((r) => r.key)).toEqual(["1|Door|10", "1|Bench|10", "2||10"]);
  });

  it("skips blank values and trims entries", () => {
    const rows = buildGridRows([{ location: loc(1), tests: [test(10), test(11)] }]);
    const entries = gridEntries(rows, { "1||10": " 4 ", "1||11": "  " });
    expect(entries).toEqual([{ locationId: 1, testDefId: 10, rawValue: "4", samplingPosition: null }]);
  });
});

describe("exports", () => {
  it("CSV quotes commas and neutralises formulas (copied MicroLIMS behaviour)", () => {
    const csv = buildCsv([], ["A", "B"], [["x,y", "=SUM(A1)"]]);
    expect(csv).toContain('"x,y"');
    expect(csv).toContain("'=SUM(A1)");
  });

  it("PDF escapes HTML and renders flag badges", () => {
    const html = buildPdfHtml({
      title: "<b>T</b>", criteria: "c", generatedBy: "me", flagKey: "flag",
      columns: [{ key: "a", header: "A" }, { key: "flag", header: "Flag" }],
      rows: [{ a: "<script>", flag: "Action" }],
    });
    expect(html).toContain("&lt;b&gt;T&lt;/b&gt;");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain('class="badge badge-action"');
  });
});

describe("filters", () => {
  it("last month covers the whole previous month", () => {
    expect(periodRange("lastMonth", new Date(2026, 2, 15))).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  });

  it("cleanFilter drops empty values", () => {
    expect(cleanFilter({ q: "", category: "Water", excursionsOnly: false, itemIds: [] })).toEqual({ category: "Water" });
  });
});
