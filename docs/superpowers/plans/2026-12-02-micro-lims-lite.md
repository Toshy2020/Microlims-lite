# MicroLIMS Lite Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A self-contained, offline web app for the micro lab to enter, flag, search, trend, report and export results for Product, Raw Material, Water, EM and After Cleaning.

**Architecture:** One ASP.NET Core process serves a JSON API and the built React SPA from `wwwroot`. Data in one SQLite file via EF Core. Limit logic copied from `Toshy2020/MicroLIMS`; master data seeded from its migration JSON exports.

**Tech Stack:** .NET 10, ASP.NET Core minimal APIs, EF Core 10 + SQLite, ClosedXML, xUnit; React 19 + TypeScript + Vite + MUI + Recharts + Vitest.

**Spec:** `docs/specs/2026-12-02-micro-lims-lite-design.md`

## Global Constraints

- No network access at runtime; no CDN assets.
- English only; no i18n library.
- One SQLite file (`data/microlims-lite.db` next to the exe, overridable by `ConnectionStrings:Default`).
- Roles exactly `Analyst` and `Supervisor`.
- Result flags exactly: `WithinLimits`, `AlertLimitExceeded`, `ActionLimitExceeded`, `OutOfSpecification`, `LimitsNotConfigured`.
- Categories exactly: `FinishedProduct`, `RawMaterial`, `Water`, `EnvironmentalMonitoring`, `AfterCleaning`.
- Publish target: self-contained `win-x64` folder + `Start MicroLIMS Lite.bat`; default port 8000.

## Review Focus

1. Limit text with thousands separators or units ("1,000", "100 CFU/g") — must evaluate the same as the full MicroLIMS (copied tests).
2. Count entries `<1`, `< 10`, `TNTC`, blank, negative or non-numeric — `<n` → numeric 0 and Within/limits evaluated on 0; `TNTC` → ActionLimitExceeded; others rejected with a 400.
3. Presence/Absence result when spec expects Absent → `Present` = OutOfSpecification; `Absent` = WithinLimits.
4. Editing a Reviewed result as Analyst → 403; as Supervisor without reason → 400; with reason → history row written.
5. Date-range filters are inclusive of the end date (results sampled on the end date appear).

---

### Task 1: Scaffold solution, copy limit logic + tests

**Files:** `backend/MicroLimsLite.sln`, `backend/MicroLimsLite.Core/{Enums.cs,SpecLimitParser.cs,ResultValueParser.cs,ResultEvaluator.cs}`, `backend/MicroLimsLite.Tests/{SpecLimitParserTests.cs,ResultEvaluatorTests.cs}`, `.gitignore`

**Interfaces — Produces:**
- `SpecLimitParser.Parse(string?) -> ParsedSpecLimit`, `SpecLimitParser.Compare(decimal, alert, action, spec) -> (ResultStatus, string?)` (copied verbatim).
- `ResultValueParser.Parse(string raw, ResultKind kind) -> ParsedResultValue(decimal? Numeric, bool? Present, bool IsTntc, string Normalized)`; throws `ArgumentException` for invalid.
- `ResultEvaluator.Evaluate(ParsedResultValue v, ResultKind kind, string? alert, string? action, string? spec) -> ResultStatus`.
- `enum ResultKind { Count, PresenceAbsence }`.

- [ ] Copy `SpecLimitParserTests` theories (drop DB-based tests); run → fail (no type).
- [ ] Copy `SpecLimitParser.cs` + `ResultStatus`; run → pass.
- [ ] Tests for Review Focus 2 & 3 (`"<1"`→0 Within; `"TNTC"`→Action; `"abc"`/`"-5"` throw; `"Present"` vs spec `Absent`→OOS; `"Absent"`→Within; no limits → LimitsNotConfigured). Implement; pass. Commit.

### Task 2: Data model, DbContext, seed import

**Files:** `MicroLimsLite.Core/Entities/*.cs`, `MicroLimsLite.Core/Data/LabDbContext.cs`, `MicroLimsLite.Core/Data/SeedImporter.cs`, `MicroLimsLite.Api/Seed/source-data.json`, `phase2-source-data.json`

**Entities:** `User(Id, Username, DisplayName, PasswordHash, Role, IsActive)`; `TestDef(Id, Code, Name, Kind, Unit, IsActive)`; `Item(Id, Category[Product|RM], Name, Code, SopNumber, Supplier)`; `Location(Id, Category[Water|EM|AfterCleaning], Group, Name, SubType, Grade)` — Water: Group=location text, Name=point code; EM: Group=department, Name=room, Grade; AfterCleaning: Group=machine, Name=part, SubType=Swab/Rinse; `LimitConfig(Id, TestDefId, ItemId?, LocationId?, Alert, Action, Spec, Unit)`; `Organism`; `Sample(Id, SampleNo, Category, ItemId?, LocationId?, BatchLot, Supplier, SamplingPosition, SampleType, SampledAt, CleaningDate, Comments, CreatedBy, CreatedAt)`; `TestResult(Id, SampleId, TestDefId, RawValue, NumericValue, IsPresent, Status, AlertLimit, ActionLimit, SpecLimit, Unit, TestDate, ReadDate, OrganismText, Analyst, EnteredAt, ReviewState[Entered|Reviewed], ReviewedBy, ReviewedAt)`; `ResultHistory(Id, TestResultId, At, By, Action, Field, OldValue, NewValue, Reason)`; `SavedReport(Id, Name, DefinitionJson, CreatedBy)`.

