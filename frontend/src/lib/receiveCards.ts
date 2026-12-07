import type { Category, Checklist } from "./types";
import { usesItem } from "./format";
import { normaliseDate } from "./receiving";
import type { Preparation } from "../components/PrepareChecklist";

/** Fields of a receive card. "subject" is the item / water system / department / machine. */
export type FieldKey =
  | "subject" | "batchLot" | "causeOfTesting" | "controlNumber" | "sampledBy" | "sampledAt" | "productionStage" | "quantity" | "volume"
  | "mfgDate" | "expDate" | "supplier" | "samplingMethod" | "cleaningDate" | "previousProduct" | "previousBatch" | "cleaningTechniques" | "comments";
export type ValueKey = Exclude<FieldKey, "subject">;

export type FieldKind = "subject" | "text" | "lookup" | "datetime" | "date" | "month" | "volume";

export interface FieldDef {
  key: FieldKey;
  label: string;
  kind: FieldKind;
  required?: boolean;
  /** Lookup list (GET /api/lookups) behind a "lookup" field. */
  list?: string;
  /** Columns taken in a 4-column grid. */
  span?: number;
  /** Header texts that map a pasted column to this field (compared without spaces and punctuation). */
  aliases: string[];
}

const subjectLabel: Record<Category, string> = {
  FinishedProduct: "Product", RawMaterial: "Material", PackagingMaterial: "Material",
  Water: "Water system", EnvironmentalMonitoring: "Department", AfterCleaning: "Machine",
};

export const subjectNoun = (c: Category) => subjectLabel[c].toLowerCase();

const SUBJECT_ALIASES = ["product", "material", "item", "name", "productname", "materialname", "watersystem", "system", "department", "dept", "machine", "equipment"];

const F: Record<Exclude<FieldKey, "subject">, Omit<FieldDef, "key">> = {
  batchLot: { label: "Batch / lot no.", kind: "text", required: true, aliases: ["batch", "lot", "batchlot", "batchno", "lotno", "batchlotno", "batchnumber", "lotnumber"] },
  causeOfTesting: { label: "Cause of testing", kind: "lookup", list: "CauseOfTesting", required: true, aliases: ["cause", "causeoftesting", "reason", "purpose"] },
  controlNumber: { label: "Control no.", kind: "text", aliases: ["controlno", "control", "controlnumber", "ctrl", "ctrlno"] },
  sampledBy: { label: "Sampled by", kind: "lookup", list: "Sampler", aliases: ["sampledby", "sampler", "collectedby"] },
  sampledAt: { label: "Sampled at", kind: "datetime", required: true, aliases: ["sampledat", "sampleddate", "sampleddatetime", "datesampled", "samplingdate", "sampledon", "date"] },
  productionStage: { label: "Production stage", kind: "lookup", list: "ProductionStage", aliases: ["stage", "productionstage"] },
  quantity: { label: "Quantity", kind: "text", aliases: ["quantity", "qty", "amount"] },
  volume: { label: "Volume", kind: "volume", aliases: ["volume", "vol", "volumeml", "volumemlml"] },
  mfgDate: { label: "Mfg date", kind: "month", aliases: ["mfg", "mfgdate", "manufacturingdate", "manufactured", "productiondate", "mfd"] },
  expDate: { label: "Exp date", kind: "month", aliases: ["exp", "expdate", "expiry", "expirydate", "expirationdate", "expirydate"] },
  supplier: { label: "Supplier", kind: "text", aliases: ["supplier", "vendor", "manufacturer"] },
  samplingMethod: { label: "Sampling method", kind: "lookup", list: "SamplingMethod", aliases: ["samplingmethod", "method"] },
  cleaningDate: { label: "Cleaning date", kind: "date", aliases: ["cleaningdate", "cleaned", "dateofcleaning"] },
  previousProduct: { label: "Previous product", kind: "text", required: true, aliases: ["previousproduct", "prevproduct", "lastproduct"] },
  previousBatch: { label: "Previous batch", kind: "text", required: true, aliases: ["previousbatch", "prevbatch", "lastbatch", "previousbatchno"] },
  cleaningTechniques: { label: "Cleaning techniques", kind: "lookup", list: "CleaningTechnique", aliases: ["cleaningtechniques", "cleaningtechnique", "techniques", "technique"] },
  comments: { label: "Comments", kind: "text", aliases: ["comments", "comment", "remarks", "notes", "note"] },
};

