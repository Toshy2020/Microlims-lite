using Microsoft.EntityFrameworkCore;

namespace MicroLimsLite.Core;

/// <summary>One received sample (one row of the receiving grid).</summary>
public record ReceiveRow(
    int? ItemId,
    int? LocationId,
    DateTime SampledAt,
    string? BatchLot = null,
    string? ControlNumber = null,
    string? CauseOfTesting = null,
    string? ProductionStage = null,
    string? SampledBy = null,
    string? Quantity = null,
    DateTime? MfgDate = null,
    DateTime? ExpDate = null,
    string? Supplier = null,
    string? SamplingPosition = null,
    string? SampleType = null,
    DateTime? CleaningDate = null,
    string? PreviousProduct = null,
    string? PreviousBatch = null,
    string? CleaningTechniques = null,
    string? Comments = null,
    List<int>? TestDefIds = null);

public record ReceiveInput(SampleCategory Category, List<ReceiveRow> Rows);

public record ResultEntry(int ResultId, string? RawValue, DateTime? TestDate = null, DateTime? ReadDate = null, string? OrganismText = null);

public record ResultUpdate(string RawValue, string? OrganismText, string? Reason);

public record SampleDetailsUpdate(
    DateTime SampledAt,
    string? BatchLot = null,
    string? ControlNumber = null,
    string? CauseOfTesting = null,
    string? ProductionStage = null,
    string? SampledBy = null,
    string? Quantity = null,
    DateTime? MfgDate = null,
    DateTime? ExpDate = null,
    string? Supplier = null,
    string? SamplingPosition = null,
    string? SampleType = null,
    DateTime? CleaningDate = null,
    string? PreviousProduct = null,
    string? PreviousBatch = null,
    string? CleaningTechniques = null,
    string? Comments = null,
    string? Reason = null);

public record ApplicableTest(int TestDefId, string Code, string Name, ResultKind Kind, string Unit, string SampleType, string Alert, string Action, string Spec);

public class ResultService(LabDbContext db)
{
    /// <summary>Tests configured for an item or location (its specifications / limits).</summary>
    public List<ApplicableTest> ApplicableTests(int? itemId, int? locationId) =>
        db.Limits.Include(l => l.TestDef)
            .Where(l => l.IsActive && l.TestDef!.IsActive)
            .Where(l => itemId != null ? l.ItemId == itemId : l.LocationId == locationId)
            .ToList()
            .Select(l => new ApplicableTest(l.TestDefId, l.TestDef!.Code, l.TestDef.Name, l.TestDef.Kind,
                string.IsNullOrEmpty(l.Unit) ? l.TestDef.Unit : l.Unit, l.SampleType, l.Alert, l.Action, l.Spec))
            .OrderBy(t => t.Kind).ThenBy(t => t.Code).ToList();

    // ------------------------------------------------------------------ receiving

    /// <summary>
    /// Receives one or more samples of a category. Every test configured for the item / location
    /// (or the tests chosen on the row) is created as Pending. All rows are saved, or none.
    /// </summary>
    public List<Sample> Receive(ReceiveInput input, CurrentUser user)
    {
        if (input.Rows is not { Count: > 0 }) throw new ValidationException("Add at least one sample.");
        if (input.Rows.Count > 200) throw new ValidationException("Receive at most 200 samples at a time.");

        var samples = new List<Sample>();
        for (var i = 0; i < input.Rows.Count; i++)
        {
            var row = input.Rows[i];
            try
            {
                var sample = BuildSample(input.Category, row.ItemId, row.LocationId, row.SampledAt, user);
                sample.BatchLot = T(row.BatchLot);
                sample.ControlNumber = T(row.ControlNumber);
                sample.CauseOfTesting = T(row.CauseOfTesting);
                sample.ProductionStage = T(row.ProductionStage);
                sample.SampledBy = T(row.SampledBy);
                sample.Quantity = T(row.Quantity);
                sample.MfgDate = row.MfgDate;
                sample.ExpDate = row.ExpDate;
                sample.Supplier = T(row.Supplier);
                sample.SamplingPosition = T(row.SamplingPosition);
                sample.SampleType = T(row.SampleType);
                sample.CleaningDate = row.CleaningDate;
                sample.PreviousProduct = T(row.PreviousProduct);
                sample.PreviousBatch = T(row.PreviousBatch);
                sample.CleaningTechniques = T(row.CleaningTechniques);
                sample.Comments = T(row.Comments);
                ValidateDetails(sample);

                var tests = TestsFor(sample, row.TestDefIds);
                foreach (var test in tests)
                    sample.Results.Add(new TestResult
                    {
                        TestDefId = test.Id, TestDef = test, Unit = test.Unit, ReviewState = ReviewState.Pending,
                        Status = ResultStatus.LimitsNotConfigured, EnteredAt = sample.CreatedAt,
                    });
                sample.Status = SampleStatus.Received;
                sample.Events.Add(new SampleEvent
                {
                    At = sample.CreatedAt, By = user.Username, Action = "Received",
                    Details = $"{tests.Count} test(s): {string.Join(", ", tests.Select(t => t.Code))}",
                });
                AssignSampleNo(sample, samples);
                samples.Add(sample);
            }
            catch (ValidationException ex) when (input.Rows.Count > 1)
            {
                throw new ValidationException($"Row {i + 1}: {ex.Message}");
            }
        }
        db.Samples.AddRange(samples);
        db.SaveChanges();
        return samples;
    }

