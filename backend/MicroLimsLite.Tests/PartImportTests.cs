using ClosedXML.Excel;
using MicroLimsLite.Api;
using MicroLimsLite.Core;
using Microsoft.EntityFrameworkCore;

namespace MicroLimsLite.Tests;

public class PartImportTests
{
    // columns: 0 Machine, 1 Machine code, 2 Department, 3 Part, 4 Part code, 5 Method
    private static readonly ImportMapping Map = new(0, 1, 2, 3, 4, 5);

    private static (LabDbContext db, int testId) Setup()
    {
        var db = TestDb.Create();
        SeedImporter.ImportIfEmpty(db);
        var osd = db.Groups.Add(new LocationGroup { Category = SampleCategory.EnvironmentalMonitoring, Name = "OSD I (A)X", Grade = "D" }).Entity;
        db.Groups.Add(new LocationGroup { Category = SampleCategory.AfterCleaning, Name = "Fettex", Code = "COM-1", IsActive = true });
        db.Groups.Add(new LocationGroup { Category = SampleCategory.AfterCleaning, Name = "CAMX", Code = "", IsActive = true });
        db.Groups.Add(new LocationGroup { Category = SampleCategory.AfterCleaning, Name = "OSDX", Code = "", IsActive = false });
        db.SaveChanges();
        var t = db.Tests.Single(x => x.Code == "After cleaning TAMC").Id;
        void Part(string machine, string name, string code, string method) =>
            PartConfigService.SavePart(db, db.Groups.Single(g => g.Category == SampleCategory.AfterCleaning && g.Name == machine), null, new PartInput(name, code, method, t, "", "", true));
        Part("Fettex", "Punch", "01", "Swab");
        Part("Fettex", "Die", "02", "Swab");
        Part("CAMX", "Bowl", "01", "Rinse");
        return (db, t);
    }

    private static ImportOptions Opt(int t, bool create = true, bool skip = true, bool update = false, int? scope = null) => new(create, skip, update, t, scope);

    private static (List<string[]>, List<int>) Rows(params string[][] rows) => (rows.ToList(), Enumerable.Range(2, rows.Length).ToList());

    private static ImportPlan Plan(LabDbContext db, (List<string[]>, List<int>) r, ImportOptions o, ImportDecisions? d = null, ImportMapping? map = null) =>
        PartImportService.BuildPlan(db, r.Item1, r.Item2, map ?? Map, o, d ?? new ImportDecisions());

    private static void AssertAddsUp(ImportPlan p)
    {
        var s = p.Summary;
        Assert.Equal(s.TotalRows, s.NewParts + s.UpdatedParts + s.DuplicatesSkipped + s.SkippedByDecision + s.Errors + s.NeedsDecision);
        Assert.Equal(p.Rows.Count, s.TotalRows);
    }

    [Fact]
    public void Classifies_ExistingAndNewMachines_ByCodeAndName_Duplicates_AndTwoRowParts()
    {
        var (db, t) = Setup();
        var plan = Plan(db, Rows(
            ["Fettex Compression", "COM-1", "", "Hopper", "03", "Swab"],   // existing by code (name differs)
            ["CAMX", "BLM-9", "", "Feeder", "04", "Swab & Rinse"],        // existing by name; machine has no code -> code adopted
            ["New machine", "NEW-1", "", "Bowl", "01", "rinse"],         // new by code
            ["New machine", "NEW-1", "", "Bowl", "09", "Rinse"],         // duplicate (same name) inside the sheet
            ["Fettex", "", "", "PUNCH ", "99", "Swab"],                   // duplicate of existing, by name, no code in the sheet
            ["Fettex", "COM-1", "", "Other name", "02", "Swab"]),         // duplicate by code
            Opt(t));
        Assert.Equal([RowOutcome.NewPart, RowOutcome.NewPart, RowOutcome.NewPart, RowOutcome.DuplicateSkip, RowOutcome.DuplicateSkip, RowOutcome.DuplicateSkip],
            plan.Rows.Select(r => r.Outcome));
        Assert.Equal(["Existing", "Existing", "New", "New", "Existing", "Existing"], plan.Rows.Select(r => r.MachineState));
        Assert.Equal([false, true, false], plan.Rows.Take(3).Select(r => r.TwoTestRows));
        var s = plan.Summary;
        Assert.Equal((6, 3, 3, 1, 1, 2), (s.TotalRows, s.NewParts, s.DuplicatesSkipped, s.NewMachines, s.TwoTestRows, s.RowsAddedToExisting));
        Assert.Equal("BLM-9", plan.MachineUpdates.Single(u => u.Code != null).Code);
        AssertAddsUp(plan);
    }

