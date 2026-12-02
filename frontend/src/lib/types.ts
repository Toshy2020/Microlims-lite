export type Category = "FinishedProduct" | "RawMaterial" | "Water" | "EnvironmentalMonitoring" | "AfterCleaning";
export type ResultStatus = "WithinLimits" | "AlertLimitExceeded" | "ActionLimitExceeded" | "OutOfSpecification" | "LimitsNotConfigured";
export type ResultKind = "Count" | "PresenceAbsence";
export type ReviewState = "Entered" | "Reviewed";
export type Role = "Analyst" | "Supervisor";

export interface Me {
  username: string;
  displayName: string;
  role: Role;
}

export interface TestDef {
  id: number;
  code: string;
  name: string;
  kind: ResultKind;
  unit: string;
  isActive: boolean;
}

export interface Item {
  id: number;
  category: Category;
  name: string;
  code: string;
  sopNumber: string;
  supplier: string;
  isActive: boolean;
}

export interface Location {
  id: number;
  category: Category;
  group: string;
  name: string;
  subType: string;
  grade: string;
  positions: string;
  isActive: boolean;
}

export interface Limit {
  id: number;
  testDefId: number;
  testCode: string;
  itemId: number | null;
  locationId: number | null;
  category: Category;
  subject: string;
  sampleType: string;
  alert: string;
  action: string;
  spec: string;
  unit: string;
  isActive: boolean;
}

export interface Organism {
  id: number;
  scientificName: string;
  atccNumber: string;
  commonName: string;
}

export interface ApplicableTest {
  testDefId: number;
  code: string;
  name: string;
  kind: ResultKind;
  unit: string;
  sampleType: string;
  alert: string;
  action: string;
  spec: string;
}

export interface ResultRow {
  id: number;
  sampleId: number;
  sampleNo: string;
  category: Category;
  subject: string;
  group: string;
  grade: string;
  subType: string;
  batchLot: string;
  supplier: string;
  samplingPosition: string;
  sampleType: string;
  sampledAt: string;
  cleaningDate: string | null;
  testDate: string | null;
  readDate: string | null;
  testDefId: number;
  testCode: string;
  testName: string;
  result: string;
  numericValue: number | null;
  isTntc: boolean;
  unit: string;
  status: ResultStatus;
  alertLimit: string;
  actionLimit: string;
  specLimit: string;
  analyst: string;
  reviewState: ReviewState;
  reviewedBy: string;
  organismText: string;
  comments: string;
  itemId: number | null;
  locationId: number | null;
}

export interface ResultFilter {
  q?: string;
  category?: Category;
  itemId?: number;
  locationId?: number;
  group?: string;
  testDefId?: number;
  from?: string;
  to?: string;
  status?: ResultStatus;
  excursionsOnly?: boolean;
  reviewState?: ReviewState;
  analyst?: string;
  grade?: string;
  supplier?: string;
  itemIds?: number[];
  locationIds?: number[];
}

export interface Page<T> {
  items: T[];
  total: number;
  pageNo: number;
  pageSize: number;
}

export interface TrendPoint {
  date: string;
  value: number | null;
  raw: string;
  status: ResultStatus;
  sampleNo: string;
  resultId: number;
  position: string;
}

export interface TrendStats {
  n: number;
  mean: number | null;
  max: number | null;
  overAlert: number;
  overAction: number;
  outOfSpec: number;
  pctOverAlert: number;
  pctOverAction: number;
  excursions: number;
}

export interface TrendSeries {
  key: string;
  label: string;
  points: TrendPoint[];
  alert: string;
  action: string;
  spec: string;
  alertValue: number | null;
  actionValue: number | null;
  specValue: number | null;
  unit: string;
  stats: TrendStats;
}

export interface GroupRow {
  key: string;
  n: number;
  withinLimits: number;
  alert: number;
  action: number;
  outOfSpec: number;
  noLimits: number;
  max: number | null;
  mean: number | null;
  pctCompliant: number;
}

export interface ReportDefinition {
  filter: ResultFilter;
  groupBy?: string | null;
  columns?: string[] | null;
  chart?: boolean;
}

export interface HistoryEntry {
  id: number;
  at: string;
  by: string;
  action: string;
  field: string;
  oldValue: string;
  newValue: string;
  reason: string;
}