    private List<TestDef> TestsFor(Sample sample, List<int>? chosen)
    {
        if (chosen is { Count: > 0 })
        {
            var ids = chosen.Distinct().ToList();
            var tests = db.Tests.Where(t => ids.Contains(t.Id) && t.IsActive).ToList();
            if (tests.Count != ids.Count) throw new ValidationException("One of the chosen tests does not exist or is inactive.");
            return tests.OrderBy(t => t.Kind).ThenBy(t => t.Code).ToList();
        }
        var configured = db.Limits.Include(l => l.TestDef)
            .Where(l => l.IsActive && l.TestDef!.IsActive)
            .Where(l => sample.ItemId != null ? l.ItemId == sample.ItemId : l.LocationId == sample.LocationId)
            .ToList()
            .Where(l => sample.SampleType.Length == 0 || l.SampleType.Length == 0 || l.SampleType == sample.SampleType)
            .Select(l => l.TestDef!)
            .DistinctBy(t => t.Id)
            .OrderBy(t => t.Kind).ThenBy(t => t.Code)
            .ToList();
        if (configured.Count == 0)
        {
            var what = sample.Item?.Name ?? $"{sample.Location!.Group} / {sample.Location.Name}";
            throw new ValidationException($"No tests are set up for {what}. Add them in Setup first, or choose the tests on the row.");
        }
        return configured;
    }

    private static void ValidateDetails(Sample s)
    {
        if (Categories.UsesItem(s.Category) && s.BatchLot.Length == 0)
            throw new ValidationException("Batch / lot number is required.");
        if (s.CauseOfTesting.Length == 0)
            throw new ValidationException("Cause of testing is required.");
        if (s.MfgDate is { } mfg && s.ExpDate is { } exp && exp < mfg)
            throw new ValidationException("Expiry date is before the manufacturing date.");
    }

    // ------------------------------------------------------------------ results

    /// <summary>Enters results for pending tests (one sample or many). Blank values are skipped. All or nothing.</summary>
    public List<TestResult> EnterResults(IEnumerable<ResultEntry> entries, CurrentUser user)
    {
        var list = entries.Where(e => !string.IsNullOrWhiteSpace(e.RawValue)).ToList();
        if (list.Count == 0) throw new ValidationException("Enter at least one result.");
        var ids = list.Select(e => e.ResultId).ToList();
        if (ids.Distinct().Count() != ids.Count) throw new ValidationException("The same test was entered twice.");

        var results = db.Results.Include(r => r.TestDef).Include(r => r.Sample)
            .Where(r => ids.Contains(r.Id)).ToDictionary(r => r.Id);
        var now = DateTime.Now;
        foreach (var e in list)
        {
            if (!results.TryGetValue(e.ResultId, out var r)) throw new NotFoundException("Result not found.");
            var label = $"{r.Sample!.SampleNo} {r.TestDef!.Code}";
            if (r.Sample.Status == SampleStatus.Void) throw new ValidationException($"{label}: the sample is void.");
            if (r.ReviewState != ReviewState.Pending) throw new ValidationException($"{label}: a result is already entered. Open the sample to change it.");
            ParsedResultValue parsed;
            try { parsed = ParseOrThrow(e.RawValue!, r.TestDef.Kind); }
            catch (ValidationException ex) { throw new ValidationException($"{label}: {ex.Message}"); }

            SnapshotLimits(r);
            r.TestDate = e.TestDate ?? r.TestDate;
            r.ReadDate = e.ReadDate ?? r.ReadDate;
            r.OrganismText = e.OrganismText?.Trim() ?? "";
            r.Analyst = user.Username;
            r.EnteredAt = now;
            r.ReviewState = ReviewState.Entered;
            Apply(r, parsed);
            r.History.Add(new ResultHistory { At = now, By = user.Username, Action = "Entered", Field = "Result", NewValue = r.RawValue });
        }
        foreach (var s in results.Values.Select(r => r.Sample!).DistinctBy(s => s.Id)) RefreshStatus(s.Id);
        db.SaveChanges();
        return list.Select(e => results[e.ResultId]).ToList();
    }

