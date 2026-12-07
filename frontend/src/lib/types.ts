export type Category = "FinishedProduct" | "RawMaterial" | "PackagingMaterial" | "Water" | "EnvironmentalMonitoring" | "AfterCleaning";
export type ResultStatus = "WithinLimits" | "AlertLimitExceeded" | "ActionLimitExceeded" | "OutOfSpecification" | "LimitsNotConfigured";
export type ResultKind = "Count" | "PresenceAbsence";
export type ReviewState = "Pending" | "Entered" | "Reviewed";
export type SampleStatus = "NeedsPreparation" | "Received" | "InTesting" | "ResultsComplete" | "Reviewed" | "Void";

/** Water system, EM department or after-cleaning machine. */
export interface LocationGroup {
  id: number;
  category: Category;
  name: string;
  grade: string;
  code?: string;
  departmentId?: number | null;
  isActive: boolean;
}

export interface ChecklistTest {
  limitConfigId: number;
  testDefId: number;
  code: string;
  kind: ResultKind;
  sampleType: string;
  alert: string;
  action: string;
  spec: string;
  unit: string;
  samplingPoints: number | null;
}

export interface Checklist {
  group: LocationGroup;
  locations: { location: Location; parent: string | null; tests: ChecklistTest[] }[];
}

export interface LookupItem {
  id: number;
  listKey: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
}

export interface SampleRow {
  id: number;
  sampleNo: string;
  category: Category;
  subject: string;
  group: string;
  grade: string;
  batchLot: string;
  controlNumber: string;
  causeOfTesting: string;
  samplingPosition: string;
  sampleType: string;
  sampledAt: string;
  receivedAt: string;
  receivedBy: string;
  status: SampleStatus;
  tests: number;
  entered: number;
  reviewed: number;
  excursions: number;
  testCodes: string;
  locations: number;
}

export interface PendingRow {
  resultId: number;
  sampleId: number;
  sampleNo: string;
  category: Category;
  subject: string;
  group: string;
  grade: string;
  samplingPosition: string;
  sampleType: string;
  sampledAt: string;
  testDefId: number;
  testCode: string;
  kind: ResultKind;
  unit: string;
  alert: string;
  action: string;
  spec: string;
  locationId: number | null;
  description: string;
  samplingPoints: number | null;
}

export interface SampleFilter {
  categories?: Category[];
  status?: SampleStatus;
  openOnly?: boolean;
  q?: string;
  group?: string;
  from?: string;
  to?: string;
}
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
  minSampleQuantity: number | null;
  minSampleQuantityUnit: string;
  isActive: boolean;
}

export interface Location {
  id: number;
  category: Category;
  group: string;
  groupId: number | null;
  name: string;
  description: string;
  kind: string;
  parentId: number | null;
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
  samplingPoints: number | null;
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
  controlNumber: string;
  causeOfTesting: string;
  productionStage: string;
  sampledBy: string;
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

/** One monitoring run (a prepared Water / EM / After Cleaning sample) as a locations × tests matrix. */
export interface MatrixLocation {
  id: number;
  name: string;
  description: string;
  grade: string;
  kind: string;
}

export interface MatrixResult {
  id: number;
  locationId: number;
  testDefId: number;
  testCode: string;
  kind: ResultKind;
  sampleType: string;
  reviewState: ReviewState;
  rawValue: string;
  status: ResultStatus;
  readings: string;
  unit: string;
  alertLimit: string;
  actionLimit: string;
  specLimit: string;
  samplingPoints: number | null;
}

export interface MatrixRun {
  sample: {
    id: number;
    sampleNo: string;
    category: Category;
    group: { id: number; name: string; grade: string } | null;
    sampledAt: string;
    status: SampleStatus;
  };
  locations: MatrixLocation[];
  results: MatrixResult[];
}

export interface AddLocationsResult {
  added: number;
  alreadyPresent: number;
  tests: number;
  entered: number;
  status: SampleStatus;
}

// ---- After Cleaning machines, parts and the Excel import wizard
export type PartMethod = "Swab" | "Rinse" | "Swab+Rinse";

export interface MachineRow {
  id: number;
  name: string;
  code: string;
  departmentId: number | null;
  departmentName: string;
  isActive: boolean;
  partCount: number;
  swabParts: number;
  rinseParts: number;
  bothParts: number;
  testRows: number;
  partsWithoutTest: number;
  samePartsAs: string | null;
}

export interface MachineSummary {
  machines: number;
  activeMachines: number;
  parts: number;
  activeParts: number;
  swabRinseParts: number;
  partsWithoutTest: number;
}

export interface MachineList {
  summary: MachineSummary;
  total: number;
  partsTotal: number;
  items: MachineRow[];
}

export interface PartTestRow {
  id: number;
  testDefId: number;
  testCode: string;
  sampleType: string;
  spec: string;
  unit: string;
}

export interface PartRow {
  id: number;
  name: string;
  code: string;
  method: string;
  isActive: boolean;
  testDefId: number | null;
  testCode: string;
  spec: string;
  unit: string;
  rows: PartTestRow[];
}

export interface MachineDetail {
  machine: MachineRow;
  parts: PartRow[];
}

export type ImportField = "machine" | "machineCode" | "department" | "part" | "partCode" | "method";
export type ImportMapping = Record<ImportField, number | null>;

export interface ImportOptions {
  createMachines: boolean;
  skipExisting: boolean;
  updateMethod: boolean;
  testDefId: number;
  scopeMachineId: number | null;
}

export interface ImportDecisions {
  mapToMachine: Record<string, number>;
  inactiveMachines: Record<number, "activate" | "skip">;
}

export interface ImportUpload {
  token: string;
  fileName: string;
  headers: string[];
  rowCount: number;
  sampleRows: string[][];
}

export type RowOutcome = "NewPart" | "UpdatesMethod" | "DuplicateSkip" | "SkippedInactive" | "NeedsDecision" | "Error";

export interface PlanRow {
  index: number;
  sheetRow: number;
  machine: string;
  machineCode: string;
  department: string;
  part: string;
  partCode: string;
  method: string;
  outcome: RowOutcome;
  machineState: "Existing" | "Mapped" | "New" | "NameConflict" | "";
  machineId: number | null;
  existingPartId: number | null;
  twoTestRows: boolean;
  message: string;
  warning: string;
  sheetMachineKey: string;
}

export interface SheetMachine {
  key: string;
  name: string;
  code: string;
  rows: number;
  state: "Existing" | "Mapped" | "New" | "NameConflict" | "None";
  matchedId: number | null;
  matchedName: string | null;
  matchedInactive: boolean;
  decision: string | null;
}

export interface PlanSummary {
  totalRows: number;
  newParts: number;
  updatedParts: number;
  duplicatesSkipped: number;
  skippedByDecision: number;
  errors: number;
  needsDecision: number;
  newMachines: number;
  rowsAddedToExisting: number;
  twoTestRows: number;
  warnings: number;
  importCount: number;
  canImport: boolean;
}

export interface ImportPlan {
  rows: PlanRow[];
  sheetMachines: SheetMachine[];
  summary: PlanSummary;
}

export interface ImportResult {
  partsCreated: number;
  partsUpdated: number;
  machinesCreated: number;
  machinesUpdated: number;
  testRowsCreated: number;
  summary: PlanSummary;
}
