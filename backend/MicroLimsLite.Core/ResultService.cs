using Microsoft.EntityFrameworkCore;

namespace MicroLimsLite.Core;

public record ResultInput(int TestDefId, string RawValue, DateTime? TestDate = null, DateTime? ReadDate = null, string? OrganismText = null);

public record SampleInput(
    SampleCategory Category,
    int? ItemId,
    int? LocationId,
    DateTime SampledAt,
    List<ResultInput> Results,
    string? SampleNo = null,
    string? BatchLot = null,
    string? Supplier = null,
    string? SamplingPosition = null,
    string? SampleType = null,
    DateTime? CleaningDate = null,
    string? Comments = null);

public record GridEntry(int LocationId, int TestDefId, string? RawValue, string? SamplingPosition = null);

public record GridInput(
    SampleCategory Category,
    DateTime SampledAt,
    List<GridEntry> Entries,
    string? SampleType = null,
    DateTime? CleaningDate = null,
    DateTime? TestDate = null,
    DateTime? ReadDate = null,
    string? Comments = null);

public record ResultUpdate(string RawValue, string? OrganismText, string? Reason);

public record ApplicableTest(int TestDefId, string Code, string Name, ResultKind Kind, string Unit, string SampleType, string Alert, string Action, string Spec);

public class ResultService(LabDbContext db)
{
    /// <summary>Tests (with limits) configured for an item or location. Falls back to all active tests when none configured.</summary>
    public List<ApplicableTest> ApplicableTests(int? itemId, int? locationId)
    {
        var limits = db.Limits.Include(l => l.TestDef)
            .Where(l => l.IsActive && l.TestDef!.IsActive)
            .Where(l => itemId != null ? l.ItemId == itemId : l.LocationId == locationId)
            .ToList();
        if (limits.Count > 0)
            return limits.Select(l => new ApplicableTest(l.TestDefId, l.TestDef!.Code, l.TestDef.Name, l.TestDef.Kind,
                    string.IsNullOrEmpty(l.Unit) ? l.TestDef.Unit : l.Unit, l.SampleType, l.Alert, l.Action, l.Spec))
                .OrderBy(t => t.Kind).ThenBy(t => t.Code).ToList();
        return db.Tests.Where(t => t.IsActive).OrderBy(t => t.Kind).ThenBy(t => t.Code).AsEnumerable()
            .Select(t => new ApplicableTest(t.Id, t.Code, t.Name, t.Kind, t.Unit, "", "", "", "")).ToList();
    }

    public Sample CreateSample(SampleInput input, CurrentUser user)
    {
        var sample = BuildSample(input.Category, input.ItemId, input.LocationId, input.SampledAt, user);
        sample.BatchLot = input.BatchLot?.Trim() ?? "";
        sample.Supplier = input.Supplier?.Trim() ?? "";
        sample.SamplingPosition = input.SamplingPosition?.Trim() ?? "";
        sample.SampleType = input.SampleType?.Trim() ?? "";
        sample.CleaningDate = input.CleaningDate;
        sample.Comments = input.Comments?.Trim() ?? "";
        if (Categories.UsesItem(input.Category) && sample.BatchLot.Length == 0)
            throw new ValidationException("Batch / lot number is required.");
        if (input.Results.Count == 0)
            throw new ValidationException("Enter at least one result.");

        foreach (var r in input.Results)
            sample.Results.Add(BuildResult(sample, r.TestDefId, r.RawValue, r.TestDate, r.ReadDate, r.OrganismText, user));

        AssignSampleNo(sample, input.SampleNo);
        db.Samples.Add(sample);
        db.SaveChanges();
        return sample;
    }

