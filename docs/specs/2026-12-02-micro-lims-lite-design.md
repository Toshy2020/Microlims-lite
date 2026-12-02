# MicroLIMS Lite — Design

Date: 2026-12-02
Status: Draft v2, awaiting approval

## 1. Intent

A lightweight, internal web app for the microbiology lab to replace paper and spreadsheets for:
recording micro results, trending them over time, searching, building reports, and exporting data.
It is a cut-down sibling of the full MicroLIMS (`Toshy2020/MicroLIMS`), reusing its lab data,
limit logic and UI pieces rather than re-creating them.

- **Users:** microbiology analysts (enter results) and supervisors (review, manage setup).
- **Status:** internal tracking tool, **not** part of the GMP quality system. No 21 CFR Part 11
  e-signatures, segregation-of-duties engine or validation package. Kept simple on purpose.
- **Language:** English only (no Arabic / RTL).
- **Success:** analysts enter a day's results faster than in Excel; a supervisor can produce any
  trend chart or report (and its Excel/PDF) in under a minute, without asking anyone.

## 2. Goals / Non-goals / Anti-goals

**Goals**
- Enter results for 5 sample categories: **Finished Product**, **Raw Material**, **Water**,
  **Environmental Monitoring (EM)**, **After Cleaning** (equipment swab / rinse per machine part).
- Automatic Within limits / Alert / Action / Out of specification flagging against configured limits.
- Trend charts with alert, action and spec limit lines.
- Search & filter across everything.
- Flexible report builder, savable report templates.
- Export to Excel (.xlsx), CSV and PDF; full database backup.
- Start with the lab's existing master data already loaded.

**Non-goals (v1)**
- Sample scheduling / monitoring plans, incubation & media tracking, workflow steps, instrument
  integration, labels, inventory, OOS/CAPA, document control, email/notifications, MFA/SSO, Arabic.

**Anti-goals**
- Needing internet access, a cloud account, a database server or a paid licence to run.
- Needing IT every time a test, location or limit is added (supervisors manage it in the app).
- Data entry slower than the current spreadsheet.
- Pulling in the full MicroLIMS's complexity (workflow engine, permissions matrix, audit-review modules).

## 3. Constraints

- Runs on **one Windows PC or server on the company network**; users open it in a browser.
- **Fully offline** — all JS/CSS bundled; no CDN.
- Delivered as **one self-contained folder** (no .NET, Node or database install needed on the lab PC);
  start with `Start MicroLIMS Lite.bat`; optional install as a Windows service so it survives reboots.
- All data in **one SQLite file** so backup = copy the file.

## 4. Approaches considered

| Approach | Trade-off | Decision |
|---|---|---|
| A. Same stack as MicroLIMS, cut down (.NET 10 + React + SQLite) | Logic, tests and UI components copy across; looks like the full app; more stripping than fresh writing | **Chosen** |
| B. Python/Flask fresh build | Smaller; only data and test cases reusable, logic rewritten | Rejected |
| Claude-hosted page / Power Apps | Data off-site or can't build from here | Rejected earlier |

## 5. Reuse from `Toshy2020/MicroLIMS`

| What | Source | How |
|---|---|---|
| Lab master data: 9 EM rooms + grades, 4 departments, 5 water points + assigned tests, 10 items (products/RM) + specs, 12 tests, 11 organisms | `docs/migrations/2026-08-14-source-data-export.json` | Seed import on first run (skip test/smoke rows such as "Smoke Test Item") |
| After-cleaning master data: 7 machines, 25 parts, 17 swab/rinse configurations with limits | `docs/migrations/2026-08-14-phase2-source-data-export.json` | Seed import on first run |
| Limit parsing & alert/action/spec comparison | `Application/Services/SpecLimitParser.cs`, `SpecificationEvaluator.cs` | Copy as-is (minus message-code plumbing) |
| Their unit tests (72 cases) | `Tests/UnitTests/SpecLimitParserTests.cs` (+ evaluator tests) | Copy as-is |
| Result status & limit-type enums, EM sample types | `Domain/Enums`, `Domain/Entities/RoomTestTypes.cs` | Copy, trim unused values |
| Trend / control-chart maths | `Application/Services/Spc/ControlChartCalculator.cs`, `ControlChartModels.cs` | Copy, trim |
| Trend chart UI (Recharts) | `frontend/.../controlChart/SpcCharts.tsx` | Copy, strip i18n |
| Report filter panel, location cascade filter, quick period selector, results table | `frontend/src/modules/reports/components/*` | Copy & simplify |
| CSV / PDF export, chart export | `components/lab/table/exportCsv.ts`, `exportRows.ts`, `reports/utils/exportPdf.ts`, `chartExport.ts` | Copy & simplify |
| Shared UI: DateField, PageHeader, PageCard, ConfirmationDialog, LoadingSpinner, theme | `frontend/src/components`, `frontend/src/theme` | Copy, strip i18n/RTL |

**Not reused:** entity model (too workflow-heavy — replaced by a flat result model below), EF migrations
(PostgreSQL-specific; new SQLite migrations), auth/permissions/SoD/e-signature/audit-review modules.