/** Fields of a card per category, in layout order (this is also the column order assumed when pasting without a header). */
export function cardFields(category: Category): FieldDef[] {
  const f = (key: Exclude<FieldKey, "subject">, extra: Partial<FieldDef> = {}): FieldDef => ({ key, ...F[key], ...extra });
  const subject: FieldDef = { key: "subject", label: subjectLabel[category], kind: "subject", required: true, span: 2, aliases: SUBJECT_ALIASES };
  if (usesItem(category))
    return [
      subject, f("batchLot"), f("causeOfTesting"), f("controlNumber"), f("sampledBy"), f("sampledAt"), f("productionStage"), f("quantity"),
      f("mfgDate"), f("expDate"), ...(category !== "FinishedProduct" ? [f("supplier")] : []), f("comments", { span: 2 }),
    ];
  if (category === "Water")
    return [subject, f("causeOfTesting"), f("controlNumber"), f("sampledAt"), f("sampledBy"), f("volume"), f("samplingMethod"), f("comments", { span: 2 })];
  if (category === "EnvironmentalMonitoring")
    return [subject, f("causeOfTesting"), f("controlNumber"), f("sampledAt"), f("sampledBy"), f("comments", { span: 2 })];
  return [
    subject, f("previousProduct"), f("previousBatch"), f("cleaningDate"), f("cleaningTechniques"), f("causeOfTesting"), f("controlNumber"),
    f("sampledAt"), f("sampledBy"), f("comments", { span: 2 }),
  ];
}

export interface ReceiveCard {
  key: string;
  category: Category;
  subjectId: number | null;
  /** Name typed or pasted that matched no item / group (flagged on the card). */
  subjectText: string;
  values: Record<ValueKey, string>;
  /** Tests chosen with "Edit tests" (items only); null = the item's configured tests. */
  testDefIds: number[] | null;
  prep: Preparation | null;
  touched: Record<string, boolean>;
  expanded: boolean;
  serverError: string;
}

const VALUE_KEYS = Object.keys(F) as ValueKey[];
let counter = 0;

export function newCard(category: Category, values: Partial<Record<ValueKey, string>> = {}): ReceiveCard {
  const v = {} as Record<ValueKey, string>;
  for (const k of VALUE_KEYS) v[k] = "";
  return { key: `c${++counter}`, category, subjectId: null, subjectText: "", values: { ...v, ...values }, testDefIds: null, prep: null, touched: {}, expanded: true, serverError: "" };
}

/** A new card carries over cause of testing, sampled by and sampled at from the previous one. */
export function nextCard(prev: ReceiveCard | undefined, category: Category, now: string): ReceiveCard {
  return newCard(prev?.category ?? category, {
    causeOfTesting: prev?.values.causeOfTesting ?? "Routine", sampledBy: prev?.values.sampledBy ?? "", sampledAt: prev?.values.sampledAt || now,
  });
}

export function duplicateCard(c: ReceiveCard): ReceiveCard {
  return { ...newCard(c.category), subjectId: c.subjectId, subjectText: c.subjectText, values: { ...c.values }, testDefIds: c.testDefIds ? [...c.testDefIds] : null, prep: c.prep ? { ...c.prep, limitConfigIds: [...c.prep.limitConfigIds] } : null };
}

