using MicroLimsLite.Core;
using Microsoft.EntityFrameworkCore;

namespace MicroLimsLite.Tests;

public class ResultServiceTests
{
    private static readonly CurrentUser Ana = new("ana", UserRole.Analyst);
    private static readonly CurrentUser Bob = new("bob", UserRole.Analyst);
    private static readonly CurrentUser Sue = new("sue", UserRole.Supervisor);

    private static (LabDbContext db, ResultService svc) Setup()
    {
        var db = TestDb.Create();
        SeedImporter.ImportIfEmpty(db);
        return (db, new ResultService(db));
    }

    private static int WaterSp301(LabDbContext db) => db.Locations.Single(l => l.Name == "SP301").Id;
    private static int Test(LabDbContext db, string code) => db.Tests.Single(t => t.Code == code).Id;

    private static TestResult EnterWater(LabDbContext db, ResultService svc, string value, CurrentUser user, DateTime? at = null)
    {
        var s = svc.CreateSample(new SampleInput(SampleCategory.Water, null, WaterSp301(db), at ?? new DateTime(2026, 11, 3),
            [new ResultInput(Test(db, "TAMC-Water"), value)]), user);
        return s.Results[0];
    }

    [Fact]
    public void CreateSample_EvaluatesAgainstConfiguredLimitsAndSnapshotsThem()
    {
        var (db, svc) = Setup();
        var r = EnterWater(db, svc, "60", Ana);
        Assert.Equal(ResultStatus.AlertLimitExceeded, r.Status);
        Assert.Equal(("50", "70", "100"), (r.AlertLimit, r.ActionLimit, r.SpecLimit));
        Assert.Equal("W-2026-00001", r.Sample!.SampleNo);
        Assert.Equal("W-2026-00002", EnterWater(db, svc, "1", Ana).Sample!.SampleNo);
    }

    [Fact]
    public void CreateSample_InvalidValue_IsValidationError()
    {
        var (db, svc) = Setup();
        var ex = Assert.Throws<ValidationException>(() => EnterWater(db, svc, "abc", Ana));
        Assert.Contains("TAMC-Water", ex.Message);
    }

    [Fact]
    public void CreateSample_ProductRequiresBatch()
    {
        var (db, svc) = Setup();
        var item = db.Items.Single(i => i.Name == "Osteocare Tablet");
        Assert.Throws<ValidationException>(() => svc.CreateSample(new SampleInput(SampleCategory.FinishedProduct, item.Id, null,
            new DateTime(2026, 11, 3), [new ResultInput(Test(db, "TAMC"), "10")]), Ana));
        var s = svc.CreateSample(new SampleInput(SampleCategory.FinishedProduct, item.Id, null,
            new DateTime(2026, 11, 3), [new ResultInput(Test(db, "TAMC"), "1,500"), new ResultInput(Test(db, "E.coli"), "Absent")], BatchLot: "B123"), Ana);
        Assert.Equal(ResultStatus.OutOfSpecification, s.Results[0].Status); // spec 1000
        Assert.Equal(ResultStatus.LimitsNotConfigured, s.Results[1].Status);
    }

    [Fact]
    public void Grid_CreatesOneSamplePerLocation_SkippingBlanks()
    {
        var (db, svc) = Setup();
        var parts = db.Locations.Where(l => l.Group == "CTX").Take(3).ToList();
        var test = Test(db, "After cleaning TAMC");
        var samples = svc.CreateGrid(new GridInput(SampleCategory.AfterCleaning, new DateTime(2026, 11, 3),
            [new GridEntry(parts[0].Id, test, "10"), new GridEntry(parts[1].Id, test, "60"), new GridEntry(parts[2].Id, test, " ")]), Ana);
        Assert.Equal(2, samples.Count);
        Assert.Equal(new[] { "AC-2026-00001", "AC-2026-00002" }, samples.Select(s => s.SampleNo));
        Assert.Equal(ResultStatus.OutOfSpecification, samples[1].Results[0].Status);
    }

