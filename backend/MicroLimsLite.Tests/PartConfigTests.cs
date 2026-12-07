using MicroLimsLite.Core;
using Microsoft.EntityFrameworkCore;

namespace MicroLimsLite.Tests;

public class PartConfigTests
{
    private static (LabDbContext db, LocationGroup machine, int testId) Setup()
    {
        var db = TestDb.Create();
        SeedImporter.ImportIfEmpty(db);
        var machine = new LocationGroup { Category = SampleCategory.AfterCleaning, Name = "Test machine", Code = "TM-1" };
        db.Groups.Add(machine);
        db.SaveChanges();
        return (db, machine, db.Tests.Single(t => t.Code == "After cleaning TAMC").Id);
    }

    private static List<LimitConfig> Rows(LabDbContext db, int partId) => db.Limits.Where(l => l.LocationId == partId).OrderBy(l => l.Id).ToList();

    [Fact]
    public void SwabAndRinse_CreatesTwoRows_SwabOrRinseOne()
    {
        var (db, m, t) = Setup();
        var both = PartConfigService.SavePart(db, m, null, new PartInput("Cam track", "08", PartMethods.SwabRinse, t, "NMT 10", "", true));
        Assert.Equal(["Swab", "Rinse"], Rows(db, both.Id).Select(r => r.SampleType));
        Assert.All(Rows(db, both.Id), r => { Assert.Equal("NMT 10", r.Spec); Assert.Equal(t, r.TestDefId); });
        Assert.Equal("Swab+Rinse", both.SubType);
        Assert.Equal("08", both.Code);
        var swab = PartConfigService.SavePart(db, m, null, new PartInput("Punch", "01", PartMethods.Swab, t, "", "", true));
        Assert.Equal(["Swab"], Rows(db, swab.Id).Select(r => r.SampleType));
        var rinse = PartConfigService.SavePart(db, m, null, new PartInput("Turret", "07", PartMethods.Rinse, t, "", "", true));
        Assert.Equal(["Rinse"], Rows(db, rinse.Id).Select(r => r.SampleType));
    }

    [Fact]
    public void SwitchingToSwab_RemovesUnusedRinseRow_AndKeepsAlertLimits()
    {
        var (db, m, t) = Setup();
        var part = PartConfigService.SavePart(db, m, null, new PartInput("Cam track", "08", PartMethods.SwabRinse, t, "", "", true));
        var swabRow = Rows(db, part.Id).Single(r => r.SampleType == "Swab");
        swabRow.Alert = "5";
        db.SaveChanges();
        PartConfigService.SavePart(db, m, part, new PartInput("Cam track", "08", PartMethods.Swab, t, "NMT 20", "CFU/25 cm2", true));
        var rows = Rows(db, part.Id);
        var only = Assert.Single(rows);
        Assert.Equal(swabRow.Id, only.Id);
        Assert.Equal(("5", "NMT 20", "CFU/25 cm2"), (only.Alert, only.Spec, only.Unit));
        Assert.Equal("Swab", part.SubType);
        // and back again creates the Rinse row
        PartConfigService.SavePart(db, m, part, new PartInput("Cam track", "08", PartMethods.SwabRinse, t, "NMT 20", "", true));
        Assert.Equal(2, Rows(db, part.Id).Count(r => r.IsActive));
    }

    [Fact]
    public void RowUsedByResults_IsDeactivatedNotDeleted()
    {
        var (db, m, t) = Setup();
        var part = PartConfigService.SavePart(db, m, null, new PartInput("Cam track", "08", PartMethods.SwabRinse, t, "", "", true));
        var rinse = Rows(db, part.Id).Single(r => r.SampleType == "Rinse");
        var sample = new Sample { SampleNo = "AC-T-1", Category = SampleCategory.AfterCleaning, SampledAt = DateTime.UtcNow, CreatedAt = DateTime.UtcNow, GroupId = m.Id };
        db.Samples.Add(sample);
        db.Results.Add(new TestResult { Sample = sample, TestDefId = t, LocationId = part.Id, LimitConfigId = rinse.Id, SampleType = "Rinse" });
        db.SaveChanges();

        PartConfigService.SavePart(db, m, part, new PartInput("Cam track", "08", PartMethods.Swab, t, "", "", true));
        var rows = Rows(db, part.Id);
        Assert.Equal(2, rows.Count);
        Assert.False(rows.Single(r => r.SampleType == "Rinse").IsActive);
        Assert.True(rows.Single(r => r.SampleType == "Swab").IsActive);
        // choosing Swab+Rinse again reactivates the same row
        PartConfigService.SavePart(db, m, part, new PartInput("Cam track", "08", PartMethods.SwabRinse, t, "", "", true));
        Assert.Equal(2, Rows(db, part.Id).Count);
        Assert.All(Rows(db, part.Id), r => Assert.True(r.IsActive));
    }