    [Fact]
    public void SkipOption_UpdateMethodOption_AndErrors()
    {
        var (db, t) = Setup();
        var rows = Rows(["Fettex", "", "", "Punch", "01", "Rinse"]);
        Assert.Equal(RowOutcome.DuplicateSkip, Plan(db, rows, Opt(t)).Rows[0].Outcome);
        var upd = Plan(db, rows, Opt(t, update: true));
        Assert.Equal(RowOutcome.UpdatesMethod, upd.Rows[0].Outcome);
        Assert.Equal(1, upd.Summary.UpdatedParts);
        Assert.Equal(1, upd.Summary.ImportCount);
        // same method: nothing to update
        Assert.Equal(RowOutcome.DuplicateSkip, Plan(db, Rows(["Fettex", "", "", "Punch", "01", "Swab"]), Opt(t, update: true)).Rows[0].Outcome);
        // skip off and no update: a duplicate is an error
        Assert.Equal(RowOutcome.Error, Plan(db, rows, Opt(t, skip: false)).Rows[0].Outcome);

        var errs = Plan(db, Rows(
            ["", "", "", "Part", "", "Swab"], ["Fettex", "", "", "", "", "Swab"], ["Fettex", "", "", "Part", "", ""], ["Fettex", "", "", "Part", "", "Wipe"],
            ["Brand new", "", "", "Part", "", "Swab"]), Opt(t, create: false));
        Assert.All(errs.Rows, r => Assert.Equal(RowOutcome.Error, r.Outcome));
        Assert.Equal(["Missing machine", "Missing part", "Missing method", "Unknown method 'Wipe'"], errs.Rows.Take(4).Select(r => r.Message));
        Assert.Contains("does not exist", errs.Rows[4].Message);
        Assert.Equal(5, errs.Summary.Errors);
        Assert.False(errs.Summary.CanImport);
        AssertAddsUp(errs);
    }

    [Fact]
    public void InactiveMachine_NeedsDecision_ThenActivateOrSkip()
    {
        var (db, t) = Setup();
        var rows = Rows(["OSDX", "", "", "Zork", "04", "Swab"], ["Fettex", "", "", "Hopper", "03", "Swab"]);
        var pending = Plan(db, rows, Opt(t));
        Assert.Equal(RowOutcome.NeedsDecision, pending.Rows[0].Outcome);
        Assert.False(pending.Summary.CanImport);
        Assert.Equal(1, pending.Summary.NeedsDecision);
        Assert.True(pending.SheetMachines.Single(m => m.MatchedInactive).MatchedInactive);
        AssertAddsUp(pending);
        var osd = db.Groups.Single(g => g.Name == "OSDX").Id;

        var activate = Plan(db, rows, Opt(t), new ImportDecisions(null, new() { [osd] = "activate" }));
        Assert.Equal(RowOutcome.NewPart, activate.Rows[0].Outcome);
        Assert.True(activate.MachineUpdates.Single(u => u.Id == osd).Activate);
        Assert.True(activate.Summary.CanImport);

        var skip = Plan(db, rows, Opt(t), new ImportDecisions(null, new() { [osd] = "skip" }));
        Assert.Equal(RowOutcome.SkippedInactive, skip.Rows[0].Outcome);
        Assert.Equal(1, skip.Summary.SkippedByDecision);
        Assert.Empty(skip.MachineUpdates);
        Assert.True(skip.Summary.CanImport);
        AssertAddsUp(skip);
    }