    /// <summary>Grid entry: one sample per location (and sampling position). Blank values are skipped.</summary>
    public List<Sample> CreateGrid(GridInput input, CurrentUser user)
    {
        if (Categories.UsesItem(input.Category))
            throw new ValidationException("Grid entry is for Water, EM and After Cleaning.");
        var entries = input.Entries.Where(e => !string.IsNullOrWhiteSpace(e.RawValue)).ToList();
        if (entries.Count == 0)
            throw new ValidationException("Enter at least one result.");

        var samples = new List<Sample>();
        foreach (var group in entries.GroupBy(e => (e.LocationId, Position: e.SamplingPosition?.Trim() ?? "")))
        {
            var sample = BuildSample(input.Category, null, group.Key.LocationId, input.SampledAt, user);
            sample.SamplingPosition = group.Key.Position;
            sample.SampleType = input.SampleType?.Trim() ?? "";
            sample.CleaningDate = input.CleaningDate;
            sample.Comments = input.Comments?.Trim() ?? "";
            foreach (var e in group)
            {
                try
                {
                    sample.Results.Add(BuildResult(sample, e.TestDefId, e.RawValue!, input.TestDate, input.ReadDate, null, user));
                }
                catch (ValidationException ex)
                {
                    throw new ValidationException($"{sample.Location!.Group} / {sample.Location.Name}: {ex.Message}");
                }
            }
            AssignSampleNo(sample, null, samples);
            samples.Add(sample);
        }
        db.Samples.AddRange(samples);
        db.SaveChanges();
        return samples;
    }

    public TestResult UpdateResult(int resultId, ResultUpdate update, CurrentUser user)
    {
        var result = db.Results.Include(r => r.TestDef).Include(r => r.Sample).FirstOrDefault(r => r.Id == resultId)
                     ?? throw new NotFoundException("Result not found.");
        var reason = update.Reason?.Trim() ?? "";
        var isOwn = string.Equals(result.Analyst, user.Username, StringComparison.OrdinalIgnoreCase);

        if (result.ReviewState == ReviewState.Reviewed)
        {
            if (!user.IsSupervisor) throw new ForbiddenException("This result has been reviewed. Only a supervisor can change it.");
            if (reason.Length == 0) throw new ValidationException("A reason is required to change a reviewed result.");
        }
        else if (!isOwn)
        {
            if (!user.IsSupervisor) throw new ForbiddenException("You can only change your own results.");
            if (reason.Length == 0) throw new ValidationException("A reason is required to change another analyst's result.");
        }

        var now = DateTime.UtcNow;
        var parsed = ParseOrThrow(update.RawValue, result.TestDef!.Kind);
        void Log(string field, string oldV, string newV)
        {
            if (oldV == newV) return;
            result.History.Add(new ResultHistory { At = now, By = user.Username, Action = "Edited", Field = field, OldValue = oldV, NewValue = newV, Reason = reason });
        }

        var oldStatus = result.Status.ToString();
        Log("Result", result.RawValue, parsed.Normalized);
        Log("Organism", result.OrganismText, update.OrganismText?.Trim() ?? "");
        Apply(result, parsed);
        result.OrganismText = update.OrganismText?.Trim() ?? "";
        Log("Status", oldStatus, result.Status.ToString());
        db.SaveChanges();
        return result;
    }

    public int Review(IEnumerable<int> resultIds, CurrentUser user)
    {
        if (!user.IsSupervisor) throw new ForbiddenException("Only supervisors can review results.");
        var ids = resultIds.ToList();
        var results = db.Results.Where(r => ids.Contains(r.Id) && r.ReviewState == ReviewState.Entered).ToList();
        var now = DateTime.UtcNow;
        foreach (var r in results)
        {
            r.ReviewState = ReviewState.Reviewed;
            r.ReviewedBy = user.Username;
            r.ReviewedAt = now;
            r.History.Add(new ResultHistory { At = now, By = user.Username, Action = "Reviewed" });
        }
        db.SaveChanges();
        return results.Count;
    }