    [Fact]
    public void ChangingTest_MovesBothRows_AndOtherTestsAreUntouched()
    {
        var (db, m, t) = Setup();
        var other = db.Tests.First(x => x.Id != t);
        var part = PartConfigService.SavePart(db, m, null, new PartInput("Cam track", "08", PartMethods.SwabRinse, t, "", "", true));
        db.Limits.Add(new LimitConfig { LocationId = part.Id, TestDefId = other.Id, SampleType = "Swab" });
        db.SaveChanges();
        PartConfigService.SavePart(db, m, part, new PartInput("Cam track", "08", PartMethods.Swab, t, "", "", true));
        var rows = Rows(db, part.Id).Where(r => r.TestDefId == t).ToList();
        Assert.Equal("Swab", Assert.Single(rows).SampleType);
        Assert.Single(Rows(db, part.Id), r => r.TestDefId == other.Id);
    }

    [Fact]
    public void Validation_NameMethodAndDuplicates()
    {
        var (db, m, t) = Setup();
        Assert.Throws<ValidationException>(() => PartConfigService.SavePart(db, m, null, new PartInput(" ", "", PartMethods.Swab, t, "", "", true)));
        Assert.Throws<ValidationException>(() => PartConfigService.SavePart(db, m, null, new PartInput("X", "", "Wipe", t, "", "", true)));
        PartConfigService.SavePart(db, m, null, new PartInput("Hopper", "05", PartMethods.Swab, t, "", "", true));
        Assert.Throws<ValidationException>(() => PartConfigService.EnsureNotDuplicate(db, m.Id, null, "  hopper ", ""));
        Assert.Throws<ValidationException>(() => PartConfigService.EnsureNotDuplicate(db, m.Id, null, "Other", "05"));
        PartConfigService.EnsureNotDuplicate(db, m.Id, null, "Other", ""); // empty code never clashes
        Assert.Equal(PartMethods.SwabRinse, PartMethods.Parse(" Swab  & Rinse "));
        Assert.Equal(PartMethods.SwabRinse, PartMethods.Parse("BOTH"));
        Assert.Equal(PartMethods.SwabRinse, PartMethods.Parse("swab + rinse"));
        Assert.Equal(PartMethods.SwabRinse, PartMethods.Parse("Swab and Rinse"));
        Assert.Null(PartMethods.Parse("wipe"));
    }

    [Fact]
    public void MachineList_CountsFlagsAndNoTestParts()
    {
        var (db, m, t) = Setup();
        string[] names = ["Punch", "Die", "Hopper", "Feed frame", "Turret"];
        foreach (var n in names) PartConfigService.SavePart(db, m, null, new PartInput(n, "", PartMethods.Swab, t, "", "", true));
        var twin = new LocationGroup { Category = SampleCategory.AfterCleaning, Name = "Twin", IsActive = false };
        db.Groups.Add(twin);
        db.SaveChanges();
        foreach (var n in names.Take(4)) PartConfigService.SavePart(db, twin, null, new PartInput(n, "", PartMethods.SwabRinse, t, "", "", true));
        var baseline = MachineQueries.List(db, new MachineFilter(Status: "all")).Summary.PartsWithoutTest; // the seed has parts without a test
        var orphan = db.Locations.Add(new Location { Category = SampleCategory.AfterCleaning, GroupRef = m, Group = m.Name, Name = "Untested", SubType = "Swab" }).Entity;
        db.SaveChanges();

        var all = MachineQueries.List(db, new MachineFilter(Status: "all"));
        var tm = all.Items.Single(x => x.Id == m.Id);
        Assert.Equal((6, 6, 0, 5, 1), (tm.PartCount, tm.SwabParts, tm.BothParts, tm.TestRows, tm.PartsWithoutTest));
        Assert.Null(tm.SamePartsAs); // only 4 of its 6 part names are on Twin (67%)
        var tw = all.Items.Single(x => x.Id == twin.Id);
        Assert.Equal((4, 4, 8), (tw.PartCount, tw.BothParts, tw.TestRows));
        Assert.Equal("Test machine", tw.SamePartsAs);
        Assert.Equal(baseline + 1, all.Summary.PartsWithoutTest);
        Assert.Equal(4, all.Summary.SwabRinseParts);
        Assert.DoesNotContain(MachineQueries.List(db, new MachineFilter()).Items, x => x.Id == twin.Id); // default: active only
        Assert.Equal(twin.Id, Assert.Single(MachineQueries.List(db, new MachineFilter(Method: PartMethods.SwabRinse, Status: "all")).Items).Id);
        Assert.Equal(m.Id, Assert.Single(MachineQueries.List(db, new MachineFilter(Q: "feed fra")).Items).Id);
    }
}