    public TestResult UpdateResult(int resultId, ResultUpdate update, CurrentUser user)
    {
        var result = db.Results.Include(r => r.TestDef).Include(r => r.Sample).FirstOrDefault(r => r.Id == resultId)
                     ?? throw new NotFoundException("Result not found.");
        if (result.Sample!.Status == SampleStatus.Void) throw new ValidationException("The sample is void.");
        if (result.ReviewState == ReviewState.Pending)
            return EnterResults([new ResultEntry(resultId, update.RawValue, OrganismText: update.OrganismText)], user)[0];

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

        var now = DateTime.Now;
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
        var results = db.Results.Include(r => r.Sample)
            .Where(r => ids.Contains(r.Id) && r.ReviewState == ReviewState.Entered && r.Sample!.Status != SampleStatus.Void).ToList();
        var now = DateTime.Now;
        foreach (var r in results)
        {
            r.ReviewState = ReviewState.Reviewed;
            r.ReviewedBy = user.Username;
            r.ReviewedAt = now;
            r.History.Add(new ResultHistory { At = now, By = user.Username, Action = "Reviewed" });
        }
        foreach (var sampleId in results.Select(r => r.SampleId).Distinct()) RefreshStatus(sampleId);
        db.SaveChanges();
        return results.Count;
    }

    // ------------------------------------------------------------------ sample details / void

    public Sample UpdateDetails(int sampleId, SampleDetailsUpdate u, CurrentUser user)
    {
        var s = db.Samples.Include(x => x.Item).Include(x => x.Location).FirstOrDefault(x => x.Id == sampleId)
                ?? throw new NotFoundException("Sample not found.");
        if (s.Status == SampleStatus.Void) throw new ValidationException("The sample is void.");
        var ownFresh = s.Status == SampleStatus.Received && string.Equals(s.CreatedBy, user.Username, StringComparison.OrdinalIgnoreCase);
        if (!user.IsSupervisor && !ownFresh)
            throw new ForbiddenException("Only a supervisor can change a sample once results are entered, or one received by someone else.");
        if (u.SampledAt == default) throw new ValidationException("Sample date is required.");
        if (u.SampledAt > DateTime.Now.AddDays(1)) throw new ValidationException("Sample date cannot be in the future.");

        var changes = new List<string>();
        void Set<TV>(string name, TV oldV, TV newV, Action<TV> apply)
        {
            if (EqualityComparer<TV>.Default.Equals(oldV, newV)) return;
            changes.Add($"{name}: {Show(oldV)} → {Show(newV)}");
            apply(newV);
        }
        Set("Sampled at", s.SampledAt, u.SampledAt, v => s.SampledAt = v);
        Set("Batch / lot", s.BatchLot, T(u.BatchLot), v => s.BatchLot = v);
        Set("Control no.", s.ControlNumber, T(u.ControlNumber), v => s.ControlNumber = v);
        Set("Cause of testing", s.CauseOfTesting, T(u.CauseOfTesting), v => s.CauseOfTesting = v);
        Set("Production stage", s.ProductionStage, T(u.ProductionStage), v => s.ProductionStage = v);
        Set("Sampled by", s.SampledBy, T(u.SampledBy), v => s.SampledBy = v);
        Set("Quantity", s.Quantity, T(u.Quantity), v => s.Quantity = v);
        Set("Mfg date", s.MfgDate, u.MfgDate, v => s.MfgDate = v);
        Set("Exp date", s.ExpDate, u.ExpDate, v => s.ExpDate = v);
        Set("Supplier", s.Supplier, T(u.Supplier), v => s.Supplier = v);
        Set("Position", s.SamplingPosition, T(u.SamplingPosition), v => s.SamplingPosition = v);
        Set("Sample type", s.SampleType, T(u.SampleType), v => s.SampleType = v);
        Set("Cleaning date", s.CleaningDate, u.CleaningDate, v => s.CleaningDate = v);
        Set("Previous product", s.PreviousProduct, T(u.PreviousProduct), v => s.PreviousProduct = v);
        Set("Previous batch", s.PreviousBatch, T(u.PreviousBatch), v => s.PreviousBatch = v);
        Set("Cleaning techniques", s.CleaningTechniques, T(u.CleaningTechniques), v => s.CleaningTechniques = v);
        Set("Comments", s.Comments, T(u.Comments), v => s.Comments = v);
        ValidateDetails(s);
        if (changes.Count == 0) return s;
        var reason = T(u.Reason);
        if (s.Status != SampleStatus.Received && reason.Length == 0)
            throw new ValidationException("A reason is required to change a sample that already has results.");
        s.Events.Add(new SampleEvent
        {
            At = DateTime.Now, By = user.Username, Action = "Details changed",
            Details = string.Join("; ", changes) + (reason.Length > 0 ? $" (reason: {reason})" : ""),
        });
        db.SaveChanges();
        return s;
    }

