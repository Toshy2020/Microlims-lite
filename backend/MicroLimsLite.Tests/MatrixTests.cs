using MicroLimsLite.Core;

namespace MicroLimsLite.Tests;

/// <summary>Locations × tests matrix for monitoring runs, and adding locations to a prepared run.</summary>
public class MatrixTests
{
    private static readonly CurrentUser Ana = new("ana", UserRole.Analyst);

    private static (LabDbContext db, ResultService svc) Setup()
    {
        var db = TestDb.Create();
        SeedImporter.ImportIfEmpty(db);
        return (db, new ResultService(db));
    }

    private static int Test(LabDbContext db, string code) => db.Tests.Single(t => t.Code == code).Id;

    /// <summary>EM department OSD II with three rooms; rooms 1-2 are prepared, room 3 is left out.</summary>
    private static (Sample sample, List<Location> rooms, List<LimitConfig> room3) EmRun(LabDbContext db, ResultService svc)
    {
        var dept = db.Groups.Single(g => g.Category == SampleCategory.EnvironmentalMonitoring && g.Name == "OSD II");
        var rooms = db.Locations.Where(l => l.GroupId == dept.Id).OrderBy(l => l.Name).Take(3).ToList();
        foreach (var r in rooms)
        {
            db.Limits.Add(new LimitConfig { LocationId = r.Id, TestDefId = Test(db, "TAMC Passive air sample"), SampleType = EmSampleTypes.PassiveAirSample, Alert = "25", Action = "50", Spec = "100", SamplingPoints = 2 });
            db.Limits.Add(new LimitConfig { LocationId = r.Id, TestDefId = Test(db, "S.aureus"), SampleType = EmSampleTypes.SurfaceAirSample, Spec = "Absent" });
        }
        db.SaveChanges();
        var ids = rooms.Select(r => r.Id).ToList();
        var first = db.Limits.Where(l => l.LocationId == ids[0] || l.LocationId == ids[1]).Select(l => l.Id).ToList();
        var room3 = db.Limits.Where(l => l.LocationId == ids[2]).ToList();
        var s = svc.Receive(new ReceiveInput(SampleCategory.EnvironmentalMonitoring,
            [new ReceiveRow(null, null, new DateTime(2026, 11, 3), CauseOfTesting: "Routine", GroupId: dept.Id, LimitConfigIds: first)]), Ana)[0];
        return (s, rooms, room3);
    }

    [Fact]
    public void Matrix_ListsLocationsAndResultsWithSampleTypeAndCurrentLimitsForPending()
    {
        var (db, svc) = Setup();
        var (s, rooms, _) = EmRun(db, svc);

        var run = MatrixQueries.Build(db, s.Id);
        Assert.Equal(s.SampleNo, run.Sample.SampleNo);
        Assert.Equal("OSD II", run.Sample.Group!.Name);
        Assert.Equal(2, run.Locations.Count);
        Assert.Equal(rooms.Take(2).Select(r => r.Name), run.Locations.Select(l => l.Name));
        Assert.Equal(4, run.Results.Count);
        Assert.Equal([EmSampleTypes.PassiveAirSample, EmSampleTypes.SurfaceAirSample], run.Results.Select(r => r.SampleType).Distinct().OrderBy(x => x));
        var passive = run.Results.First(r => r.SampleType == EmSampleTypes.PassiveAirSample);
        Assert.Equal((2, "CFU/plate/4 hours", "50"), (passive.SamplingPoints, passive.Unit, passive.ActionLimit));
        Assert.All(run.Results, r => Assert.Equal(ReviewState.Pending, r.ReviewState));

        // Limits changed after receiving: pending results show the current configuration.
        db.Limits.Where(l => l.SampleType == EmSampleTypes.PassiveAirSample).ToList().ForEach(l => l.Action = "60");
        db.SaveChanges();
        Assert.All(MatrixQueries.Build(db, s.Id).Results.Where(r => r.SampleType == EmSampleTypes.PassiveAirSample), r => Assert.Equal("60", r.ActionLimit));
    }

    [Fact]
    public void Matrix_EnteredResultsKeepTheirSnapshotLimitsAndValue()
    {
        var (db, svc) = Setup();
        var (s, _, _) = EmRun(db, svc);
        var target = s.Results.First(r => r.SampleType == EmSampleTypes.PassiveAirSample);
        svc.EnterResults([new ResultEntry(target.Id, null, Readings: [60m, 70m])], Ana);
        db.Limits.Where(l => l.SampleType == EmSampleTypes.PassiveAirSample).ToList().ForEach(l => l.Action = "999");
        db.SaveChanges();

        var row = MatrixQueries.Build(db, s.Id).Results.Single(r => r.Id == target.Id);
        Assert.Equal(ReviewState.Entered, row.ReviewState);
        Assert.Equal("65", row.RawValue);
        Assert.Equal("50", row.ActionLimit);
        Assert.Equal(ResultStatus.ActionLimitExceeded, row.Status);
        Assert.Equal("60;70", row.Readings);
    }

