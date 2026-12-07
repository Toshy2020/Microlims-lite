import { hasValue, parseReadings, previewStatus } from "./readings";
import type { MatrixResult, ResultStatus } from "./types";

/** One column of the run matrix: a test, split by sample type (EM passive air vs surface, After Cleaning swab vs rinse). */
export interface MatrixColumn {
  key: string;
  testDefId: number;
  testCode: string;
  sampleType: string;
  kind: MatrixResult["kind"];
  unit: string;
}

export const columnKey = (r: Pick<MatrixResult, "testDefId" | "sampleType">) => `${r.testDefId}|${r.sampleType}`;
export const cellKey = (locationId: number, colKey: string) => `${locationId}|${colKey}`;

/** Columns in first-appearance order (the server sorts by kind, test code, sample type). */
export function buildColumns(results: MatrixResult[]): MatrixColumn[] {
  const cols = new Map<string, MatrixColumn>();
  for (const r of results) {
    const key = columnKey(r);
    const col = cols.get(key);
    if (!col) cols.set(key, { key, testDefId: r.testDefId, testCode: r.testCode, sampleType: r.sampleType, kind: r.kind, unit: r.unit });
    else if (!col.unit && r.unit) col.unit = r.unit;
  }
  return [...cols.values()];
}

/** Results by location and column; a location without a result in a column is "not applicable". */
export function buildCells(results: MatrixResult[]): Map<string, MatrixResult> {
  return new Map(results.map((r) => [cellKey(r.locationId, columnKey(r)), r]));
}

export const limitsText = (r: Pick<MatrixResult, "alertLimit" | "actionLimit" | "specLimit">) =>
  [r.alertLimit && `A ${r.alertLimit}`, r.actionLimit && `Ac ${r.actionLimit}`, r.specLimit && `S ${r.specLimit}`].filter(Boolean).join(" · ") || "no limit";

export const hasLimits = (r: Pick<MatrixResult, "alertLimit" | "actionLimit" | "specLimit">) => !!(r.alertLimit || r.actionLimit || r.specLimit);

/** Flag preview for a typed value (the server decides what is saved). Null when nothing is typed or it cannot be judged. */
export function previewCell(value: string, r: MatrixResult): ResultStatus | null {
  if (!hasValue(value)) return null;
  const text = value.trim();
  if (r.kind === "PresenceAbsence") {
    if (!hasLimits(r)) return "LimitsNotConfigured";
    const expectsAbsent = /^(absent|not detected)/i.test(r.specLimit.trim());
    if (!expectsAbsent) return "LimitsNotConfigured";
    return /^(detected|present|p|d)$/i.test(text) ? "OutOfSpecification" : "WithinLimits";
  }
  if (/^tntc$/i.test(text)) return "ActionLimitExceeded";
  if (text.startsWith("<")) return previewStatus(0, r.alertLimit, r.actionLimit, r.specLimit);
  const readings = parseReadings(value);
  if (!readings) return null;
  return previewStatus(readings.reduce((a, b) => a + b, 0) / readings.length, r.alertLimit, r.actionLimit, r.specLimit);
}

/** "12,,8" → how many sampling-location boxes are filled. */
export const filledPoints = (value: string) => value.split(",").filter((x) => x.trim() !== "").length;

/** Make a copied value fit the target's number of sampling-location boxes. */
export function fitToPoints(value: string, points: number | null | undefined): string {
  if (!points || points <= 1 || value.trim().startsWith("<") || !/^[\d.,\s]*$/.test(value)) return value;
  const parts = value.split(",").map((p) => p.trim());
  return Array.from({ length: points }, (_, i) => parts[i] ?? "").join(",");
}

/**
 * Enter moves down the same column to the next editable cell; below the last one it continues at the top of the next column.
 * `editable[row][col]` says which cells accept typing. Returns null after the very last editable cell.
 */
export function nextCellDown(editable: boolean[][], row: number, col: number): [number, number] | null {
  const rows = editable.length;
  const cols = editable[0]?.length ?? 0;
  for (let c = col; c < cols; c++)
    for (let r = c === col ? row + 1 : 0; r < rows; r++)
      if (editable[r][c]) return [r, c];
  return null;
}

/** Ctrl+D: the value of the nearest cell above in the same column that has one typed. */
export function fillDownValue(column: (string | undefined)[], row: number): string | null {
  for (let r = row - 1; r >= 0; r--) if (hasValue(column[r])) return column[r]!;
  return null;
}

/** Key shortcuts inside a cell. Returns the new value, or null when the key is not a shortcut for that kind of cell. */
export function shortcutValue(key: string, kind: MatrixResult["kind"], points?: number | null): string | null {
  if (kind === "PresenceAbsence") {
    const k = key.toLowerCase();
    if (k === "a") return "Absent";
    if (k === "p" || k === "d") return "Detected";
    if (key === "Backspace" || key === "Delete") return "";
    return null;
  }
  // With several sampling boxes "<" means "no growth on this plate" (see zeroPlate), never a raw "<1".
  return key === "<" && !(points && points > 1) ? "<1" : null;
}

/** "<" in a sampling-location box: that plate had no growth, so put 0 in box `index`. */
export function zeroPlate(value: string, points: number, index: number): string {
  const parts = Array.from({ length: points }, (_, i) => value.split(",")[i] ?? "");
  if (value.trim().startsWith("<")) parts.fill("");
  parts[index] = "0";
  return parts.join(",");
}

/** The next presence/absence state when the chip is clicked: empty → Absent → Detected → empty. */
export const cyclePresence = (v: string) => (v === "" ? "Absent" : v === "Absent" ? "Detected" : "");