    [Fact]
    public void SheetMachine_CanBeMappedToExisting_AndNameConflictCanBeResolved()
    {
        var (db, t) = Setup();
        var rows = Rows(["Fettex Compression Machine", "COM-F-20", "", "Hopper", "03", "Swab"], ["Cammy", "OTHER-CODE", "", "Hopper", "03", "Swab"]);
        var plain = Plan(db, rows, Opt(t));
        Assert.Equal(2, plain.Summary.NewMachines);
        var key = plain.SheetMachines[0].Key;
        Assert.Equal("New", plain.SheetMachines[0].State);

        var fette = db.Groups.Single(g => g.Name == "Fettex").Id;
        var mapped = Plan(db, rows, Opt(t), new ImportDecisions(new() { [key] = fette }));
        Assert.Equal("Mapped", mapped.Rows[0].MachineState);
        Assert.Equal(fette, mapped.Rows[0].MachineId);
        Assert.Equal(1, mapped.Summary.NewMachines);
        AssertAddsUp(mapped);

        // sheet "CAMX" with a code that differs from the existing CAM's... CAM has no code so it is adopted; use Fette (code COM-1) for the conflict
        var conflict = Plan(db, Rows(["fettex", "NOT-COM-1", "", "Hopper", "", "Swab"]), Opt(t));
        Assert.Equal(RowOutcome.Error, conflict.Rows[0].Outcome);
        Assert.Equal("NameConflict", conflict.SheetMachines[0].State);
        var fixedPlan = Plan(db, Rows(["fettex", "NOT-COM-1", "", "Hopper", "", "Swab"]), Opt(t), new ImportDecisions(new() { [conflict.SheetMachines[0].Key] = fette }));
        Assert.Equal(RowOutcome.NewPart, fixedPlan.Rows[0].Outcome);
    }

    [Fact]
    public void Department_MatchedByName_UnknownGivesWarningAndStaysEmpty()
    {
        var (db, t) = Setup();
        var plan = Plan(db, Rows(["M1", "", "osd i (a)x", "A", "", "Swab"], ["M2", "", "Nowhere", "A", "", "Swab"]), Opt(t));
        var osd = db.Groups.Single(g => g.Name == "OSD I (A)X").Id;
        Assert.Equal(osd, plan.NewMachines.Single(m => m.Name == "M1").DepartmentId);
        Assert.Null(plan.NewMachines.Single(m => m.Name == "M2").DepartmentId);
        Assert.Equal("", plan.Rows[0].Warning);
        Assert.Contains("Nowhere", plan.Rows[1].Warning);
        Assert.Equal(1, plan.Summary.Warnings);
    }

    [Fact]
    public void ScopedToMachine_IgnoresMachineColumn()
    {
        var (db, t) = Setup();
        var fette = db.Groups.Single(g => g.Name == "Fettex").Id;
        var plan = Plan(db, Rows(["", "", "", "Hopper", "03", "Both"], ["", "", "", "Punch", "", "Swab"]), Opt(t, scope: fette), map: new ImportMapping(null, null, null, 3, 4, 5));
        Assert.Equal([RowOutcome.NewPart, RowOutcome.DuplicateSkip], plan.Rows.Select(r => r.Outcome));
        Assert.All(plan.Rows, r => Assert.Equal(fette, r.MachineId));
        Assert.Equal(0, plan.Summary.NewMachines);
    }

