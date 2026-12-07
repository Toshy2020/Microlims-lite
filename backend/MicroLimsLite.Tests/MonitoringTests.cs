using MicroLimsLite.Core;
using Microsoft.EntityFrameworkCore;

namespace MicroLimsLite.Tests;

/// <summary>Water / EM / After Cleaning receiving, preparation and per-location entry, as in the full MicroLIMS.</summary>
public class MonitoringTests
{
    private static readonly CurrentUser Ana = new("ana", UserRole.Analyst);

    private static (LabDbContext db, ResultService svc) Setup()
    {
        var db = TestDb.Create();
        SeedImporter.ImportIfEmpty(db);
        return (db, new ResultService(db));
    }

    private static LocationGroup Group(LabDbContext db, SampleCategory c, string name) => db.Groups.Single(g => g.Category == c && g.Name == name);
    private static int Test(LabDbContext db, string code) => db.Tests.Single(t => t.Code == code).Id;

    [Fact]
    public void Seed_GroupsLikeMicroLims()
    {
        using var db = TestDb.Create();
        SeedImporter.ImportIfEmpty(db);
        var water = Group(db, SampleCategory.Water, "Water system");
        Assert.Equal(7, db.Locations.Count(l => l.GroupId == water.Id));
        Assert.Equal("WTU", db.Locations.Single(l => l.Name == "SP105").Description);
        var osd = Group(db, SampleCategory.EnvironmentalMonitoring, "OSD II");
        Assert.Equal("D", osd.Grade);
        Assert.All(db.Locations.Where(l => l.GroupId == osd.Id), l => Assert.Equal("Room", l.Kind));
        Assert.Equal(7, db.Groups.Count(g => g.Category == SampleCategory.AfterCleaning));
    }

    [Fact]
    public void ReceiveWithoutLocations_NeedsPreparation_ThenPrepareCreatesOnePendingTestPerLocationAndTest()
    {
        var (db, svc) = Setup();
        var water = Group(db, SampleCategory.Water, "Water system");
        var s = svc.Receive(new ReceiveInput(SampleCategory.Water,
            [new ReceiveRow(null, null, new DateTime(2026, 11, 3), CauseOfTesting: "Routine", Quantity: "500 mL", GroupId: water.Id)]), Ana)[0];
        Assert.Equal(SampleStatus.NeedsPreparation, s.Status);
        Assert.False(s.Prepared);
        Assert.Empty(s.Results);

        var configs = db.Limits.Where(l => l.Location!.Name == "SP301" || l.Location!.Name == "SP 103").Select(l => l.Id).ToList();
        Assert.Equal(7, configs.Count); // SP301: TAMC-Water; SP 103: 6 assigned tests

        var noStorage = Assert.Throws<ValidationException>(() => svc.Prepare(s.Id, new PrepareInput(configs), Ana));
        Assert.Contains("Storage condition", noStorage.Message);
        var noHours = Assert.Throws<ValidationException>(() => svc.Prepare(s.Id, new PrepareInput(configs, StorageConditions.Refrigerator), Ana));
        Assert.Contains("Storage time", noHours.Message);

        var prepared = svc.Prepare(s.Id, new PrepareInput(configs, StorageConditions.Refrigerator, 6), Ana);
        Assert.Equal(SampleStatus.Received, prepared.Status);
        Assert.Equal(7, prepared.Results.Count);
        Assert.Equal(2, prepared.Results.Select(r => r.LocationId).Distinct().Count());
        Assert.Equal((StorageConditions.Refrigerator, (int?)6), (prepared.StorageCondition, prepared.StorageHours));
        Assert.Throws<ValidationException>(() => svc.Prepare(s.Id, new PrepareInput(configs, StorageConditions.RoomTemperature), Ana));
    }

    [Fact]
    public void ReceiveAndPrepareTogether_OptionB()
    {
        var (db, svc) = Setup();
        var ctx = Group(db, SampleCategory.AfterCleaning, "CTX");
        var configs = db.Limits.Where(l => l.Location!.GroupId == ctx.Id).Select(l => l.Id).ToList();
        var missingPrevious = Assert.Throws<ValidationException>(() => svc.Receive(new ReceiveInput(SampleCategory.AfterCleaning,
            [new ReceiveRow(null, null, new DateTime(2026, 11, 3), CauseOfTesting: "Routine", GroupId: ctx.Id, LimitConfigIds: configs)]), Ana));
        Assert.Contains("Previous product", missingPrevious.Message);

        var s = svc.Receive(new ReceiveInput(SampleCategory.AfterCleaning,
            [new ReceiveRow(null, null, new DateTime(2026, 11, 3), CauseOfTesting: "Routine", PreviousProduct: "Osteocare Tablet", PreviousBatch: "OT-1",
                GroupId: ctx.Id, LimitConfigIds: configs)]), Ana)[0];
        Assert.True(s.Prepared);
        Assert.Equal(configs.Count, s.Results.Count);
        Assert.Equal(SampleStatus.Received, s.Status);
    }

