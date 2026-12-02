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
}
