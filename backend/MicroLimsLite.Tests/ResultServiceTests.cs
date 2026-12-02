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

    private static Sample ReceiveWater(LabDbContext db, ResultService svc, CurrentUser user, DateTime? at = null) =>
        svc.Receive(new ReceiveInput(SampleCategory.Water,
            [new ReceiveRow(null, WaterSp301(db), at ?? new DateTime(2026, 11, 3), CauseOfTesting: "Routine", StorageCondition: StorageConditions.RoomTemperature)]), user)[0];

    /// <summary>Receive SP301 (TAMC-Water only configured) and enter the TAMC value.</summary>
    private static TestResult EnterWater(LabDbContext db, ResultService svc, string value, CurrentUser user, DateTime? at = null)
    {
        var s = ReceiveWater(db, svc, user, at);
        var tamc = s.Results.Single(r => r.TestDef!.Code == "TAMC-Water");
        return svc.EnterResults([new ResultEntry(tamc.Id, value)], user)[0];
    }

    [Fact]
    public void Receive_CreatesPendingTestsFromConfiguration()
    {
        var (db, svc) = Setup();
        var s = ReceiveWater(db, svc, Ana);
        Assert.Equal(SampleStatus.Received, s.Status);
        Assert.Equal("W-" + DateTime.Now.Year + "-00001", s.SampleNo);
        Assert.Equal(["TAMC-Water"], s.Results.Select(r => r.TestDef!.Code));
        Assert.All(s.Results, r => Assert.Equal(ReviewState.Pending, r.ReviewState));
        Assert.Contains(db.SampleEvents, e => e.SampleId == s.Id && e.Action == "Received");

        // Pending tests are not results: invisible to search / trends / reports.
        Assert.Empty(QueryService.Rows(db, new ResultFilter()));
    }

    [Fact]
    public void Receive_SeveralRows_ProductRequiresBatchAndCause_ErrorsNameTheRow()
    {
        var (db, svc) = Setup();
        var item = db.Items.Single(i => i.Name == "Osteocare Tablet").Id;
        var ex = Assert.Throws<ValidationException>(() => svc.Receive(new ReceiveInput(SampleCategory.FinishedProduct,
        [
            new ReceiveRow(item, null, new DateTime(2026, 11, 3), BatchLot: "B1", CauseOfTesting: "Routine"),
            new ReceiveRow(item, null, new DateTime(2026, 11, 3), CauseOfTesting: "Routine"),
        ]), Ana));
        Assert.StartsWith("Row 2: Batch", ex.Message);
        Assert.Empty(db.Samples); // all or nothing

        var noCause = Assert.Throws<ValidationException>(() => svc.Receive(new ReceiveInput(SampleCategory.FinishedProduct,
            [new ReceiveRow(item, null, new DateTime(2026, 11, 3), BatchLot: "B1")]), Ana));
        Assert.Contains("Cause of testing", noCause.Message);

        var samples = svc.Receive(new ReceiveInput(SampleCategory.FinishedProduct,
        [
            new ReceiveRow(item, null, new DateTime(2026, 11, 3), BatchLot: "B1", CauseOfTesting: "Routine", ControlNumber: "C-1"),
            new ReceiveRow(item, null, new DateTime(2026, 11, 3), BatchLot: "B2", CauseOfTesting: "Retest"),
        ]), Ana);
        Assert.Equal(2, samples.Count);
        Assert.Equal(["TAMC", "TYMC"], samples[0].Results.Select(r => r.TestDef!.Code).Order());
    }

    [Fact]
    public void Receive_WithoutConfiguredTests_PointsToSetup_UnlessTestsChosen()
    {
        var (db, svc) = Setup();
        var room = db.Locations.First(l => l.Category == SampleCategory.EnvironmentalMonitoring).Id;
        var ex = Assert.Throws<ValidationException>(() => svc.Receive(new ReceiveInput(SampleCategory.EnvironmentalMonitoring,
            [new ReceiveRow(null, room, new DateTime(2026, 11, 3), CauseOfTesting: "Routine")]), Ana));
        Assert.Contains("No tests are set up", ex.Message);

        var s = svc.Receive(new ReceiveInput(SampleCategory.EnvironmentalMonitoring,
            [new ReceiveRow(null, room, new DateTime(2026, 11, 3), CauseOfTesting: "Routine", TestDefIds: [Test(db, "TAMC Passive air sample")])]), Ana)[0];
        Assert.Single(s.Results);
    }

    [Fact]
    public void Receive_EmFiltersConfiguredTestsBySampleType()
    {
        var (db, svc) = Setup();
        var room = db.Locations.First(l => l.Category == SampleCategory.EnvironmentalMonitoring);
        db.Limits.Add(new LimitConfig { LocationId = room.Id, TestDefId = Test(db, "TAMC Passive air sample"), SampleType = EmSampleTypes.PassiveAirSample, Alert = "25" });
        db.Limits.Add(new LimitConfig { LocationId = room.Id, TestDefId = Test(db, "TAMC Surface sample"), SampleType = EmSampleTypes.SurfaceAirSample, Alert = "10" });
        db.SaveChanges();
        var s = svc.Receive(new ReceiveInput(SampleCategory.EnvironmentalMonitoring,
            [new ReceiveRow(null, room.Id, new DateTime(2026, 11, 3), CauseOfTesting: "Routine", SampleType: EmSampleTypes.SurfaceAirSample)]), Ana)[0];
        Assert.Equal(["TAMC Surface sample"], s.Results.Select(r => r.TestDef!.Code));
    }

    [Fact]
    public void EnterResults_EvaluatesSnapshotsLimitsAndMovesStatus()
    {
        var (db, svc) = Setup();
        var item = db.Items.Single(i => i.Name == "Osteocare Tablet").Id;
        var s = svc.Receive(new ReceiveInput(SampleCategory.FinishedProduct,
            [new ReceiveRow(item, null, new DateTime(2026, 11, 3), BatchLot: "B1", CauseOfTesting: "Routine")]), Ana)[0];
        var tamc = s.Results.Single(r => r.TestDef!.Code == "TAMC");
        var tymc = s.Results.Single(r => r.TestDef!.Code == "TYMC");

        var r1 = svc.EnterResults([new ResultEntry(tamc.Id, "1,500"), new ResultEntry(tymc.Id, " ")], Bob).Single();
        Assert.Equal(ResultStatus.OutOfSpecification, r1.Status); // spec 1000
        Assert.Equal("1000", r1.SpecLimit);
        Assert.Equal("bob", r1.Analyst);
        Assert.Equal(SampleStatus.InTesting, db.Samples.Find(s.Id)!.Status);

        var again = Assert.Throws<ValidationException>(() => svc.EnterResults([new ResultEntry(tamc.Id, "5")], Bob));
        Assert.Contains("already entered", again.Message);
        var bad = Assert.Throws<ValidationException>(() => svc.EnterResults([new ResultEntry(tymc.Id, "lots")], Bob));
        Assert.Contains("TYMC", bad.Message);

        svc.EnterResults([new ResultEntry(tymc.Id, "<10")], Bob);
        Assert.Equal(SampleStatus.ResultsComplete, db.Samples.Find(s.Id)!.Status);
        svc.Review([tamc.Id, tymc.Id], Sue);
        Assert.Equal(SampleStatus.Reviewed, db.Samples.Find(s.Id)!.Status);
    }

    [Fact]
    public void EnterResults_GridAcrossSamples()
    {
        var (db, svc) = Setup();
        var parts = db.Locations.Where(l => l.Group == "CTX" && l.Name != "Turret die table").Take(3).ToList();
        var samples = svc.Receive(new ReceiveInput(SampleCategory.AfterCleaning,
            parts.Select(p => new ReceiveRow(null, p.Id, new DateTime(2026, 11, 3), CauseOfTesting: "Routine", PreviousProduct: "Osteocare", PreviousBatch: "OT-1")).ToList()), Ana);
        var pending = RegisterQueries.Pending(db, new SampleFilter(Categories: [SampleCategory.AfterCleaning], Group: "CTX"));
        Assert.Equal(3, pending.Count);
        Assert.All(pending, p => Assert.Equal("50", p.Spec));

        var entered = svc.EnterResults(pending.Select((p, i) => new ResultEntry(p.ResultId, new[] { "10", "60", "" }[i])), Ana);
        Assert.Equal(2, entered.Count);
        Assert.Contains(entered, r => r.Status == ResultStatus.OutOfSpecification);
        Assert.Single(RegisterQueries.Pending(db, new SampleFilter(Categories: [SampleCategory.AfterCleaning])));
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
    }

    [Fact]
    public void UpdateDetails_ReceiverWhileReceived_ThenSupervisorWithReason()
    {
        var (db, svc) = Setup();
        var s = ReceiveWater(db, svc, Ana);
        var u = new SampleDetailsUpdate(s.SampledAt, ControlNumber: "CTL-9", CauseOfTesting: "Retest");
        Assert.Throws<ForbiddenException>(() => svc.UpdateDetails(s.Id, u, Bob));
        svc.UpdateDetails(s.Id, u, Ana);
        Assert.Contains(db.SampleEvents, e => e.SampleId == s.Id && e.Details.Contains("Control no.: – → CTL-9"));

        svc.EnterResults([new ResultEntry(s.Results[0].Id, "5")], Ana);
        Assert.Throws<ForbiddenException>(() => svc.UpdateDetails(s.Id, u with { ControlNumber = "X" }, Ana));
        Assert.Throws<ValidationException>(() => svc.UpdateDetails(s.Id, u with { ControlNumber = "X" }, Sue));
        svc.UpdateDetails(s.Id, u with { ControlNumber = "X", Reason = "typo" }, Sue);
        Assert.Equal("X", db.Samples.Find(s.Id)!.ControlNumber);
    }

    [Fact]
    public void Void_SupervisorWithReason_HidesResultsEverywhere()
    {
        var (db, svc) = Setup();
        var r = EnterWater(db, svc, "60", Ana);
        Assert.Single(QueryService.Rows(db, new ResultFilter()));
        Assert.Throws<ForbiddenException>(() => svc.Void(r.SampleId, "wrong point", Ana));
        Assert.Throws<ValidationException>(() => svc.Void(r.SampleId, "", Sue));
        svc.Void(r.SampleId, "wrong point", Sue);
        Assert.Empty(QueryService.Rows(db, new ResultFilter()));
        Assert.Throws<ValidationException>(() => svc.UpdateResult(r.Id, new ResultUpdate("1", null, null), Ana));
        Assert.Equal(1, RegisterQueries.StatusCounts(db, new SampleFilter())[SampleStatus.Void]);
    }

    [Fact]
    public void ComputeStatus_Rules()
    {
        Assert.Equal(SampleStatus.Received, ResultService.ComputeStatus(SampleStatus.Received, [ReviewState.Pending, ReviewState.Pending]));
        Assert.Equal(SampleStatus.InTesting, ResultService.ComputeStatus(SampleStatus.Received, [ReviewState.Entered, ReviewState.Pending]));
        Assert.Equal(SampleStatus.ResultsComplete, ResultService.ComputeStatus(SampleStatus.InTesting, [ReviewState.Entered, ReviewState.Reviewed]));
        Assert.Equal(SampleStatus.Reviewed, ResultService.ComputeStatus(SampleStatus.ResultsComplete, [ReviewState.Reviewed]));
        Assert.Equal(SampleStatus.Void, ResultService.ComputeStatus(SampleStatus.Void, [ReviewState.Reviewed]));
    }

    [Fact]
    public void Register_SearchAndCounts()
    {
        var (db, svc) = Setup();
        ReceiveWater(db, svc, Ana);
        EnterWater(db, svc, "5", Ana);
        var page = RegisterQueries.Register(db, new SampleFilter(Categories: [SampleCategory.Water], Q: "sp30"), 1, 50);
        Assert.Equal(2, page.Total);
        Assert.Contains(page.Items, r => r.Status == SampleStatus.Received && r.Entered == 0 && r.Tests == 1);
        Assert.Single(RegisterQueries.Register(db, new SampleFilter(OpenOnly: true), 1, 50).Items);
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
        Assert.Null(series.Points[2].Value);

        var groups = QueryService.Group(QueryService.Rows(db, new ResultFilter()), "month");
        Assert.Equal(new[] { "2026-10", "2026-11" }, groups.Select(g => g.Key));
        Assert.Equal(1, QueryService.Group(QueryService.Rows(db, new ResultFilter()), "cause").Count);
    }
}
