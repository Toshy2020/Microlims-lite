import type { ApplicableTest, Location } from "./types";

export interface GridRow {
  key: string;
  location: Location;
  position: string;
  test: ApplicableTest;
}

/** One row per location × sampling position × applicable test. */
export function buildGridRows(template: { location: Location; tests: ApplicableTest[] }[], sampleType?: string): GridRow[] {
  const rows: GridRow[] = [];
  for (const { location, tests } of template) {
    const positions = location.positions ? location.positions.split(",").map((p) => p.trim()).filter(Boolean) : [""];
    const applicable = tests.filter((t) => !sampleType || !t.sampleType || t.sampleType === sampleType);
    for (const position of positions)
      for (const test of applicable)
        rows.push({ key: `${location.id}|${position}|${test.testDefId}`, location, position, test });
  }
  return rows;
}

/** Grid values → API entries, skipping blanks. */
export function gridEntries(rows: GridRow[], values: Record<string, string>) {
  return rows
    .filter((r) => (values[r.key] ?? "").trim() !== "")
    .map((r) => ({ locationId: r.location.id, testDefId: r.test.testDefId, rawValue: values[r.key].trim(), samplingPosition: r.position || null }));
}
