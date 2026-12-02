using MicroLimsLite.Core;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace MicroLimsLite.Tests;

public static class TestDb
{
    public static LabDbContext Create()
    {
        var conn = new SqliteConnection("DataSource=:memory:");
        conn.Open();
        var db = new LabDbContext(new DbContextOptionsBuilder<LabDbContext>().UseSqlite(conn).Options);
        db.Database.EnsureCreated();
        return db;
    }
}

public class SeedImporterTests
{
    [Fact]
    public void Import_LoadsLabMasterData()
    {
        using var db = TestDb.Create();
        SeedImporter.ImportIfEmpty(db);

        var em = db.Locations.Where(l => l.Category == SampleCategory.EnvironmentalMonitoring).ToList();
        Assert.Equal(9, em.Count);
        Assert.Contains(em, l => l.Name == "Compression" && l.Group == "OSD II" && l.Grade == "D");

        var water = db.Locations.Where(l => l.Category == SampleCategory.Water).Select(l => l.Name).ToList();
        Assert.Equal(7, water.Count); // SP103, SP104, SP105, SP106, SWT + item-based SP101, SP301
        Assert.Contains("SP 103", water);
        Assert.Contains("SP301", water);

        var parts = db.Locations.Where(l => l.Category == SampleCategory.AfterCleaning).ToList();
        Assert.Equal(25, parts.Count);
        Assert.Contains(parts, p => p.Group == "CTX" && p.Name == "hopper" && p.SubType == "Swab");

        Assert.DoesNotContain(db.Items, i => i.Name == "Smoke Test Item");
        Assert.Contains(db.Items, i => i.Name == "Osteocare Liquid" && i.Category == SampleCategory.FinishedProduct);
        Assert.Contains(db.Items, i => i.Name == "Honey" && i.Category == SampleCategory.RawMaterial);

        Assert.Equal(ResultKind.PresenceAbsence, db.Tests.Single(t => t.Code == "S.aureus").Kind);
        Assert.Equal(ResultKind.Count, db.Tests.Single(t => t.Code == "TAMC").Kind);

        var sp301 = db.Limits.Include(l => l.TestDef).Include(l => l.Location)
            .Single(l => l.Location!.Name == "SP301" && l.TestDef!.Code == "TAMC-Water");
        Assert.Equal(("50", "70", "100"), (sp301.Alert, sp301.Action, sp301.Spec));

        // Assigned water tests exist as (blank-limit) configurations so entry knows which tests apply.
        Assert.Equal(6, db.Limits.Count(l => l.Location!.Name == "SWT"));

        var hopper = db.Limits.Single(l => l.Location!.Group == "CTX" && l.Location!.Name == "hopper");
        Assert.Equal("50", hopper.Spec);

        Assert.Equal(9, db.Organisms.Count());
    }

    [Fact]
    public void Import_IsIdempotent()
    {
        using var db = TestDb.Create();
        SeedImporter.ImportIfEmpty(db);
        var count = db.Limits.Count();
        SeedImporter.ImportIfEmpty(db);
        Assert.Equal(count, db.Limits.Count());
    }
}

public class LookupSeedTests
{
    [Fact]
    public void DefaultDropdownLists_FromMicroLims_SeededOnce_AndKeptWhenEdited()
    {
        using var db = TestDb.Create();
        SeedImporter.ImportIfEmpty(db);
        Assert.Equal(["Routine", "Investigation", "Retest", "Periodic retest", "Complaint"],
            db.Lookups.Where(l => l.ListKey == LookupLists.CauseOfTesting).OrderBy(l => l.SortOrder).Select(l => l.Name));
        Assert.Contains(db.Lookups, l => l.ListKey == LookupLists.ProductionStage && l.Name == "Stability");
        Assert.Contains(db.Items, i => i.Name == "PET bottles 150 ml" && i.Category == SampleCategory.PackagingMaterial);

        db.Lookups.Remove(db.Lookups.First(l => l.Name == "Complaint"));
        db.SaveChanges();
        SeedImporter.SeedLookups(db);
        Assert.DoesNotContain(db.Lookups, l => l.Name == "Complaint");
    }
}