/** True when the card holds nothing the user typed (cause, sampled by and sampled at are defaults or carried over). */
export function isCardPristine(c: ReceiveCard): boolean {
  return c.subjectId == null && !c.subjectText && c.testDefIds == null && !c.prep &&
    VALUE_KEYS.every((k) => k === "causeOfTesting" || k === "sampledAt" || k === "sampledBy" || c.values[k] === "");
}

// ---------------------------------------------------------------- months

/** "2026-11" (month picker value) → "2026-11-01" (what the API stores); anything else → null. */
export function monthToDate(month: string): string | null {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? `${month}-01` : null;
}

/** "2026-11" → "11/2026" (display). */
export function formatMonth(month: string): string {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  return m ? `${m[2]}/${m[1]}` : month;
}

/** Typed "11/2026" (or 11-2026, 2026-11, a full date) → "2026-11"; unknown text is returned as typed. */
export function parseMonth(text: string): string {
  const t = text.trim();
  if (!t) return "";
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(t)) return t;
  const mm = /^(\d{1,2})[/.-](\d{4})$/.exec(t);
  if (mm && +mm[1] >= 1 && +mm[1] <= 12) return `${mm[2]}-${mm[1].padStart(2, "0")}`;
  const d = normaliseDate(t, false);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.slice(0, 7) : t;
}

// ---------------------------------------------------------------- validation

export type CardErrors = Partial<Record<FieldKey, string>>;

const missing: Record<string, string> = {
  batchLot: "Enter the batch / lot number", causeOfTesting: "Choose the cause of testing", sampledAt: "Enter when it was sampled",
  previousProduct: "Enter the previous product", previousBatch: "Enter the previous batch",
};

/** All errors of a card (shown on blur, or all at once on submit). */
export function validateCard(c: ReceiveCard, now: Date = new Date()): CardErrors {
  const errors: CardErrors = {};
  for (const f of cardFields(c.category)) {
    const v = f.key === "subject" ? "" : c.values[f.key].trim();
    if (f.key === "subject") {
      if (c.subjectId == null)
        errors.subject = c.subjectText ? `“${c.subjectText}” was not found. Choose it from the list.` : `Choose a ${subjectNoun(c.category)}`;
      continue;
    }
    if (f.required && !v) { errors[f.key] = missing[f.key] ?? `${f.label} is required`; continue; }
    if (!v) continue;
    if (f.kind === "datetime") {
      const ms = Date.parse(v);
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) || Number.isNaN(ms)) errors[f.key] = "Enter a valid date and time";
      else if (ms > now.getTime() + 86_400_000) errors[f.key] = "Sampled at cannot be in the future";
    } else if (f.kind === "date") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) errors[f.key] = "Enter a valid date";
    } else if (f.kind === "month") {
      if (!monthToDate(v)) errors[f.key] = "Use MM/yyyy";
    } else if (f.kind === "volume") {
      if (!(Number(v) > 0)) errors[f.key] = "Enter a number above 0";
    }
  }
  if (!errors.mfgDate && !errors.expDate && c.values.mfgDate && c.values.expDate && c.values.expDate < c.values.mfgDate)
    errors.expDate = "Expiry is before the manufacturing date";
  return errors;
}

/** Errors to show now: the touched fields, or all of them once the user tried to submit. */
export function visibleErrors(c: ReceiveCard, errors: CardErrors, submitted: boolean): CardErrors {
  if (submitted) return errors;
  return Object.fromEntries(Object.entries(errors).filter(([k]) => c.touched[k])) as CardErrors;
}

// ---------------------------------------------------------------- summaries

export interface SummaryContext {
  subjectName: string;
  /** Tests the sample will get (items). */
  testCount?: number | null;
  /** Locations chosen in the preparation checklist (water / EM / after cleaning). */
  locationCount?: number;
}