    [Fact]
    public void Edit_ReviewedResult_AnalystForbidden_SupervisorNeedsReason()
    {
        var (db, svc) = Setup();
        var r = EnterWater(db, svc, "10", Ana);
        svc.Review([r.Id], Sue);

        Assert.Throws<ForbiddenException>(() => svc.UpdateResult(r.Id, new ResultUpdate("20", null, "typo"), Ana));
        Assert.Throws<ValidationException>(() => svc.UpdateResult(r.Id, new ResultUpdate("20", null, " "), Sue));

        var updated = svc.UpdateResult(r.Id, new ResultUpdate("80", null, "transcription error"), Sue);
        Assert.Equal(ResultStatus.ActionLimitExceeded, updated.Status);
        var hist = db.History.Where(h => h.TestResultId == r.Id && h.Action == "Edited").ToList();
        Assert.Contains(hist, h => h.Field == "Result" && h.OldValue == "10" && h.NewValue == "80" && h.Reason == "transcription error" && h.By == "sue");
        Assert.Contains(hist, h => h.Field == "Status" && h.NewValue == "ActionLimitExceeded");
    }

    [Fact]
    public void Edit_OtherAnalystsResult_Forbidden_OwnAllowedWithoutReason()
    {
        var (db, svc) = Setup();
        var r = EnterWater(db, svc, "10", Ana);
        Assert.Throws<ForbiddenException>(() => svc.UpdateResult(r.Id, new ResultUpdate("20", null, "x"), Bob));
        Assert.Equal("20", svc.UpdateResult(r.Id, new ResultUpdate("20", null, null), Ana).RawValue);
    }

    [Fact]
    public void Review_RequiresSupervisor()
    {
        var (db, svc) = Setup();
        var r = EnterWater(db, svc, "10", Ana);
        Assert.Throws<ForbiddenException>(() => svc.Review([r.Id], Ana));
        Assert.Equal(1, svc.Review([r.Id], Sue));
        Assert.Equal(ReviewState.Reviewed, db.Results.Single(x => x.Id == r.Id).ReviewState);
    }

    [Fact]
    public void Filter_ToDate_IsInclusiveOfWholeDay()
    {
        var (db, svc) = Setup();
        EnterWater(db, svc, "10", Ana, new DateTime(2026, 11, 30, 16, 45, 0));
        EnterWater(db, svc, "10", Ana, new DateTime(2026, 12, 1, 0, 0, 0));
        var rows = QueryService.Rows(db, new ResultFilter(From: new DateTime(2026, 11, 1), To: new DateTime(2026, 11, 30)));
        Assert.Single(rows);
    }

    [Fact]
    public void Search_TextMatchesLocationAndIsCaseInsensitive()
    {
        var (db, svc) = Setup();
        EnterWater(db, svc, "10", Ana);
        Assert.Equal(1, QueryService.Search(db, new ResultFilter(Q: "sp30"), 1, 50, null, true).Total);
        Assert.Equal(0, QueryService.Search(db, new ResultFilter(Q: "osteo"), 1, 50, null, true).Total);
    }

    [Fact]
    public void Trends_StatsAndGrouping()
    {
        var (db, svc) = Setup();
        EnterWater(db, svc, "10", Ana, new DateTime(2026, 10, 5));
        EnterWater(db, svc, "60", Ana, new DateTime(2026, 10, 20));
        EnterWater(db, svc, "TNTC", Ana, new DateTime(2026, 11, 2));
        EnterWater(db, svc, "<1", Ana, new DateTime(2026, 11, 9));

        var series = Assert.Single(QueryService.Trends(db, new ResultFilter(TestDefId: Test(db, "TAMC-Water"))));
        Assert.Equal(4, series.Stats.N);
        Assert.Equal(2, series.Stats.Excursions);
        Assert.Equal(60m, series.Stats.Max);
        Assert.Equal(50m, series.AlertValue);
        Assert.Null(series.Points[2].Value); // TNTC not plotted as a number
        Assert.Equal(0m, series.Points[3].Value);

        var groups = QueryService.Group(QueryService.Rows(db, new ResultFilter()), "month");
        Assert.Equal(new[] { "2026-10", "2026-11" }, groups.Select(g => g.Key));
        Assert.Equal(50.0, groups[0].PctCompliant);
        Assert.Equal(1, groups[1].Action);
    }
}