    [Fact]
    public void Commit_WritesMachinesPartsAndTestRows()
    {
        var (db, t) = Setup();
        var r = Rows(
            ["Brand new", "BN-1", "OSD I (A)X", "Hopper", "01", "Swab + Rinse"],
            ["Brand new", "BN-1", "", "Die", "02", "Swab"],
            ["CAMX", "CAM-77", "", "Bowl", "", "Swab"],           // update method of an existing part
            ["Fettex", "COM-1", "", "Punch", "01", "Swab"]);      // duplicate
        var res = PartImportService.Commit(db, r.Item1, r.Item2, Map, Opt(t, update: true), new ImportDecisions());
        Assert.Equal((2, 1, 1, 3), (res.PartsCreated, res.PartsUpdated, res.MachinesCreated, res.TestRowsCreated));
        var bn = db.Groups.Single(g => g.Name == "Brand new");
        Assert.Equal("BN-1", bn.Code);
        Assert.NotNull(bn.DepartmentId);
        var hopper = db.Locations.Single(l => l.GroupId == bn.Id && l.Name == "Hopper");
        Assert.Equal(2, db.Limits.Count(l => l.LocationId == hopper.Id));
        var bowl = db.Locations.Single(l => l.Name == "Bowl");
        Assert.Equal("Swab", bowl.SubType);
        Assert.Equal(["Swab"], db.Limits.Where(l => l.LocationId == bowl.Id).Select(l => l.SampleType));
        Assert.Equal("CAM-77", db.Groups.Single(g => g.Name == "CAMX").Code);
        Assert.Equal(1, db.Locations.Count(l => l.Name == "Punch"));
    }

    [Fact]
    public void Commit_IsAllOrNothing()
    {
        var (db, t) = Setup();
        db.Database.ExecuteSqlRaw("CREATE TRIGGER boom BEFORE INSERT ON Locations WHEN NEW.Name = 'Explode' BEGIN SELECT RAISE(ABORT, 'boom'); END;");
        var groups = db.Groups.Count();
        var parts = db.Locations.Count();
        var limits = db.Limits.Count();
        var r = Rows(["Fresh", "F-1", "", "Fine", "01", "Swab"], ["Fettex", "", "", "Hopper", "", "Swab & Rinse"], ["Fresh", "F-1", "", "Explode", "02", "Rinse"]);
        Assert.ThrowsAny<Exception>(() => PartImportService.Commit(db, r.Item1, r.Item2, Map, Opt(t), new ImportDecisions()));
        Assert.Equal((groups, parts, limits), (db.Groups.Count(), db.Locations.Count(), db.Limits.Count()));
        Assert.False(db.Groups.Any(g => g.Name == "Fresh"));
    }

    [Fact]
    public void Commit_RefusesUndecidedMachinesAndEmptyImports()
    {
        var (db, t) = Setup();
        var r = Rows(["OSDX", "", "", "Zork", "04", "Swab"]);
        Assert.Contains("inactive", Assert.Throws<ValidationException>(() => PartImportService.Commit(db, r.Item1, r.Item2, Map, Opt(t), new ImportDecisions())).Message);
        var dup = Rows(["Fettex", "", "", "Punch", "", "Swab"]);
        Assert.Throws<ValidationException>(() => PartImportService.Commit(db, dup.Item1, dup.Item2, Map, Opt(t), new ImportDecisions()));
        Assert.False(db.Locations.Any(l => l.Name == "Zork"));
    }

    [Fact]
    public void ExcelParser_ReadsFirstSheet_HeaderIsFirstNonEmptyRow_SkipsEmptyRows()
    {
        using var ms = new MemoryStream();
        using (var wb = new XLWorkbook())
        {
            var ws = wb.AddWorksheet("Data");
            ws.Cell(3, 1).Value = "Equipment name"; ws.Cell(3, 2).Value = "Part code"; ws.Cell(3, 3).Value = "Method";
            ws.Cell(4, 1).Value = "CTX"; ws.Cell(4, 2).Value = "01"; ws.Cell(4, 3).Value = "Swab";
            ws.Cell(6, 1).Value = "CTX"; ws.Cell(6, 2).Value = 2; ws.Cell(6, 3).Value = "Rinse";
            wb.AddWorksheet("Other").Cell(1, 1).Value = "ignored";
            wb.SaveAs(ms);
        }
        ms.Position = 0;
        var sheet = ExcelParser.Parse(ms, "x.xlsx");
        Assert.Equal(["Equipment name", "Part code", "Method"], sheet.Headers);
        Assert.Equal(2, sheet.Rows.Count);
        Assert.Equal([4, 6], sheet.RowNumbers);
        Assert.Equal(["CTX", "2", "Rinse"], sheet.Rows[1]);
        Assert.Throws<ValidationException>(() => ExcelParser.Parse(new MemoryStream([1, 2, 3]), "bad.xlsx"));
    }
}
