import type { Category, ResultFilter, ResultStatus, SampleStatus } from "./types";

export const CATEGORIES: { value: Category; label: string; short: string }[] = [
  { value: "FinishedProduct", label: "Finished Product", short: "Product" },
  { value: "RawMaterial", label: "Raw Material", short: "Raw Material" },
  { value: "PackagingMaterial", label: "Packaging Material", short: "Packaging" },
  { value: "Water", label: "Water", short: "Water" },
  { value: "EnvironmentalMonitoring", label: "Environmental Monitoring", short: "EM" },
  { value: "AfterCleaning", label: "After Cleaning", short: "After Cleaning" },
];

export const categoryLabel = (c: Category | undefined | null) => CATEGORIES.find((x) => x.value === c)?.label ?? "";
export const categoryShort = (c: Category | undefined | null) => CATEGORIES.find((x) => x.value === c)?.short ?? "";
export const usesItem = (c: Category | undefined | null) => c === "FinishedProduct" || c === "RawMaterial" || c === "PackagingMaterial";

/** Workspace areas, as the lab sections of the full MicroLIMS workspace. */
export const WORK_AREAS: { key: string; label: string; categories: Category[] }[] = [
  { key: "products", label: "Finished Products", categories: ["FinishedProduct"] },
  { key: "materials", label: "Raw & Packaging Materials", categories: ["RawMaterial", "PackagingMaterial"] },
  { key: "water", label: "Water", categories: ["Water"] },
  { key: "em", label: "Environmental Monitoring", categories: ["EnvironmentalMonitoring"] },
  { key: "ac", label: "After Cleaning", categories: ["AfterCleaning"] },
];
export const areaFor = (c: Category) => WORK_AREAS.find((a) => a.categories.includes(c))!;

export const SAMPLE_STATUSES: { value: SampleStatus; label: string; color: string; bg: string }[] = [
  { value: "NeedsPreparation", label: "Needs preparation", color: "#9f1239", bg: "#ffe4e6" },
  { value: "Received", label: "Received", color: "#1e40af", bg: "#dbeafe" },
  { value: "InTesting", label: "In testing", color: "#6b21a8", bg: "#f3e8ff" },
  { value: "ResultsComplete", label: "Results complete", color: "#92400e", bg: "#fef3c7" },
  { value: "Reviewed", label: "Reviewed", color: "#166534", bg: "#dcfce7" },
  { value: "Void", label: "Void", color: "#4b5563", bg: "#e5e7eb" },
];
export const sampleStatusInfo = (s: SampleStatus) => SAMPLE_STATUSES.find((x) => x.value === s) ?? SAMPLE_STATUSES[0];

export const LOOKUP_LISTS: { key: string; label: string; usedFor: string }[] = [
  { key: "CauseOfTesting", label: "Cause of testing", usedFor: "Required when receiving every sample." },
  { key: "Sampler", label: "Samplers", usedFor: "Suggested in the “Sampled by” column when receiving." },
  { key: "ProductionStage", label: "Production stages", usedFor: "Finished product, raw and packaging material samples." },
  { key: "CleaningTechnique", label: "Cleaning techniques", usedFor: "After-cleaning samples." },
  { key: "SamplingMethod", label: "Sampling methods", usedFor: "Water samples." },
  { key: "Unit", label: "Units", usedFor: "Suggested for test and limit units." },
];

/** What the "group" and "name" of a location mean in each category. */
export const LOCATION_LABELS: Record<string, { group: string; name: string; plural: string }> = {
  FinishedProduct: { group: "Code", name: "Product", plural: "Products" },
  RawMaterial: { group: "Code", name: "Material", plural: "Materials" },
  PackagingMaterial: { group: "Code", name: "Material", plural: "Materials" },
  Water: { group: "Water system", name: "Sampling point", plural: "Water points" },
  EnvironmentalMonitoring: { group: "Department", name: "Room", plural: "Rooms" },
  AfterCleaning: { group: "Machine", name: "Part", plural: "Machine parts" },
};

/** Plural for groups, per category. */
export const GROUP_LABELS: Record<string, { one: string; many: string }> = {
  Water: { one: "Water system", many: "Water systems" },
  EnvironmentalMonitoring: { one: "Department", many: "Departments" },
  AfterCleaning: { one: "Machine", many: "Machines" },
};