- [ ] Test: `SeedImporter` on empty in-memory SQLite yields 9 EM rooms, 5 water points, 25 machine parts, items excluding "Smoke Test Item", tests with pathogen codes as PresenceAbsence, limits copied (e.g. SP301 TAMC-Water alert 50/action 70/spec 100). Implement; pass; idempotent on second run. Commit.

### Task 3: API host, auth, first-run setup

**Files:** `MicroLimsLite.Api/Program.cs`, `Endpoints/AuthEndpoints.cs`, `Auth/PasswordHasher` (ASP.NET Identity `PasswordHasher<User>`)
- Cookie auth; `POST /api/auth/login`, `/logout`, `GET /api/auth/me`, `GET /api/setup/status`, `POST /api/setup/first-user` (only when no users → Supervisor).
- Policies `Supervisor`; SPA fallback to `index.html`; DB auto-migrate (EnsureCreated) + seed at start.
- [ ] Integration tests (`WebApplicationFactory`): first-user once only; login wrong pw 401; protected endpoint 401 without cookie. Commit.

### Task 4: Master data API

`/api/tests`, `/api/items`, `/api/locations`, `/api/limits`, `/api/organisms`, `/api/users` — GET for all users, POST/PUT/DELETE(soft: IsActive=false) Supervisor only.
- [ ] Tests: analyst POST → 403; supervisor creates limit then GET shows it. Commit.

### Task 5: Results API

- `POST /api/samples` {category, itemId|locationId, batchLot, …, results:[{testDefId, rawValue, testDate, readDate, organismText}]} → evaluates using LimitConfig for (test,item|location) snapshotting limits onto the result.
- `POST /api/samples/grid` {category, sampledAt, entries:[{locationId, testDefId, rawValue}]} → one sample per location.
- `GET /api/samples/{id}`, `PUT /api/results/{id}` {rawValue, organismText, reason}, `POST /api/results/review` {ids}.
- `GET /api/entry-template?category&itemId|locationId` → tests + limits applicable.
- [ ] Tests for Review Focus 4; grid creates N samples; status computed server-side. Commit.

### Task 6: Search, trends, reports, exports API

- `GET /api/results/search?q&category&itemId&locationId&group&testDefId&from&to&status&reviewState&analyst&grade&page&pageSize&sort` → paged rows (flat `ResultRow`).
- `GET /api/trends?category&testDefId&itemIds|locationIds&from&to` → series per item/location + limits + stats(n, mean, max, pctOverAlert, pctOverAction, excursions).
- `POST /api/reports/run` {filters, columns, groupBy[none|month|group|location|item|grade|test|status]} → rows or grouped aggregates (n, excursions, max, mean, % compliant).
- `GET/POST/DELETE /api/reports/saved`; built-in starter definitions returned by `GET /api/reports/starters`.
- `POST /api/export/xlsx` {title, columns, rows} → ClosedXML file; `GET /api/export/all` → workbook of all tables; `GET /api/backup` (Supervisor) → DB file copy (SQLite backup API).
- Daily backup `BackgroundService` when `Backup:Folder` configured.
- [ ] Tests: Review Focus 5; trend stats; grouped report by month; xlsx endpoint returns valid workbook. Commit.

### Task 7: Frontend scaffold + copied shared components

`frontend/` Vite React TS; MUI theme copied; `api/client.ts` (fetch + cookie); layout with nav (Dashboard, Enter Results, Search, Trends, Reports, Setup[Supervisor]); Login and First-run pages. Copied/simplified: `exportCsv.ts`, `exportPdf.ts` (print window), `chartExport.ts`, `PageHeader`, `PageCard`, `ConfirmationDialog`, `QuickPeriodSelector`.
- [ ] Vitest: exportCsv escapes quotes/commas. Build outputs to `backend/MicroLimsLite.Api/wwwroot`. Commit.

### Task 8: Frontend pages

Enter Results (single sample form + grid mode), Search (filters + table + detail dialog with history, edit/review), Trends (copied SpcCharts-style Recharts line chart with ReferenceLines for limits), Reports (builder, starters, saved, PDF/Excel/CSV), Dashboard, Setup (CRUD tables for tests/items/locations/limits/users, backup button).
- [ ] Vitest for flag chip colors and grid entry parsing; manual Playwright smoke: login → enter EM grid → see flag → trend → export. Commit.

### Task 9: Packaging & docs

`scripts/publish.sh` (npm build → dotnet publish -c Release -r win-x64 --self-contained -p:PublishSingleFile=true → zip), `Start MicroLIMS Lite.bat`, `install-service.bat` (sc create), `README.md` (install, backup, restore, first run).
- [ ] Publish runs; linux-x64 publish smoke-started and `/api/setup/status` returns 200. Commit.
