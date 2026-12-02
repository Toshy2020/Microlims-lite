using Microsoft.EntityFrameworkCore;

namespace MicroLimsLite.Core;

public class LabDbContext(DbContextOptions<LabDbContext> options) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<TestDef> Tests => Set<TestDef>();
    public DbSet<Item> Items => Set<Item>();
    public DbSet<Location> Locations => Set<Location>();
    public DbSet<LimitConfig> Limits => Set<LimitConfig>();
    public DbSet<Organism> Organisms => Set<Organism>();
    public DbSet<Sample> Samples => Set<Sample>();
    public DbSet<TestResult> Results => Set<TestResult>();
    public DbSet<ResultHistory> History => Set<ResultHistory>();
    public DbSet<SavedReport> SavedReports => Set<SavedReport>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<User>().HasIndex(u => u.Username).IsUnique();
        b.Entity<TestDef>().HasIndex(t => t.Code).IsUnique();
        b.Entity<Sample>().HasIndex(s => s.SampleNo).IsUnique();
        b.Entity<Sample>().HasIndex(s => new { s.Category, s.SampledAt });
        b.Entity<TestResult>().HasIndex(r => r.Status);
        b.Entity<TestResult>().Property(r => r.NumericValue).HasConversion<double?>();
        b.Entity<Sample>().HasMany(s => s.Results).WithOne(r => r.Sample!).HasForeignKey(r => r.SampleId);
        b.Entity<TestResult>().HasMany(r => r.History).WithOne().HasForeignKey(h => h.TestResultId);
    }
}
