import type { Category, ResultStatus } from "./types";

/** "12, 15" / "12 15" / "12;15" → [12, 15]; null when any part is not a non-negative number. */
export function parseReadings(text: string): number[] | null {
  const parts = text.split(/[\s,;]+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  const nums = parts.map((p) => (/^\d+(\.\d+)?$/.test(p) ? Number(p) : NaN));
  return nums.some((n) => Number.isNaN(n)) ? null : nums;
}

/** MicroLIMS batch entry: EM and After Cleaning report "<1" below 1; otherwise the average rounded (half away from zero). */
export function reportedAverage(readings: number[], category: Category): { average: number; reported: string } {
  const average = readings.reduce((a, b) => a + b, 0) / readings.length;
  const lessThanOne = average < 1 && (category === "EnvironmentalMonitoring" || category === "AfterCleaning");
  return { average, reported: lessThanOne ? "<1" : String(Math.round(average)) };
}

interface Limit { min: number | null; max: number | null }

/** Preview-only port of SpecLimitParser.Parse for the common forms (number, NMT, NLT, range). The server decides. */
export function parseLimit(text: string | null | undefined): Limit | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  let m: RegExpExecArray | null;
  if ((m = /^(\d[\d,]*(?:\.\d+)?)\s*[a-zA-Z/%³² ]*$/.exec(t))) return { min: null, max: Number(m[1].replace(/,/g, "")) };
  const num = (x: string) => Number(x.replace(/,/g, ""));
  if ((m = /^NMT\s*:?\s*(\d[\d,]*(?:\.\d+)?)/i.exec(t))) return { min: null, max: num(m[1]) };
  if ((m = /^NLT\s*:?\s*(\d[\d,]*(?:\.\d+)?)/i.exec(t))) return { min: num(m[1]), max: null };
  if ((m = /^(\d+(?:\.\d+)?)\s*[-–—]\s*(\d+(?:\.\d+)?)/.exec(t))) return { min: Number(m[1]), max: Number(m[2]) };
  return null;
}

const exceeded = (v: number, l: Limit | null) => !!l && ((l.min != null && v < l.min) || (l.max != null && v > l.max));

/** Spec first, then action, then alert (as SpecLimitParser.Compare). */
export function previewStatus(value: number, alert: string, action: string, spec: string): ResultStatus {
  const s = parseLimit(spec), ac = parseLimit(action), al = parseLimit(alert);
  if (exceeded(value, s)) return "OutOfSpecification";
  if (exceeded(value, ac)) return "ActionLimitExceeded";
  if (exceeded(value, al)) return "AlertLimitExceeded";
  return s || ac || al ? "WithinLimits" : "LimitsNotConfigured";
}

/** True when something was typed (the per-location boxes keep commas between empty boxes). */
export const hasValue = (v: string | undefined) => (v ?? "").replace(/,/g, "").trim() !== "";