    [Fact]
    public void Prepare_RefusesLocationsOfAnotherGroup()
    {
        var (db, svc) = Setup();
        var ctx = Group(db, SampleCategory.AfterCleaning, "CTX");
        var other = db.Limits.First(l => l.Location!.Group == "OSD I").Id;
        var s = svc.Receive(new ReceiveInput(SampleCategory.AfterCleaning,
            [new ReceiveRow(null, null, new DateTime(2026, 11, 3), CauseOfTesting: "Routine", PreviousProduct: "P", PreviousBatch: "B", GroupId: ctx.Id)]), Ana)[0];
        var ex = Assert.Throws<ValidationException>(() => svc.Prepare(s.Id, new PrepareInput([other]), Ana));
        Assert.Contains("Not part of CTX", ex.Message);
    }

    private static Sample PreparedEm(LabDbContext db, ResultService svc)
    {
        var dept = Group(db, SampleCategory.EnvironmentalMonitoring, "OSD II");
        var rooms = db.Locations.Where(l => l.GroupId == dept.Id).OrderBy(l => l.Name).Take(2).ToList();
        foreach (var r in rooms)
        {
            db.Limits.Add(new LimitConfig { LocationId = r.Id, TestDefId = Test(db, "TAMC Passive air sample"), SampleType = EmSampleTypes.PassiveAirSample, Alert = "25", Action = "50", Spec = "100" });
            db.Limits.Add(new LimitConfig { LocationId = r.Id, TestDefId = Test(db, "S.aureus"), SampleType = EmSampleTypes.SurfaceAirSample, Spec = "Absent" });
        }
        db.SaveChanges();
        var configs = db.Limits.Where(l => rooms.Select(r => r.Id).Contains(l.LocationId!.Value)).Select(l => l.Id).ToList();
        return svc.Receive(new ReceiveInput(SampleCategory.EnvironmentalMonitoring,
            [new ReceiveRow(null, null, new DateTime(2026, 11, 3), CauseOfTesting: "Routine", GroupId: dept.Id, LimitConfigIds: configs)]), Ana)[0];
    }

    [Fact]
    public void PlateReadings_AverageWithLessThanOneRule_DefaultUnits_AndDetected()
    {
        var (db, svc) = Setup();
        var s = PreparedEm(db, svc);
        var counts = s.Results.Where(r => r.TestDef!.Kind == ResultKind.Count).OrderBy(r => r.Location!.Name).ToList();
        var pathogen = s.Results.First(r => r.TestDef!.Kind == ResultKind.PresenceAbsence);

        var entered = svc.EnterResults(
        [
            new ResultEntry(counts[0].Id, null, Readings: [20m, 31m]),   // average 25.5 → 26, alert (25)
            new ResultEntry(counts[1].Id, null, Readings: [0m, 1m]),     // average 0.5 → "<1"
            new ResultEntry(pathogen.Id, "Present"),
        ], Ana);

        Assert.Equal("26", entered[0].RawValue);
        Assert.Equal(25.5m, entered[0].NumericValue);
        Assert.Equal("20;31", entered[0].Readings);
        Assert.Equal(ResultStatus.AlertLimitExceeded, entered[0].Status);
        Assert.Equal("CFU/plate/4 hours", entered[0].Unit);
        Assert.Equal("<1", entered[1].RawValue);
        Assert.Equal(ResultStatus.WithinLimits, entered[1].Status);
        Assert.Equal("Detected", entered[2].RawValue);
        Assert.Equal(ResultStatus.OutOfSpecification, entered[2].Status);
        Assert.Equal(SampleStatus.InTesting, db.Samples.Find(s.Id)!.Status);

        // Results are per location everywhere.
        var rows = QueryService.Rows(db, new ResultFilter(Category: SampleCategory.EnvironmentalMonitoring));
        Assert.Equal(3, rows.Count);
        Assert.Equal(2, rows.Where(r => r.TestCode == "TAMC Passive air sample").Select(r => r.LocationId).Distinct().Count());
        var trend = QueryService.Trends(db, new ResultFilter(TestDefId: Test(db, "TAMC Passive air sample")));
        Assert.Equal(2, trend.Count);

        var reg = RegisterQueries.Register(db, new SampleFilter(Categories: [SampleCategory.EnvironmentalMonitoring]), 1, 50).Items.Single();
        Assert.Equal("OSD II", reg.Subject);
        Assert.Equal(2, reg.Locations);
        Assert.Equal(2, reg.Excursions);
    }