export const EM_SAMPLE_TYPES = [
  { value: "PassiveAirSample", label: "Passive air (settle plate)" },
  { value: "SurfaceAirSample", label: "Surface (contact plate / swab)" },
  { value: "ActiveAirSample", label: "Active air" },
  { value: "CompressedAir", label: "Compressed air" },
  { value: "Drains", label: "Drains" },
];
export const sampleTypeLabel = (v: string) => EM_SAMPLE_TYPES.find((t) => t.value === v)?.label ?? v;

export const STATUSES: { value: ResultStatus; label: string; color: string; bg: string }[] = [
  { value: "WithinLimits", label: "Within limits", color: "#166534", bg: "#dcfce7" },
  { value: "AlertLimitExceeded", label: "Alert", color: "#854d0e", bg: "#fef9c3" },
  { value: "ActionLimitExceeded", label: "Action", color: "#9a3412", bg: "#ffedd5" },
  { value: "OutOfSpecification", label: "Out of spec", color: "#991b1b", bg: "#fee2e2" },
  { value: "LimitsNotConfigured", label: "No limits", color: "#374151", bg: "#e5e7eb" },
];
export const statusInfo = (s: ResultStatus) => STATUSES.find((x) => x.value === s) ?? STATUSES[4];
export const isExcursion = (s: ResultStatus) =>
  s === "AlertLimitExceeded" || s === "ActionLimitExceeded" || s === "OutOfSpecification";

/** Categorical chart colours copied from Toshy2020/MicroLIMS frontend/src/theme/palette.ts (light mode). */
export const CHART_COLORS = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#4a3aa7"];

export const fmtDate = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

export const fmtDateTime = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const hasTime = d.getHours() !== 0 || d.getMinutes() !== 0;
  return hasTime
    ? d.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : fmtDate(iso);
};

/** yyyy-mm-dd in local time, for <input type="date">. */
export const isoDate = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** yyyy-mm-ddThh:mm in local time, for <input type="datetime-local">. */
export const isoDateTime = (d: Date) => `${isoDate(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

export const PERIODS = [
  { key: "30d", label: "Last 30 days" },
  { key: "90d", label: "Last 90 days" },
  { key: "month", label: "This month" },
  { key: "lastMonth", label: "Last month" },
  { key: "quarter", label: "This quarter" },
  { key: "year", label: "This year" },
  { key: "lastYear", label: "Last year" },
  { key: "all", label: "All time" },
  { key: "custom", label: "Custom" },
];

export function periodRange(key: string, today = new Date()): { from?: string; to?: string } {
  const y = today.getFullYear();
  const m = today.getMonth();
  const daysAgo = (n: number) => new Date(y, m, today.getDate() - n);
  switch (key) {
    case "30d": return { from: isoDate(daysAgo(30)), to: isoDate(today) };
    case "90d": return { from: isoDate(daysAgo(90)), to: isoDate(today) };
    case "month": return { from: isoDate(new Date(y, m, 1)), to: isoDate(today) };
    case "lastMonth": return { from: isoDate(new Date(y, m - 1, 1)), to: isoDate(new Date(y, m, 0)) };
    case "quarter": return { from: isoDate(new Date(y, Math.floor(m / 3) * 3, 1)), to: isoDate(today) };
    case "year": return { from: isoDate(new Date(y, 0, 1)), to: isoDate(today) };
    case "lastYear": return { from: isoDate(new Date(y - 1, 0, 1)), to: isoDate(new Date(y - 1, 11, 31)) };
    default: return {};
  }
}

export function describeFilter(f: ResultFilter, names?: { subject?: string; test?: string }): string {
  const parts: string[] = [];
  if (f.category) parts.push(categoryLabel(f.category));
  if (names?.subject) parts.push(names.subject);
  if (f.group) parts.push(f.group);
  if (names?.test) parts.push(names.test);
  if (f.from) parts.push(`from ${fmtDate(f.from)}`);
  if (f.to) parts.push(`to ${fmtDate(f.to)}`);
  if (f.status) parts.push(statusInfo(f.status).label);
  if (f.excursionsOnly) parts.push("excursions only");
  if (f.reviewState) parts.push(f.reviewState === "Entered" ? "not yet reviewed" : f.reviewState === "Pending" ? "waiting for result" : "reviewed");
  if (f.grade) parts.push(`grade ${f.grade}`);
  if (f.analyst) parts.push(`analyst ${f.analyst}`);
  if (f.q) parts.push(`matching "${f.q}"`);
  return parts.length ? parts.join(", ") : "All results";
}

/** Drop empty values so the server sees only real filters. */
export function cleanFilter(f: ResultFilter): ResultFilter {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(f)) {
    if (v === undefined || v === null || v === "" || v === false) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    out[k] = v;
  }
  return out as ResultFilter;
}
