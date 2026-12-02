import { describe, expect, it } from "vitest";
import { buildCsv } from "./exportCsv";
import { buildPdfHtml } from "./exportPdf";
import { cleanFilter, periodRange } from "./format";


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
