# Receiving, Workspace, Item & Dropdown Configuration — Design

Date: 2026-12-02 · Status: approved in conversation ("a, go ahead")

## Intent
Bring the receiving and workspace concepts, item configuration and dropdown-list configuration from the full
MicroLIMS (`Toshy2020/MicroLIMS`) into MicroLIMS Lite, **without any testing workflow** (no workflow steps,
incubation, media, preparation, labels, e-signatures, OOS, retests, approval chain).

Decision: **receiving is the only way in** (option a). The one-step *Enter Results* screen is removed; samples are
received first and their results are entered later in the workspace.

## Source concepts (full MicroLIMS → Lite)
| MicroLIMS | Lite |
|---|---|
| *Receiving Configuration* page: Samplers, Cause of Testing, Production Stages name lists | **Dropdown lists** in Setup: Samplers, Cause of Testing, Production Stages, Cleaning Techniques, Units (`LookupItem`) |
| Seeded causes: Routine, Investigation, Retest, Periodic retest, Complaint; stage roles Bulk / In-process / Finished / Stability; cleaning techniques UV, HPLC, ICP | Same seeds |
| *Items* page + item workspace (Overview, Tests, Specifications tabs) | **Items** in Setup: list + workspace with Overview / Tests & Specifications. Adds Packaging Material category, min. sample quantity |
| *New Sample* multi-row entry grid (paste from Excel) and its columns per category | **Receive samples** dialog: multi-row grid with paste |
| *Receiving & Testing workspace* per lab (Products / RM-PM / …): register, status tiles, filter bar, row actions (view, edit details, void) | **Workspace** per area: Products · RM / PM · Water · EM · After Cleaning |
| Sample statuses | `Received → InTesting → ResultsComplete → Reviewed`, plus `Void` |

## Data model changes
- `SampleCategory.PackagingMaterial` (appended, prefix `PM`). Uses items.
- `Item`: `MinSampleQuantity`, `MinSampleQuantityUnit`. Item's assigned tests + specifications = its `LimitConfig` rows (unchanged table).
- `LookupItem(Id, ListKey, Name, IsActive, SortOrder)`; keys `Sampler`, `CauseOfTesting`, `ProductionStage`, `CleaningTechnique`, `Unit`.
- `Sample`: `Status`, `ControlNumber`, `CauseOfTesting`, `ProductionStage`, `SampledBy`, `Quantity`, `MfgDate`, `ExpDate`,
  `PreviousProduct`, `PreviousBatch`, `CleaningTechniques`, `VoidReason`. Existing `CreatedBy/CreatedAt` = received by / at.
- `ReviewState` gains `Pending` (a received test with no result yet).
- `SampleEvent(Id, SampleId, At, By, Action, Details)`: received, details edited (old → new), voided.
- Migration sets existing samples' status from their results (all reviewed → Reviewed, else ResultsComplete).

## Behaviour
- **Receive** (any user): rows of one category; each row needs item (+ batch) or location, sampled at, cause of testing.
  Tests come from the item's / location's configured tests (EM / After Cleaning filtered by sample type when set).
  A row with no configured tests is rejected with a message pointing to Setup. All tests start `Pending`.
- **Enter results** (workspace): `POST /api/results/enter` with many `{resultId, rawValue, …}` at once — one sample or a
  grid of many samples (Water / EM / After Cleaning). Same parsing / flagging as before. A pending result becomes
  `Entered` with the entering user as analyst. Editing an entered result keeps the existing rules (reason when reviewed or
  someone else's).
- **Sample status** is recomputed after every change: no result → Received; some → InTesting; all entered → ResultsComplete;
  all reviewed → Reviewed. Void is final.
- **Edit details** (supervisor, or the receiver while the sample is still Received): logged as SampleEvents.
- **Void** (supervisor, reason required): sample and its results disappear from search, trends, reports and dashboard.
- Search, trends, reports and exports ignore pending and void results; the register shows everything.
- Dashboard adds samples waiting for results.

## Out of scope
Workflow steps, incubation, media, preparation, labels, documents, e-signatures, OOS / retest, approval chain, analyst assignment.
