# MicroLIMS Lite

A lightweight web app for the microbiology lab to **enter results, flag them against limits, search, trend, report and export** for:

- **Finished Products** and **Raw Materials** (per batch / lot)
- **Water** (per sampling point)
- **Environmental Monitoring** (per room, sampling position and sample type)
- **After Cleaning** (equipment swab / rinse per machine part)

It is a cut-down sibling of the full [MicroLIMS](https://github.com/Toshy2020/MicroLIMS): it reuses its lab master data, its limit-evaluation logic and tests, and several UI pieces (see [Reuse](#reused-from-microlims)).

> **Internal tracking tool — not a GMP record.** There are no e-signatures or validation package. Results keep a simple change history (who, when, old → new, reason).

---

## Install on the lab PC (Windows)

1. Download `MicroLIMS-Lite-win-x64.zip` (see [Building the package](#building-the-package)) and unzip it to a permanent folder, e.g. `C:\MicroLIMS-Lite`.
2. Double-click **`Start MicroLIMS Lite.bat`**. A browser opens at `http://localhost:8000`.
3. The first time, create the **supervisor** account. Then go to **Setup → Users** to add analysts.
4. Other PCs on the network open `http://<lab-pc-name>:8000`. If they cannot connect, allow port 8000 in Windows Firewall (the service installer below does this for you).

Nothing else needs installing — no .NET, no database server, no internet.

### Run it permanently (recommended)

Right-click **`Install as Windows service.bat`** → *Run as administrator*. MicroLIMS Lite then starts with Windows, even when nobody is logged in. Use `Uninstall Windows service.bat` to remove it (your data is kept).

### Where the data lives

Everything is in **one file**: `data\microlims-lite.db` next to the program.

- **Backup now:** *Setup → Download backup* (supervisors) saves a copy of the database.
- **Automatic daily backup:** edit `appsettings.json` and set a folder (e.g. a network share):
  ```json
  "Backup": { "Folder": "\\\\fileserver\\QC\\MicroLIMS-Lite-backups", "Keep": 30 }
  ```
  A copy is written once a day and the newest 30 are kept.
- **Restore:** stop MicroLIMS Lite, replace `data\microlims-lite.db` with a backup file (rename it to `microlims-lite.db`), start it again.
- **Upgrade to a new version:** stop it, replace every file **except the `data` folder** (and your `appsettings.json` if you changed it), start it again. The database is upgraded automatically.

### Settings (`appsettings.json`)

| Setting | Default | Meaning |
|---|---|---|
| `Port` | `8000` | Port the web app listens on |
| `DataDirectory` | `data` next to the exe | Folder holding the database |
| `Backup:Folder` | *(empty = off)* | Folder for the automatic daily backup |
| `Backup:Keep` | `30` | Number of daily backups to keep |
| `SetupKey` | *(empty)* | If set, required to create the first supervisor account (use on public servers) |
| `BehindProxy` | `false` | Set `true` behind an HTTPS proxy / cloud host (the Docker image does) |
| `LoginAttemptsPerMinute` | `10` | Login attempts allowed per address per minute |

---

## Put it online (access from home and phone)

The repository includes a `Dockerfile` and a Render Blueprint (`render.yaml`), so it can run on [Render](https://render.com) with HTTPS and a persistent disk.

1. In Render: **New + → Blueprint**, connect GitHub and choose this repository, then **Apply**.
   It creates the `microlims-lite` web service (Starter plan) with a 1 GB disk mounted at `/data`. That is about US$7.25 a month in total; check Render's current pricing.
2. Wait for the first deploy to finish (about 5 minutes), then open the `https://microlims-lite-….onrender.com` address Render shows.
3. In Render → the service → **Environment**, copy the value of **`SetupKey`**. On the website, create the first supervisor account and paste that key when asked. Nobody without the key can claim the site before you do.
4. On a phone, open the address and choose **Add to Home Screen** to get an app icon.

Every push to `main` redeploys automatically. The database and login keys live on the disk, so they survive redeploys and restarts.

**Backups when online:** Render snapshots the disk daily. The app also writes a daily copy to `/data/backups`, which is on the same disk, so also use *Setup → Download backup* regularly and keep that copy somewhere else.

**Moving data between the lab PC and the online version:** download a backup from one, then stop the other and replace its `microlims-lite.db` with it. On Render that means using the Shell tab, or ask for an upload feature.

**Security when online:**
- The first account needs the setup key.
- Passwords must be at least 8 characters.
- Logins are limited to 10 attempts a minute per address.
- Cookies are HTTPS-only.
- Agree with QA / IT that results may be stored outside the company network.

The same image runs on any Docker host (Railway, Fly.io, Azure App Service, a company server): mount a persistent volume at `/data`, and set `SetupKey` and optionally `PORT`.

---

## Using it

| Screen | What you do there |
|---|---|
| **Dashboard** | Results this week, excursions in the last 30 days, results waiting for review, excursions per month, latest excursions. |
| **Workspace** | One tab per lab area: Finished Products · Raw & Packaging Materials · Water · EM · After Cleaning. **Receive samples** opens a full page with **one card per sample**: the fields follow the sample type (product/material: item, batch, mfg/exp MM/yyyy, production stage; water: system, volume, sampling method; EM: department; after cleaning: machine, previous product and batch, cleaning techniques). Cards can be duplicated, collapsed and checked field by field, and **Paste rows from Excel** turns a block of rows into cards after you map the columns once. Water / EM / After Cleaning: one sample per water system, department or machine; **Choose points / rooms / parts** on the card prepares it now, or leave it and the sample waits as *Needs preparation*. Status tiles filter the **sample register**. **Enter results** shows the open runs on the left and a **matrix** on the right: locations down, tests across, one box per plate or sampling location; keyboard shortcuts (`A` absent, `D` detected, `<` below 1, `Ctrl+D` fill down), bulk fill, and **Add a location that was also sampled in this run**. Products and materials list every waiting test, sorted by test, so a column can be typed straight down. |
| **Search** | Free text (sample ID, batch, room, organism…) plus filters. Click a row for the full sample, its change history, editing and review. Supervisors can tick rows and mark them reviewed. Export to Excel, CSV or PDF. |
| **Trends** | Results over time for one test, with alert / action / spec lines. Pick several locations to overlay them. Summary statistics under the chart. Export PNG, Excel or PDF. |
| **Reports & Export** | Ready-made reports (monthly EM by room, EM by grade, water per point, after-cleaning by machine, excursion list, product batches, raw materials by supplier, pending review) or build your own: filters, grouping, columns, chart. Save reports for reuse. Export Excel, CSV, PDF, or **all data** as one workbook. |
| **Setup** *(supervisors)* | Tests; **Items** (products, raw and packaging materials) with a workspace per item: Overview and Tests & specifications; locations (water points, EM rooms with sampling positions, machine parts); all limits; organisms; users; **Dropdown lists** (cause of testing, samplers, production stages, cleaning techniques, sampling methods, units); backup. |

### Sample status

**Received** (no results yet) → **In testing** (some results) → **Results complete** (all entered) → **Reviewed** (all reviewed by a supervisor). A supervisor can **void** a sample with a reason: it stays in the register, but its results leave search, trends and reports. Details can be corrected by the receiver while the sample is still *Received*, and by a supervisor afterwards (with a reason). Every change is in the sample's history.

### Water, EM and After Cleaning (as in the full MicroLIMS)

- **Setup → After Cleaning machines:** a list of machines (code, name, department) with a page per machine for its parts (code, method Swab / Rinse / Swab+Rinse, tests and limits). **Import parts from Excel** uploads a workbook, maps its columns, shows what will be added or changed, then commits it.
- **Setup → Locations:** water systems → sampling points (code, where it is) → tests and limits; departments (class) → rooms or LAF units (grade, parent room) → sample type, test and limits; machines → parts → swab / rinse count tests and pathogen tests.
- **Receive** one sample per water system / department / machine (cause, sampled by, control no., sampled at; water: volume and sampling method; after cleaning: previous product and batch, required).
- **Prepare**: tick the locations; each brings its configured tests. Water also records storage (room temperature, or refrigerator with hours).
- **EM sampling locations:** each room test can have a **number of sampling locations** (Setup → Locations → room → test, e.g. 5 settle plates). At entry the analyst gets one box per location, all are required, and the room result is their average.
- **Results per location:** type the plate readings separated by commas ("12, 15"); the average is the result, rounded — EM and After Cleaning show **"<1"** below 1. Pathogens are **Absent / Detected**. Without a configured unit: passive air CFU/plate/4 hours, surface and swab CFU/25 cm2, rinse and water CFU/mL.

### Entering values

- Counts: a number (`12`, `1,500`), a less-than (`<1`, `<10` — trended as 0), or `TNTC` (always flagged **Action**, drawn as a red triangle at the top of trend charts).
- Presence / absence tests: `Absent` or `Present`.

### Flags

| Flag | Rule |
|---|---|
| **Within limits** | Inside every configured limit |
| **Alert** | Above the alert limit |
| **Action** | Above the action limit (or TNTC) |
| **Out of spec** | Above the spec limit, or *Present* when the spec is *Absent* |
| **No limits** | No limits configured for this test on this item / location — set them in *Setup → Limits* |

Limits accept the same text as the full MicroLIMS: `50`, `NMT 50`, `NLT 10`, `10-50`, `6.0 ± 0.5`. Thousands separators work (`NMT 1,000`) — this fixes a bug in the MicroLIMS original, where `NMT 1,000` was read as NMT 1. A value equal to a limit is within it. The limits in force when a result is entered are stored with the result, so changing a limit later does not rewrite history.

### Who can change what

- Analysts can change their **own** results until a supervisor reviews them.
- Supervisors can change any result, but must give a **reason** when it is reviewed or belongs to someone else.
- Every entry, change and review is recorded in the result's change history.

---

## Reused from MicroLIMS

| From `Toshy2020/MicroLIMS` | In MicroLIMS Lite |
|---|---|
| `docs/migrations/2026-08-14-*source-data-export.json` (rooms, departments, water points, items, specs, tests, organisms, machines, parts, swab/rinse limits) | `backend/MicroLimsLite.Core/Seed/lab-seed.json`, loaded on first start |
| `Application/Services/SpecLimitParser.cs` | `MicroLimsLite.Core/SpecLimitParser.cs` (verbatim) |
| `Tests/UnitTests/SpecLimitParserTests.cs` | `MicroLimsLite.Tests/SpecLimitParserTests.cs` |
| `ResultStatus` values, `RoomTestTypes` | `MicroLimsLite.Core/Enums.cs` |
| `frontend/.../exportCsv.ts`, `chartExport.ts` | `frontend/src/lib/` (verbatim) |
| `frontend/.../reports/utils/exportPdf.ts` | `frontend/src/lib/exportPdf.ts` (generalised) |
| Theme typography and chart palette | `frontend/src/theme.ts`, `format.ts` |
| Receiving configuration lists and their seed (`DbSeeder`: causes of testing; `ProductionStageRole`; cleaning techniques) | Dropdown lists, `SeedImporter.DefaultLookups` |
| Receiving & testing workspace, multi-row receiving grid with paste, sample statuses | Workspace and Receive samples pages, `SampleStatus` (without testing workflows) |
| Items page + item workspace (Overview, Tests, Specifications) | Setup → Items |

---

## Development

Requirements: .NET 10 SDK, Node 22.

```bash
# backend tests (unit + API)
dotnet test backend/MicroLimsLite.Tests

# frontend tests and build (outputs into backend/MicroLimsLite.Api/wwwroot)
cd frontend && npm ci && npm test && npm run build

# run the API (http://localhost:8000) and, in another terminal, the dev UI with hot reload
dotnet run --project backend/MicroLimsLite.Api
cd frontend && npm run dev
```

Database changes: edit `MicroLimsLite.Core/Entities.cs`, then
`dotnet ef migrations add <Name> --project backend/MicroLimsLite.Api --output-dir Migrations`.

### Building the package

```bash
scripts/publish.sh            # → publish/MicroLIMS-Lite-win-x64.zip
scripts/publish.sh linux-x64  # Linux build, for testing
```

The GitHub Actions workflow builds and tests on every push and attaches the Windows zip as a build artifact.

### Layout

```
backend/
  MicroLimsLite.Core/   entities, limit evaluation, result entry rules, queries, seed import
  MicroLimsLite.Api/    web server: auth, endpoints, Excel export, backup, migrations
  MicroLimsLite.Tests/  xUnit tests (copied parser tests, services, API)
frontend/               React + TypeScript + MUI + Recharts
packaging/              Windows start / service scripts
scripts/publish.sh      builds the self-contained package
docs/                   design and implementation plan
```