    [Fact]
    public void WaterReadings_RoundedWithoutLessThanOneRule()
    {
        var (db, svc) = Setup();
        var water = Group(db, SampleCategory.Water, "Water system");
        var config = db.Limits.Single(l => l.Location!.Name == "SP301").Id;
        var s = svc.Receive(new ReceiveInput(SampleCategory.Water,
            [new ReceiveRow(null, null, new DateTime(2026, 11, 3), CauseOfTesting: "Routine", GroupId: water.Id, LimitConfigIds: [config], StorageCondition: StorageConditions.RoomTemperature)]), Ana)[0];
        var r = svc.EnterResults([new ResultEntry(s.Results[0].Id, null, Readings: [0m, 0.4m])], Ana)[0];
        Assert.Equal("0", r.RawValue);
        Assert.Equal("CFU/mL", r.Unit);
        Assert.Throws<ValidationException>(() => svc.EnterResults([new ResultEntry(s.Results[0].Id, null, Readings: [-1m])], Ana));
    }

    [Fact]
    public void Pending_ListsEachLocation()
    {
        var (db, svc) = Setup();
        PreparedEm(db, svc);
        var pending = RegisterQueries.Pending(db, new SampleFilter(Categories: [SampleCategory.EnvironmentalMonitoring]));
        Assert.Equal(4, pending.Count);
        Assert.Equal(2, pending.Where(p => p.TestCode == "TAMC Passive air sample").Select(p => p.LocationId).Distinct().Count());
        Assert.Contains(pending, p => p.Spec == "Absent" && p.Unit == "");
    }

    [Fact]
    public void EmSamplingLocations_AllMustBeEntered_ThenAveraged()
    {
        var (db, svc) = Setup();
        var dept = Group(db, SampleCategory.EnvironmentalMonitoring, "OSD II");
        var room = db.Locations.First(l => l.GroupId == dept.Id);
        var cfg = new LimitConfig { LocationId = room.Id, TestDefId = Test(db, "TAMC Passive air sample"), SampleType = EmSampleTypes.PassiveAirSample, Alert = "25", Action = "50", SamplingPoints = 5 };
        db.Limits.Add(cfg);
        db.SaveChanges();
        var s = svc.Receive(new ReceiveInput(SampleCategory.EnvironmentalMonitoring,
            [new ReceiveRow(null, null, new DateTime(2026, 11, 3), CauseOfTesting: "Routine", GroupId: dept.Id, LimitConfigIds: [cfg.Id])]), Ana)[0];
        var id = s.Results[0].Id;
        Assert.Equal(5, RegisterQueries.Pending(db, new SampleFilter()).Single().SamplingPoints);

        var ex = Assert.Throws<ValidationException>(() => svc.EnterResults([new ResultEntry(id, null, Readings: [1m, 2m, 3m])], Ana));
        Assert.Contains("enter all 5 sampling locations (3 entered)", ex.Message);

        var r = svc.EnterResults([new ResultEntry(id, null, Readings: [10m, 20m, 30m, 40m, 50m])], Ana)[0];
        Assert.Equal("30", r.RawValue);
        Assert.Equal("10;20;30;40;50", r.Readings);
        Assert.Equal(ResultStatus.AlertLimitExceeded, r.Status);
    }

    [Fact]
    public void Receive_Water_StoresSamplingMethod_AndDetailsCanChangeIt()
    {
        var (db, svc) = Setup();
        var water = Group(db, SampleCategory.Water, "Water system");
        var s = svc.Receive(new ReceiveInput(SampleCategory.Water,
            [new ReceiveRow(null, null, new DateTime(2026, 11, 3), CauseOfTesting: "Routine", Quantity: "500 mL", GroupId: water.Id, SamplingMethod: " Direct tap ")]), Ana)[0];
        Assert.Equal("Direct tap", db.Samples.Find(s.Id)!.SamplingMethod);
        svc.UpdateDetails(s.Id, new SampleDetailsUpdate(s.SampledAt, CauseOfTesting: "Routine", Quantity: "500 mL", SamplingMethod: "Sampling valve", Reason: "typo"), new CurrentUser("sue", UserRole.Supervisor));
        Assert.Equal("Sampling valve", db.Samples.Find(s.Id)!.SamplingMethod);
        Assert.Contains(db.SampleEvents, e => e.SampleId == s.Id && e.Details.Contains("Sampling method: Direct tap → Sampling valve"));
    }

    [Fact]
    public void SamplingMethodLookup_IsSeeded_OnExistingDatabaseWithOtherLists()
    {
        using var db = TestDb.Create();
        SeedImporter.ImportIfEmpty(db);
        db.Lookups.RemoveRange(db.Lookups.Where(l => l.ListKey == LookupLists.SamplingMethod));
        db.SaveChanges();
        SeedImporter.ImportIfEmpty(db); // as at startup on the live database
        Assert.Equal(["Aseptic flush", "Direct tap", "Sampling valve"],
            db.Lookups.Where(l => l.ListKey == LookupLists.SamplingMethod).OrderBy(l => l.SortOrder).Select(l => l.Name));
        Assert.Contains(LookupLists.SamplingMethod, LookupLists.All);
    }
}
