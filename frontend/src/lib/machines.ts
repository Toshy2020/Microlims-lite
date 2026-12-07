import type { ImportField, ImportMapping, MachineRow, PartMethod } from "./types";

export const METHODS: { value: PartMethod; label: string }[] = [
  { value: "Swab", label: "Swab" },
  { value: "Rinse", label: "Rinse" },
  { value: "Swab+Rinse", label: "Swab + Rinse" },
];

export const methodLabel = (m: string) => METHODS.find((x) => x.value === m)?.label ?? m;

export const IMPORT_FIELDS: { key: ImportField; label: string; required: boolean }[] = [
  { key: "machine", label: "Machine", required: true },
  { key: "machineCode", label: "Machine code", required: false },
  { key: "department", label: "Department", required: false },
  { key: "part", label: "Part", required: true },
  { key: "partCode", label: "Part code", required: false },
  { key: "method", label: "Method", required: true },
];

const words = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
const has = (w: string, ...terms: string[]) => terms.some((t) => w.includes(` ${t} `));

/** Which target field a spreadsheet header most likely belongs to. */
export function guessField(header: string): ImportField | null {
  const w = words(header);
  const code = has(w, "code", "id", "no", "number", "ref");
  if (has(w, "part", "parts", "component") && code) return "partCode";
  if (has(w, "equipment", "machine") && code) return "machineCode";
  if (has(w, "department", "dept", "area")) return "department";
  if (has(w, "method", "type", "sampling") || (has(w, "sample") && !code && !has(w, "count", "size", "quantity", "qty"))) return "method";
  if (has(w, "part", "parts", "component")) return "part";
  if (has(w, "equipment", "machine")) return "machine";
  return null;
}

/** First matching column wins for each field; every other column is "Not imported". */
export function guessMapping(headers: string[]): ImportMapping {
  const map: ImportMapping = { machine: null, machineCode: null, department: null, part: null, partCode: null, method: null };
  headers.forEach((h, i) => {
    const f = guessField(h);
    if (f && map[f] === null) map[f] = i;
  });
  return map;
}

export function missingRequired(map: ImportMapping, scoped: boolean): string[] {
  return IMPORT_FIELDS.filter((f) => f.required && map[f.key] === null && !(scoped && f.key === "machine")).map((f) => f.label);
}

/** Method chips of a machine row: only the methods it has, with counts. */
export function methodChips(m: Pick<MachineRow, "swabParts" | "rinseParts" | "bothParts">): { method: PartMethod; label: string; count: number }[] {
  return [
    { method: "Swab" as const, label: "Swab", count: m.swabParts },
    { method: "Rinse" as const, label: "Rinse", count: m.rinseParts },
    { method: "Swab+Rinse" as const, label: "S+R", count: m.bothParts },
  ].filter((c) => c.count > 0);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "21 parts · 23 test rows · all parts have a test" */
export function machineLine(m: Pick<MachineRow, "partCount" | "testRows" | "partsWithoutTest">): string {
  const tail = m.partsWithoutTest === 0 ? "all parts have a test" : `${plural(m.partsWithoutTest, "part")} without a test`;
  return `${plural(m.partCount, "part")} · ${plural(m.testRows, "test row")} · ${tail}`;
}

/** Human line that adds up, e.g. "366 rows = 350 new + 3 duplicates skipped". Zero terms are left out. */
export function summaryEquation(s: { totalRows: number; newParts: number; updatedParts: number; duplicatesSkipped: number; skippedByDecision: number; errors: number; needsDecision: number }): string {
  const terms = [
    [s.newParts, "new"], [s.updatedParts, "updated"], [s.duplicatesSkipped, "duplicates skipped"],
    [s.skippedByDecision, "skipped (inactive machine)"], [s.errors, "with errors"], [s.needsDecision, "waiting for your decision"],
  ].filter(([n]) => (n as number) > 0).map(([n, label]) => `${n} ${label}`);
  return `${plural(s.totalRows, "row")}${terms.length ? " = " + terms.join(" + ") : ""}`;
}