/** "Batch AZI-2606-009 · Routine" (header of an expanded card). */
export function cardDetail(c: ReceiveCard): string {
  const v = c.values;
  const parts = usesItem(c.category)
    ? [v.batchLot && `Batch ${v.batchLot}`, v.causeOfTesting]
    : c.category === "AfterCleaning"
      ? [v.previousProduct && `after ${v.previousProduct}${v.previousBatch ? ` ${v.previousBatch}` : ""}`, v.causeOfTesting]
      : [v.causeOfTesting];
  return parts.filter(Boolean).join(" · ");
}

const LOCATION_WORD: Partial<Record<Category, [string, string]>> = {
  Water: ["point", "points"], EnvironmentalMonitoring: ["room", "rooms"], AfterCleaning: ["part", "parts"],
};

/** One line of a collapsed card: "Azithromycin 250 mg tablets · Batch AZI-2606-009 · Routine · 5 tests". */
export function cardSummary(c: ReceiveCard, ctx: SummaryContext): string {
  const parts: string[] = [ctx.subjectName || c.subjectText || `No ${subjectNoun(c.category)} chosen`];
  const detail = cardDetail(c);
  if (detail) parts.push(detail);
  if (usesItem(c.category)) {
    if (ctx.testCount != null) parts.push(`${ctx.testCount} ${ctx.testCount === 1 ? "test" : "tests"}`);
  } else {
    const [one, many] = LOCATION_WORD[c.category] ?? ["location", "locations"];
    parts.push(ctx.locationCount ? `${ctx.locationCount} ${ctx.locationCount === 1 ? one : many}` : `${many} not chosen yet`);
  }
  return parts.join(" · ");
}

/** Names of the locations that have at least one chosen test, in checklist order. */
export function chosenLocationNames(checklist: Checklist, limitConfigIds: number[]): string[] {
  const chosen = new Set(limitConfigIds);
  return checklist.locations.filter((l) => l.tests.some((t) => chosen.has(t.limitConfigId))).map((l) => l.location.name);
}

export function storageText(prep: Preparation | null): string {
  if (!prep?.storageCondition) return "";
  return prep.storageCondition === "Refrigerator" ? `Refrigerator${prep.storageHours ? ` ${prep.storageHours} h` : ""}` : "Room temperature";
}

// ---------------------------------------------------------------- API rows

/** Body row of POST /api/samples/receive. */
export function toReceiveRow(c: ReceiveCard): Record<string, unknown> {
  const v = (k: ValueKey) => c.values[k].trim();
  const base = {
    sampledAt: v("sampledAt"), controlNumber: v("controlNumber"), causeOfTesting: v("causeOfTesting"), sampledBy: v("sampledBy"), comments: v("comments"),
  };
  if (usesItem(c.category))
    return {
      ...base, itemId: c.subjectId, batchLot: v("batchLot"), productionStage: v("productionStage"), quantity: v("quantity"),
      mfgDate: monthToDate(v("mfgDate")), expDate: monthToDate(v("expDate")), supplier: v("supplier"), testDefIds: c.testDefIds,
    };
  const prep = c.prep && c.prep.limitConfigIds.length > 0 ? c.prep : null;
  const out: Record<string, unknown> = {
    ...base, groupId: c.subjectId, limitConfigIds: prep?.limitConfigIds ?? [],
    storageCondition: prep?.storageCondition || null, storageHours: prep?.storageHours ? Number(prep.storageHours) : null,
  };
  if (c.category === "Water") {
    out.quantity = v("volume") ? `${Number(v("volume"))} mL` : "";
    out.samplingMethod = v("samplingMethod");
  } else if (c.category === "AfterCleaning") {
    Object.assign(out, {
      previousProduct: v("previousProduct"), previousBatch: v("previousBatch"), cleaningDate: v("cleaningDate") || null, cleaningTechniques: v("cleaningTechniques"),
    });
  }
  return out;
}

/** "Row 2: Batch / lot number is required." → row 2 (1-based); messages without a row prefix → null. */
export function parseServerError(message: string): { row: number | null; text: string } {
  const m = /^Row (\d+): ([\s\S]*)$/.exec(message);
  return m ? { row: Number(m[1]), text: m[2] } : { row: null, text: message };
}

