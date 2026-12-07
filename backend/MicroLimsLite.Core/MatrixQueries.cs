using Microsoft.EntityFrameworkCore;

namespace MicroLimsLite.Core;

public record MatrixGroup(int Id, string Name, string Grade);

public record MatrixSample(int Id, string SampleNo, SampleCategory Category, MatrixGroup? Group, DateTime SampledAt, SampleStatus Status);

public record MatrixLocation(int Id, string Name, string Description, string Grade, string Kind);

public record MatrixResult(
    int Id, int LocationId, int TestDefId, string TestCode, ResultKind Kind, string SampleType,
    ReviewState ReviewState, string RawValue, ResultStatus Status, string Readings, string Unit,
    string AlertLimit, string ActionLimit, string SpecLimit, int? SamplingPoints);

public record MatrixRun(MatrixSample Sample, List<MatrixLocation> Locations, List<MatrixResult> Results);

/// <summary>The run of a monitoring sample as a locations × tests matrix (result entry for Water, EM and After Cleaning).</summary>
public static class MatrixQueries
{
    public static MatrixRun Build(LabDbContext db, int sampleId)
    {
        var s = db.Samples.AsNoTracking().Include(x => x.GroupRef)
                    .Include(x => x.Results).ThenInclude(r => r.Location)
                    .Include(x => x.Results).ThenInclude(r => r.TestDef)
                    .FirstOrDefault(x => x.Id == sampleId)
                ?? throw new NotFoundException("Sample not found.");
        if (Categories.UsesItem(s.Category)) throw new ValidationException("The matrix is only available for water, EM and after-cleaning samples.");

        // Pending tests show the limits that apply now (they are copied onto the result when it is entered).
        var cfgIds = s.Results.Where(r => r.LimitConfigId != null).Select(r => r.LimitConfigId!.Value).Distinct().ToList();
        var cfgs = db.Limits.AsNoTracking().Where(l => cfgIds.Contains(l.Id)).ToDictionary(l => l.Id);
        LimitConfig? Cfg(TestResult r) => r.ReviewState == ReviewState.Pending && r.LimitConfigId is { } c ? cfgs.GetValueOrDefault(c) : null;

        var withLocation = s.Results.Where(r => r.Location != null).ToList();
        var locations = withLocation.Select(r => r.Location!).DistinctBy(l => l.Id)
            .OrderBy(l => l.Name, StringComparer.OrdinalIgnoreCase)
            .Select(l => new MatrixLocation(l.Id, l.Name, l.Description, l.Grade, l.Kind)).ToList();
        var results = withLocation
            .OrderBy(r => r.TestDef!.Kind).ThenBy(r => r.TestDef!.Code).ThenBy(r => r.SampleType).ThenBy(r => r.Location!.Name)
            .Select(r =>
            {
                var cfg = Cfg(r);
                var unit = cfg is { } c && c.Unit.Length > 0 ? c.Unit
                    : r.ReviewState == ReviewState.Pending ? ResultService.DefaultUnit(s.Category, r.SampleType, r.TestDef!) : r.Unit;
                return new MatrixResult(r.Id, r.LocationId!.Value, r.TestDefId, r.TestDef!.Code, r.TestDef.Kind, r.SampleType,
                    r.ReviewState, r.RawValue, r.Status, r.Readings, unit,
                    cfg?.Alert ?? r.AlertLimit, cfg?.Action ?? r.ActionLimit, cfg?.Spec ?? r.SpecLimit,
                    r.LimitConfigId is { } lc ? cfgs.GetValueOrDefault(lc)?.SamplingPoints : null);
            }).ToList();
        var group = s.GroupRef is { } g ? new MatrixGroup(g.Id, g.Name, g.Grade) : null;
        return new MatrixRun(new MatrixSample(s.Id, s.SampleNo, s.Category, group, s.SampledAt, s.Status), locations, results);
    }
}