## 6. What it does

### 6.1 Users & roles
- Username + password logins (hashed). Roles: **Analyst**, **Supervisor**.
- Analyst: enter results, edit own results until reviewed, search, trend, report, export.
- Supervisor: + review results, edit any result (reason required), manage master data and users.
- **Change history** on every result: who, when, old → new value, reason. Simple log, not Part 11.

### 6.2 Master data (supervisor-managed, seeded from the full MicroLIMS)
- **Items** — Finished Product / Raw Material (name, code, SOP/STM number, supplier for RM).
- **Tests** — code, display name, result type **Count** (with unit) or **Presence/Absence**.
- **Specifications** per item + test: Alert / Action / Spec limit text (same syntax as full MicroLIMS:
  `100`, `NMT 100`, ranges), or "Absent".
- **Water points** — code, location, assigned tests with limits.
- **EM** — departments → rooms (grade) → sampling positions; per room + sample type
  (passive air, surface, active air, compressed air, drains) the test and limits.
- **After cleaning** — machines → parts; per part the sampling type (swab / rinse), test, limits.
- **Organisms** — for optional identification of excursions.

### 6.3 Entering results
Pick category, then fields adapt:

| Category | Key fields |
|---|---|
| Finished Product | product, batch no., sample date, tests (from its specs), result |
| Raw Material | material, lot no., supplier, sample date, tests, result |
| Water | water point, sample date/time, tests, result |
| EM | room, position, sample type, sample date/time, result |
| After Cleaning | machine, part, swab/rinse, cleaning date, sample date, product before/after (optional), result |

Common: auto sample ID (editable), test date, read date, analyst, comments, organism ID (optional).

- Several tests per sample on one screen (e.g. TAMC + TYMC + pathogens for one batch).
- **Grid entry** for EM (room → all positions), water (all points for a date) and after cleaning
  (machine → all parts): type counts down a column.
- Count entries accept numbers, `<1` / `<10` style and `TNTC`. P/A tests: Absent / Present.
- Flag on save using the copied evaluator: **Within limits / Alert / Action / Out of spec**, colour coded.
  No limits configured → "No limits" (shown, not treated as pass).
- Status **Entered → Reviewed**. Reviewed results locked except supervisor edit with reason.

### 6.4 Search
- Global box (sample ID, batch/lot, item, room, point, machine, organism).
- Filters: category, item/location cascade, test, date range, flag, status, analyst, grade.
- Sortable, paginated table; row → detail + change history.

### 6.5 Trending
- Category → item(s)/location(s) → test → period (quick periods: last 30 d, quarter, year, custom).
- Run chart with alert/action/spec lines, excursions highlighted; overlay several locations.
- Summary: n, mean, max, % over alert, % over action, excursion count.
- Export chart PNG, data Excel.

### 6.6 Reports
- Builder: source (any/all categories), filters, columns, grouping (month, room, grade, point,
  machine, item), optional chart. Save as named template.
- Starter reports: Monthly EM summary by room/grade; Water trend per point; After-cleaning results
  by machine; Excursion list; Product batch results summary; Raw material results by supplier;
  Pending review.
- On screen, PDF (header, period, generated by/on) and Excel.

### 6.7 Export & backup
- Any table → Excel / CSV. Full data export → one workbook.
- Supervisor "Backup now" (downloads DB copy) + optional daily automatic copy to a configured folder.

### 6.8 Screens

```
┌ MicroLIMS Lite ───────────────────────────────────────── user ▾ ┐
│ Dashboard │ Enter Results │ Search │ Trends │ Reports │ Setup   │
├─────────────────────────────────────────────────────────────────┤
│ Dashboard: results this week | excursions (30 d) | pending review│
│            excursions per month by category (mini chart)         │
└─────────────────────────────────────────────────────────────────┘
```

## 7. How it's built

- **Backend:** ASP.NET Core (.NET 10), EF Core with **SQLite**, minimal layering (API + Core + Tests),
  REST JSON API. Copied logic lives in Core.
- **Frontend:** React + TypeScript + Vite + Material UI + Recharts (same versions as full MicroLIMS),
  built into static files served by the backend — one process, one port (default 8000).
- **Excel:** ClosedXML (server-side). **PDF:** browser print-to-PDF of a print-styled page (as
  `exportPdf.ts` already does), so no PDF library needed.
- **Packaging:** `dotnet publish` self-contained win-x64 → zip containing exe, frontend, start script,
  README. Optional Windows-service install script.
- **First run:** creates DB, imports seed master data, asks for first supervisor account.
- **Tests:** copied SpecLimitParser/evaluator tests + new tests for result entry, search filters,
  report aggregation, exports; frontend Vitest for key components.
- **Repo:** new GitHub repository `Toshy2020/MicroLIMS-Lite` (proposed).

## 8. Left to the builder
- Exact layouts/styling (follow the full MicroLIMS theme).
- Sample-ID format default (e.g. `EM-2026-00123`).
- Trend math: `<n` plotted as 0; TNTC flagged Action and shown as a marker at the chart top.

## 9. Open (non-blocking)
- Importing historical results from spreadsheets — v1.1 candidate.