    public Sample Void(int sampleId, string? reason, CurrentUser user)
    {
        if (!user.IsSupervisor) throw new ForbiddenException("Only supervisors can void samples.");
        var s = db.Samples.Find(sampleId) ?? throw new NotFoundException("Sample not found.");
        if (s.Status == SampleStatus.Void) throw new ValidationException("The sample is already void.");
        var why = T(reason);
        if (why.Length == 0) throw new ValidationException("A reason is required to void a sample.");
        s.Status = SampleStatus.Void;
        s.VoidReason = why;
        s.Events.Add(new SampleEvent { At = DateTime.Now, By = user.Username, Action = "Voided", Details = why });
        db.SaveChanges();
        return s;
    }

    /// <summary>Received → InTesting → ResultsComplete → Reviewed, from the sample's results. Void is final.</summary>
    public static SampleStatus ComputeStatus(SampleStatus current, IReadOnlyCollection<ReviewState> results)
    {
        if (current == SampleStatus.Void) return current;
        if (results.Count == 0 || results.All(r => r == ReviewState.Pending)) return SampleStatus.Received;
        if (results.Any(r => r == ReviewState.Pending)) return SampleStatus.InTesting;
        return results.All(r => r == ReviewState.Reviewed) ? SampleStatus.Reviewed : SampleStatus.ResultsComplete;
    }

    private void RefreshStatus(int sampleId)
    {
        // Tracked results are returned as the same (already modified) instances.
        var sample = db.Samples.Include(s => s.Results).First(s => s.Id == sampleId);
        sample.Status = ComputeStatus(sample.Status, sample.Results.Select(r => r.ReviewState).ToList());
    }

    // ------------------------------------------------------------------ helpers

    private static string T(string? s) => s?.Trim() ?? "";

    private static string Show<TV>(TV v) => v switch
    {
        null => "–",
        string str when str.Length == 0 => "–",
        DateTime dt => dt.TimeOfDay == TimeSpan.Zero ? dt.ToString("yyyy-MM-dd") : dt.ToString("yyyy-MM-dd HH:mm"),
        _ => v.ToString()!,
    };

    private Sample BuildSample(SampleCategory category, int? itemId, int? locationId, DateTime sampledAt, CurrentUser user)
    {
        var sample = new Sample { Category = category, SampledAt = sampledAt, CreatedBy = user.Username, CreatedAt = DateTime.Now };
        if (sampledAt == default) throw new ValidationException("Sample date is required.");
        if (sampledAt > DateTime.Now.AddDays(1)) throw new ValidationException("Sample date cannot be in the future.");
        if (Categories.UsesItem(category))
        {
            sample.Item = db.Items.FirstOrDefault(i => i.Id == itemId && i.Category == category && i.IsActive)
                          ?? throw new ValidationException("Choose a valid product / material.");
            sample.ItemId = sample.Item.Id;
        }
        else
        {
            sample.Location = db.Locations.FirstOrDefault(l => l.Id == locationId && l.Category == category && l.IsActive)
                              ?? throw new ValidationException("Choose a valid location.");
            sample.LocationId = sample.Location.Id;
        }
        return sample;
    }

    /// <summary>Copies the limits in force now onto the result, so later limit changes do not rewrite history.</summary>
    private void SnapshotLimits(TestResult result)
    {
        var sample = result.Sample!;
        var limit = db.Limits
            .Where(l => l.IsActive && l.TestDefId == result.TestDefId)
            .Where(l => sample.ItemId != null ? l.ItemId == sample.ItemId : l.LocationId == sample.LocationId)
            .AsEnumerable()
            .OrderByDescending(l => l.SampleType == sample.SampleType)
            .FirstOrDefault();
        result.AlertLimit = limit?.Alert ?? "";
        result.ActionLimit = limit?.Action ?? "";
        result.SpecLimit = limit?.Spec ?? "";
        result.Unit = !string.IsNullOrEmpty(limit?.Unit) ? limit!.Unit : result.TestDef!.Unit;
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

    private void AssignSampleNo(Sample sample, List<Sample> pending)
    {
        var prefix = $"{Categories.Prefix(sample.Category)}-{sample.CreatedAt.Year}-";
        var existing = db.Samples.Where(s => s.SampleNo.StartsWith(prefix)).Select(s => s.SampleNo).ToList();
        existing.AddRange(pending.Select(p => p.SampleNo).Where(n => n.StartsWith(prefix)));
        var max = existing.Select(n => int.TryParse(n[prefix.Length..], out var v) ? v : 0).DefaultIfEmpty(0).Max();
        sample.SampleNo = $"{prefix}{max + 1:D5}";
    }
}