    [Fact]
    public void Matrix_RefusesProductSamples()
    {
        var (db, svc) = Setup();
        var item = db.Items.First(i => i.Category == SampleCategory.FinishedProduct && db.Limits.Any(l => l.ItemId == i.Id));
        var s = svc.Receive(new ReceiveInput(SampleCategory.FinishedProduct,
            [new ReceiveRow(item.Id, null, new DateTime(2026, 11, 3), BatchLot: "B1", CauseOfTesting: "Routine")]), Ana)[0];
        Assert.Throws<ValidationException>(() => MatrixQueries.Build(db, s.Id));
        Assert.Throws<NotFoundException>(() => MatrixQueries.Build(db, 99999));
    }

    [Fact]
    public void AddLocations_AddsOnlyNewConfigurationsAndLogsAnEvent()
    {
        var (db, svc) = Setup();
        var (s, rooms, room3) = EmRun(db, svc);
        var existing = s.Results.First().LimitConfigId!.Value;

        var res = svc.AddLocations(s.Id, new AddLocationsInput([existing, .. room3.Select(c => c.Id)]), Ana);
        Assert.Equal((2, 1, 6, 0), (res.Added, res.AlreadyPresent, res.Tests, res.Entered));
        var run = MatrixQueries.Build(db, s.Id);
        Assert.Equal(3, run.Locations.Count);
        Assert.Equal(6, run.Results.Count);
        Assert.Contains(db.Events(s.Id), e => e.Action == "Locations added" && e.Details.Contains(rooms[2].Name));

        var again = svc.AddLocations(s.Id, new AddLocationsInput(room3.Select(c => c.Id).ToList()), Ana);
        Assert.Equal((0, 2), (again.Added, again.AlreadyPresent));
        Assert.Equal(6, db.Results.Count(r => r.SampleId == s.Id));
    }

    [Fact]
    public void AddLocations_ReopensACompleteRun()
    {
        var (db, svc) = Setup();
        var (s, _, room3) = EmRun(db, svc);
        svc.EnterResults(s.Results.Select(r => new ResultEntry(r.Id, r.TestDef!.Kind == ResultKind.Count ? "5" : "Absent")).ToList(), Ana);
        Assert.Equal(SampleStatus.ResultsComplete, db.Samples.Single(x => x.Id == s.Id).Status);

        var res = svc.AddLocations(s.Id, new AddLocationsInput(room3.Select(c => c.Id).ToList()), Ana);
        Assert.Equal(SampleStatus.InTesting, res.Status);
        Assert.Equal(SampleStatus.InTesting, db.Samples.Single(x => x.Id == s.Id).Status);
    }

    [Fact]
    public void AddLocations_RefusesOtherGroupsVoidUnpreparedAndInactive()
    {
        var (db, svc) = Setup();
        var (s, _, room3) = EmRun(db, svc);
        var other = db.Limits.First(l => l.Location!.Category == SampleCategory.Water).Id;
        var ex = Assert.Throws<ValidationException>(() => svc.AddLocations(s.Id, new AddLocationsInput([other]), Ana));
        Assert.Contains("Not part of OSD II", ex.Message);
        Assert.Throws<ValidationException>(() => svc.AddLocations(s.Id, new AddLocationsInput([]), Ana));

        room3[0].IsActive = false;
        db.SaveChanges();
        Assert.Contains("Inactive", Assert.Throws<ValidationException>(() => svc.AddLocations(s.Id, new AddLocationsInput([room3[0].Id]), Ana)).Message);

        var water = db.Groups.Single(g => g.Category == SampleCategory.Water && g.Name == "Water system");
        var unprepared = svc.Receive(new ReceiveInput(SampleCategory.Water,
            [new ReceiveRow(null, null, new DateTime(2026, 11, 3), CauseOfTesting: "Routine", GroupId: water.Id)]), Ana)[0];
        var cfg = db.Limits.First(l => l.Location!.GroupId == water.Id).Id;
        Assert.Contains("Prepare", Assert.Throws<ValidationException>(() => svc.AddLocations(unprepared.Id, new AddLocationsInput([cfg]), Ana)).Message);

        svc.Void(s.Id, "wrong run", new CurrentUser("sup", UserRole.Supervisor));
        Assert.Contains("void", Assert.Throws<ValidationException>(() => svc.AddLocations(s.Id, new AddLocationsInput([room3[1].Id]), Ana)).Message);
    }
}

internal static class MatrixTestExtensions
{
    public static List<SampleEvent> Events(this LabDbContext db, int sampleId) => db.Set<SampleEvent>().Where(e => e.SampleId == sampleId).ToList();
}
