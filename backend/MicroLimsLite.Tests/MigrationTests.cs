using MicroLimsLite.Core;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace MicroLimsLite.Tests;

public class MigrationTests
{
    /// <summary>A database created by v1 (as live on Render) upgrades without losing data, and samples get a status.</summary>
    [Fact]
    public void UpgradeFromV1_SetsSampleStatusFromResults()
    {
        var path = Path.Combine(Path.GetTempPath(), $"mll-mig-{Guid.NewGuid():N}.db");
        var options = new DbContextOptionsBuilder<LabDbContext>()
            .UseSqlite($"Data Source={path}", o => o.MigrationsAssembly("MicroLimsLite.Api")).Options;
        try
        {
            using (var db = new LabDbContext(options))
            {
                db.GetService<IMigrator>().Migrate("20261202111357_Initial");
                db.Database.ExecuteSqlRaw(@"
                    INSERT INTO Tests (Id, Code, Name, Kind, Unit, IsActive) VALUES (1, 'TAMC', 'TAMC', 0, '', 1);
                    INSERT INTO Samples (Id, SampleNo, Category, BatchLot, Supplier, SamplingPosition, SampleType, SampledAt, Comments, CreatedBy, CreatedAt)
                      VALUES (1, 'W-2026-00001', 2, '', '', '', '', '2026-11-01', '', 'ana', '2026-11-01'),
                             (2, 'W-2026-00002', 2, '', '', '', '', '2026-11-02', '', 'ana', '2026-11-02');
                    INSERT INTO Results (SampleId, TestDefId, RawValue, IsTntc, Status, AlertLimit, ActionLimit, SpecLimit, Unit, OrganismText, Analyst, EnteredAt, ReviewState, ReviewedBy)
                      VALUES (1, 1, '5', 0, 1, '', '', '', '', '', 'ana', '2026-11-01', 1, 'sue'),
                             (2, 1, '7', 0, 1, '', '', '', '', '', 'ana', '2026-11-02', 0, '');");
            }
            using (var db = new LabDbContext(options))
            {
                db.Database.Migrate();
                SeedImporter.ImportIfEmpty(db); // not empty: only lookups are added
                Assert.Equal(SampleStatus.Reviewed, db.Samples.Find(1)!.Status);
                Assert.Equal(SampleStatus.ResultsComplete, db.Samples.Find(2)!.Status);
                Assert.Equal("Routine", db.Samples.Find(2)!.CauseOfTesting);
                Assert.Equal(2, QueryService.Rows(db, new ResultFilter()).Count);
                Assert.True(db.Lookups.Any(l => l.ListKey == LookupLists.CauseOfTesting));
                Assert.Equal(1, db.Tests.Count());
                // Second upgrade step: monitoring locations get groups; results get their location.
                Assert.True(db.Samples.All(x => x.Prepared));
            }
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            File.Delete(path);
        }
    }

    /// <summary>Live database before machine/part codes: upgrading keeps every row, codes are empty, departments null, and Swab+Rinse parts are recognised.</summary>
    [Fact]
    public void UpgradeToMachineCodes_KeepsData_CodesEmpty_DepartmentsNull_MethodsFromRows()
    {
        var path = Path.Combine(Path.GetTempPath(), $"mll-mig-{Guid.NewGuid():N}.db");
        var options = new DbContextOptionsBuilder<LabDbContext>()
            .UseSqlite($"Data Source={path}", o => o.MigrationsAssembly("MicroLimsLite.Api")).Options;
        try
        {
            using (var db = new LabDbContext(options))
            {
                db.GetService<IMigrator>().Migrate("20261202144431_EmSamplingPoints");
                db.Database.ExecuteSqlRaw(@"
                    INSERT INTO Tests (Id, Code, Name, Kind, Unit, IsActive) VALUES (1, 'After cleaning TAMC', 'After cleaning TAMC', 0, '', 1);
                    INSERT INTO Groups (Id, Category, Name, Grade, IsActive) VALUES (1, 4, 'CTX', '', 1), (2, 3, 'OSD I (A)', 'D', 1);
                    INSERT INTO Locations (Id, Category, [Group], GroupId, Name, SubType, Grade, Positions, IsActive, Description, Kind)
                      VALUES (1, 4, 'CTX', 1, 'Punch', 'Swab', '', '', 1, '', ''),
                             (2, 4, 'CTX', 1, 'Cam track', 'Swab', '', '', 1, '', ''),
                             (3, 4, 'CTX', 1, 'Turret', '', '', '', 1, '', ''),
                             (4, 4, 'CTX', 1, 'Hopper', 'Rinse', '', '', 1, '', '');
                    INSERT INTO Limits (TestDefId, LocationId, SampleType, Alert, Action, Spec, Unit, IsActive)
                      VALUES (1, 1, 'Swab', '', '', '', '', 1),
                             (1, 2, 'Swab', '5', '', '', '', 1), (1, 2, 'Rinse', '', '', '', '', 1),
                             (1, 3, 'Rinse', '', '', '', '', 1),
                             (1, 4, 'Rinse', '', '', '', '', 1);");
            }
            using (var db = new LabDbContext(options))
            {
                db.Database.Migrate();
                Assert.Equal(2, db.Groups.Count());
                Assert.All(db.Groups, g => { Assert.Equal("", g.Code); Assert.Null(g.DepartmentId); });
                Assert.All(db.Locations, l => Assert.Equal("", l.Code));
                Assert.Equal(5, db.Limits.Count());
                Assert.Equal("Swab", db.Locations.Find(1)!.SubType);
                Assert.Equal("Swab+Rinse", db.Locations.Find(2)!.SubType);
                Assert.Equal("Rinse", db.Locations.Find(3)!.SubType); // was empty, has one Rinse row
                Assert.Equal("Rinse", db.Locations.Find(4)!.SubType);
                Assert.Equal("5", db.Limits.Single(l => l.LocationId == 2 && l.SampleType == "Swab").Alert);
                var machines = MachineQueries.List(db, new MachineFilter());
                Assert.Equal((1, 4, 1), (machines.Total, machines.Items[0].PartCount, machines.Items[0].BothParts));
            }
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            File.Delete(path);
        }
    }

    /// <summary>Live database before the sampling method: existing samples keep their data and get an empty method; the lookup list is seeded.</summary>
    [Fact]
    public void UpgradeToSamplingMethod_KeepsSamples_MethodEmpty_ListSeeded()
    {
        var path = Path.Combine(Path.GetTempPath(), $"mll-mig-{Guid.NewGuid():N}.db");
        var options = new DbContextOptionsBuilder<LabDbContext>()
            .UseSqlite($"Data Source={path}", o => o.MigrationsAssembly("MicroLimsLite.Api")).Options;
        try
        {
            using (var db = new LabDbContext(options))
            {
                db.GetService<IMigrator>().Migrate("20261207172053_AfterCleaningMachineCodes");
                db.Database.ExecuteSqlRaw("INSERT INTO Lookups (ListKey, Name, SortOrder, IsActive) VALUES ('CauseOfTesting', 'Routine', 0, 1);");
                db.Database.ExecuteSqlRaw(@"INSERT INTO Samples (Id, SampleNo, Category, BatchLot, Supplier, SamplingPosition, SampleType, SampledAt, Comments, CreatedBy, CreatedAt, Status, Prepared, StorageCondition, ControlNumber, CauseOfTesting, ProductionStage, SampledBy, Quantity, PreviousProduct, PreviousBatch, CleaningTechniques, VoidReason)
                      VALUES (1, 'W-2026-00001', 2, '', '', '', '', '2026-11-01', 'keep me', 'ana', '2026-11-01', 1, 1, '', '', 'Routine', '', '', '', '', '', '', '');");
            }
            using (var db = new LabDbContext(options))
            {
                db.Database.Migrate();
                SeedImporter.ImportIfEmpty(db);
                var s = db.Samples.Find(1)!;
                Assert.Equal("keep me", s.Comments);
                Assert.Equal("", s.SamplingMethod);
                Assert.Equal(3, db.Lookups.Count(l => l.ListKey == LookupLists.SamplingMethod));
            }
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            File.Delete(path);
        }
    }
}