// ---------------------------------------------------------------- paste

/** Splits text copied from Excel into rows of cells (tab separated; quoted cells may hold tabs and line breaks). */
export function parsePasteText(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/\r\n?/g, "\n");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === "\t") { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  row.push(cell);
  rows.push(row);
  return rows.filter((r) => r.some((c) => c.trim() !== "")).map((r) => r.map((c) => c.trim()));
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function fieldOfHeader(text: string, fields: FieldDef[]): FieldKey | null {
  const n = norm(text);
  if (!n) return null;
  return fields.find((f) => norm(f.label) === n || f.aliases.includes(n))?.key ?? null;
}

/** The first row is a header when some cell names a field and none looks like a date. */
export function detectHeader(rows: string[][], fields: FieldDef[]): boolean {
  const first = rows[0];
  if (!first || rows.length < 2) return false;
  const looksLikeDate = (c: string) => /^\d{4}-\d{1,2}-\d{1,2}/.test(c) || /^\d{1,2}[/.]\d{1,2}[/.]\d{4}/.test(c);
  return first.some((c) => fieldOfHeader(c, fields)) && !first.some(looksLikeDate);
}

/** Field (or null = "Not imported") for each pasted column: from the header text, or from the field order of the type. */
export function guessMapping(columns: number, header: string[] | null, fields: FieldDef[]): (FieldKey | null)[] {
  const used = new Set<FieldKey>();
  const out: (FieldKey | null)[] = [];
  for (let i = 0; i < columns; i++) {
    const guess = header ? fieldOfHeader(header[i] ?? "", fields) : (fields[i]?.key ?? null);
    if (guess && !used.has(guess)) { used.add(guess); out.push(guess); } else out.push(null);
  }
  return out;
}

export interface PasteContext {
  category: Category;
  /** Item or group matched by name or code (case-insensitive); the item's category tells raw from packaging material. */
  matchSubject: (text: string) => { id: number; category: Category } | null;
  /** Display name of a matched item / group (preview). */
  nameOf: (id: number, category: Category) => string;
  now: string;
}

/** Converts a pasted cell to the card's stored form for the field. */
export function cellValue(field: FieldDef, text: string): string {
  const t = text.trim();
  if (!t) return "";
  switch (field.kind) {
    case "datetime": return normaliseDate(t, true);
    case "date": return normaliseDate(t, false);
    case "month": return parseMonth(t);
    case "volume": return t.replace(/\s*ml$/i, "").replace(",", ".");
    default: return t;
  }
}

/** One new card per pasted row, using the column mapping. Unmatched names stay on the card as `subjectText`. */
export function cardsFromPaste(rows: string[][], mapping: (FieldKey | null)[], ctx: PasteContext): ReceiveCard[] {
  return rows.map((cells) => {
    // Columns that are not pasted get the usual defaults; pasted but empty cells stay empty (and are flagged).
    const card = newCard(ctx.category, {
      sampledAt: mapping.includes("sampledAt") ? "" : ctx.now, causeOfTesting: mapping.includes("causeOfTesting") ? "" : "Routine",
    });
    card.expanded = false;
    mapping.forEach((key, i) => {
      if (!key) return;
      const text = (cells[i] ?? "").trim();
      if (key === "subject") {
        const hit = text ? ctx.matchSubject(text) : null;
        if (hit) { card.subjectId = hit.id; card.category = hit.category; } else card.subjectText = text;
        return;
      }
      const def = cardFields(card.category).find((f) => f.key === key) ?? cardFields(ctx.category).find((f) => f.key === key);
      if (def && text) card.values[key] = cellValue(def, text);
    });
    // Everything is checked at once: errors show on the collapsed card.
    for (const f of cardFields(card.category)) card.touched[f.key] = true;
    return card;
  });
}
