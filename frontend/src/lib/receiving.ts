import type { Category } from "./types";
import { usesItem } from "./format";

/** One editable row of the receiving grid (all strings, as typed). */
export interface ReceiveDraft {
  key: string;
  subjectId: number | null;
  batchLot: string;
  controlNumber: string;
  causeOfTesting: string;
  productionStage: string;
  sampledBy: string;
  sampledAt: string;
  quantity: string;
  mfgDate: string;
  expDate: string;
  supplier: string;
  samplingPosition: string;
  sampleType: string;
  cleaningDate: string;
  previousProduct: string;
  previousBatch: string;
  cleaningTechniques: string;
  comments: string;
}

export interface ReceiveColumn {
  key: keyof ReceiveDraft;
  header: string;
  /** Pasted text in this column is matched to an option (item / location name or code). */
  kind?: "subject" | "date" | "datetime" | "lookup";
  required?: boolean;
  width?: number;
}

/** Columns per category, following the MicroLIMS receiving grid. */
export function receiveColumns(category: Category): ReceiveColumn[] {
  const common: ReceiveColumn[] = [
    { key: "causeOfTesting", header: "Cause of testing", kind: "lookup", required: true, width: 150 },
    { key: "controlNumber", header: "Control no.", width: 120 },
    { key: "sampledBy", header: "Sampled by", kind: "lookup", width: 140 },
    { key: "sampledAt", header: "Sampled at", kind: "datetime", required: true, width: 200 },
  ];
  if (usesItem(category))
    return [
      { key: "subjectId", header: category === "FinishedProduct" ? "Product" : "Material", kind: "subject", required: true, width: 230 },
      { key: "batchLot", header: "Batch / lot no.", required: true, width: 130 },
      ...common,
      { key: "productionStage", header: "Production stage", kind: "lookup", width: 140 },
      { key: "quantity", header: "Quantity", width: 100 },
      { key: "mfgDate", header: "Mfg date", kind: "date", width: 150 },
      { key: "expDate", header: "Exp date", kind: "date", width: 150 },
      ...(category !== "FinishedProduct" ? [{ key: "supplier", header: "Supplier", width: 140 } as ReceiveColumn] : []),
      { key: "comments", header: "Comments", width: 180 },
    ];
  // Water / EM / After Cleaning: one sample per water system / department / machine (MicroLIMS receiving);
  // the rooms, points or parts are chosen in the preparation checklist.
  if (category === "Water")
    return [
      { key: "subjectId", header: "Water system", kind: "subject", required: true, width: 200 },
      ...common,
      { key: "quantity", header: "Quantity", width: 110 },
      { key: "comments", header: "Comments", width: 180 },
    ];
  if (category === "EnvironmentalMonitoring")
    return [{ key: "subjectId", header: "Department", kind: "subject", required: true, width: 200 }, ...common, { key: "comments", header: "Comments", width: 180 }];
  return [
    { key: "subjectId", header: "Machine", kind: "subject", required: true, width: 180 },
    { key: "previousProduct", header: "Previous product", required: true, width: 170 },
    { key: "previousBatch", header: "Previous batch", required: true, width: 130 },
    { key: "cleaningDate", header: "Cleaning date", kind: "date", width: 150 },
    { key: "cleaningTechniques", header: "Cleaning techniques", kind: "lookup", width: 160 },
    ...common,
    { key: "comments", header: "Comments", width: 180 },
  ];
}

let counter = 0;
export function emptyDraft(defaults: Partial<ReceiveDraft> = {}): ReceiveDraft {
  return {
    key: `r${++counter}`, subjectId: null, batchLot: "", controlNumber: "", causeOfTesting: "", productionStage: "", sampledBy: "",
    sampledAt: "", quantity: "", mfgDate: "", expDate: "", supplier: "", samplingPosition: "", sampleType: "", cleaningDate: "",
    previousProduct: "", previousBatch: "", cleaningTechniques: "", comments: "", ...defaults,
  };
}

/** Normalises pasted dates: yyyy-mm-dd, dd/mm/yyyy or dd.mm.yyyy (optionally with hh:mm). Unknown → as typed. */
export function normaliseDate(text: string, withTime: boolean): string {
  const t = text.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/.exec(t);
  let y: string, mo: string, d: string, h: string | undefined, mi: string | undefined;
  if (m) [, y, mo, d, h, mi] = m;
  else if ((m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})(?:\s+(\d{1,2}):(\d{2}))?/.exec(t))) [, d, mo, y, h, mi] = m;
  else return t;
  const p = (s: string) => s.padStart(2, "0");
  const date = `${y}-${p(mo)}-${p(d)}`;
  return withTime ? `${date}T${p(h ?? "08")}:${mi ?? "00"}` : date;
}

/**
 * Turns text copied from Excel (tab-separated rows) into drafts, filling columns left to right
 * from `startColumn`. `matchSubject` turns a name / code into an id (or null when not found).
 */
export function parsePaste(
  text: string,
  columns: ReceiveColumn[],
  startColumn: number,
  matchSubject: (text: string) => number | null,
  defaults: Partial<ReceiveDraft>,
): { rows: ReceiveDraft[]; unmatched: string[] } {
  const unmatched: string[] = [];
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim() !== "");
  const rows = lines.map((line) => {
    const draft = emptyDraft(defaults);
    line.split("\t").forEach((cell, i) => {
      const col = columns[startColumn + i];
      if (!col) return;
      const v = cell.trim();
      if (col.kind === "subject") {
        const id = matchSubject(v);
        if (id == null && v) unmatched.push(v);
        draft.subjectId = id;
      } else if (col.kind === "date" || col.kind === "datetime") {
        (draft as unknown as Record<string, string>)[col.key] = v ? normaliseDate(v, col.kind === "datetime") : "";
      } else {
        (draft as unknown as Record<string, string>)[col.key] = v;
      }
    });
    return draft;
  });
  return { rows, unmatched };
}