    private Sample BuildSample(SampleCategory category, int? itemId, int? locationId, DateTime sampledAt, CurrentUser user)
    {
        var sample = new Sample { Category = category, SampledAt = sampledAt, CreatedBy = user.Username, CreatedAt = DateTime.UtcNow };
        if (sampledAt == default) throw new ValidationException("Sample date is required.");
        if (sampledAt > DateTime.Now.AddDays(1)) throw new ValidationException("Sample date cannot be in the future.");
        if (Categories.UsesItem(category))
        {
            sample.Item = db.Items.FirstOrDefault(i => i.Id == itemId && i.Category == category)
                          ?? throw new ValidationException("Choose a valid product / material.");
            sample.ItemId = sample.Item.Id;
        }
        else
        {
            sample.Location = db.Locations.FirstOrDefault(l => l.Id == locationId && l.Category == category)
                              ?? throw new ValidationException("Choose a valid location.");
            sample.LocationId = sample.Location.Id;
        }
        return sample;
    }

    private TestResult BuildResult(Sample sample, int testDefId, string raw, DateTime? testDate, DateTime? readDate, string? organism, CurrentUser user)
    {
        var test = db.Tests.Find(testDefId) ?? throw new ValidationException("Unknown test.");
        var limit = db.Limits
            .Where(l => l.IsActive && l.TestDefId == testDefId)
            .Where(l => sample.ItemId != null ? l.ItemId == sample.ItemId : l.LocationId == sample.LocationId)
            .AsEnumerable()
            .OrderByDescending(l => l.SampleType == sample.SampleType)
            .FirstOrDefault();

        var result = new TestResult
        {
            TestDefId = test.Id,
            TestDef = test,
            AlertLimit = limit?.Alert ?? "",
            ActionLimit = limit?.Action ?? "",
            SpecLimit = limit?.Spec ?? "",
            Unit = !string.IsNullOrEmpty(limit?.Unit) ? limit!.Unit : test.Unit,
            TestDate = testDate,
            ReadDate = readDate,
            OrganismText = organism?.Trim() ?? "",
            Analyst = user.Username,
            EnteredAt = DateTime.UtcNow,
        };
        try
        {
            Apply(result, ParseOrThrow(raw, test.Kind));
        }
        catch (ValidationException ex)
        {
            throw new ValidationException($"{test.Code}: {ex.Message}");
        }
        result.History.Add(new ResultHistory { At = result.EnteredAt, By = user.Username, Action = "Entered", Field = "Result", NewValue = result.RawValue });
        return result;
    }

    private static ParsedResultValue ParseOrThrow(string raw, ResultKind kind)
    {
        try { return ResultValueParser.Parse(raw, kind); }
        catch (ArgumentException ex) { throw new ValidationException(ex.Message); }
    }

    private static void Apply(TestResult result, ParsedResultValue parsed)
    {
        result.RawValue = parsed.Normalized;
        result.NumericValue = parsed.Numeric;
        result.IsPresent = parsed.Present;
        result.IsTntc = parsed.IsTntc;
        result.Status = ResultEvaluator.Evaluate(parsed, result.TestDef!.Kind, result.AlertLimit, result.ActionLimit, result.SpecLimit);
    }

    private void AssignSampleNo(Sample sample, string? requested, List<Sample>? pending = null)
    {
        if (!string.IsNullOrWhiteSpace(requested))
        {
            var no = requested.Trim();
            if (db.Samples.Any(s => s.SampleNo == no)) throw new ValidationException($"Sample ID {no} already exists.");
            sample.SampleNo = no;
            return;
        }
        var prefix = $"{Categories.Prefix(sample.Category)}-{sample.SampledAt.Year}-";
        var existing = db.Samples.Where(s => s.SampleNo.StartsWith(prefix)).Select(s => s.SampleNo).ToList();
        if (pending != null) existing.AddRange(pending.Select(p => p.SampleNo).Where(n => n.StartsWith(prefix)));
        var max = existing.Select(n => int.TryParse(n[prefix.Length..], out var v) ? v : 0).DefaultIfEmpty(0).Max();
        sample.SampleNo = $"{prefix}{max + 1:D5}";
    }
}
