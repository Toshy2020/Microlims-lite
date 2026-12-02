using Microsoft.EntityFrameworkCore;

namespace MicroLimsLite.Core;

public record ResultFilter(
    string? Q = null,
    SampleCategory? Category = null,
    int? ItemId = null,
    int? LocationId = null,
    string? Group = null,
    int? TestDefId = null,
    DateTime? From = null,
    DateTime? To = null,
    ResultStatus? Status = null,
    bool ExcursionsOnly = false,
    ReviewState? ReviewState = null,
    string? Analyst = null,
    string? Grade = null,
    string? Supplier = null,
    List<int>? ItemIds = null,
    List<int>? LocationIds = null);

public record ResultRow(
    int Id, int SampleId, string SampleNo, SampleCategory Category,
    string Subject, string Group, string Grade, string SubType,
    string BatchLot, string Supplier, string SamplingPosition, string SampleType,
    DateTime SampledAt, DateTime? CleaningDate, DateTime? TestDate, DateTime? ReadDate,
    int TestDefId, string TestCode, string TestName,
    string Result, decimal? NumericValue, bool IsTntc, string Unit, ResultStatus Status,
    string AlertLimit, string ActionLimit, string SpecLimit,
    string Analyst, ReviewState ReviewState, string ReviewedBy, string OrganismText, string Comments,
    int? ItemId, int? LocationId,
    string ControlNumber = "", string CauseOfTesting = "", string ProductionStage = "", string SampledBy = "");

public record Page<T>(List<T> Items, int Total, int PageNo, int PageSize);

public record TrendPoint(DateTime Date, decimal? Value, string Raw, ResultStatus Status, string SampleNo, int ResultId, string Position);
public record TrendStats(int N, decimal? Mean, decimal? Max, int OverAlert, int OverAction, int OutOfSpec, double PctOverAlert, double PctOverAction, int Excursions);
public record TrendSeries(string Key, string Label, List<TrendPoint> Points, string Alert, string Action, string Spec, decimal? AlertValue, decimal? ActionValue, decimal? SpecValue, string Unit, TrendStats Stats);

public record GroupRow(string Key, int N, int WithinLimits, int Alert, int Action, int OutOfSpec, int NoLimits, decimal? Max, decimal? Mean, double PctCompliant);

public static class QueryService
{
    public static readonly ResultStatus[] ExcursionStatuses =
        [ResultStatus.AlertLimitExceeded, ResultStatus.ActionLimitExceeded, ResultStatus.OutOfSpecification];

    public static IQueryable<TestResult> Apply(IQueryable<TestResult> q, ResultFilter f)
    {
        // Only real results: not tests still waiting for a result, not void samples.
        q = q.Where(r => r.ReviewState != Core.ReviewState.Pending && r.Sample!.Status != SampleStatus.Void);
        if (f.Category is { } c) q = q.Where(r => r.Sample!.Category == c);
        if (f.ItemId is { } iid) q = q.Where(r => r.Sample!.ItemId == iid);
        if (f.LocationId is { } lid) q = q.Where(r => r.LocationId == lid);
        if (f.ItemIds is { Count: > 0 } iids) q = q.Where(r => r.Sample!.ItemId != null && iids.Contains(r.Sample.ItemId.Value));
        if (f.LocationIds is { Count: > 0 } lids) q = q.Where(r => r.LocationId != null && lids.Contains(r.LocationId.Value));
        if (!string.IsNullOrWhiteSpace(f.Group)) q = q.Where(r => r.Location!.Group == f.Group);
        if (!string.IsNullOrWhiteSpace(f.Grade)) q = q.Where(r => r.Location!.Grade == f.Grade);
        if (!string.IsNullOrWhiteSpace(f.Supplier)) q = q.Where(r => r.Sample!.Supplier == f.Supplier);
        if (f.TestDefId is { } t) q = q.Where(r => r.TestDefId == t);
        if (f.From is { } from) q = q.Where(r => r.Sample!.SampledAt >= from.Date);
        if (f.To is { } to)
        {
            var end = to.Date.AddDays(1); // inclusive of the whole end day
            q = q.Where(r => r.Sample!.SampledAt < end);
        }
        if (f.Status is { } s) q = q.Where(r => r.Status == s);
        if (f.ExcursionsOnly) q = q.Where(r => ExcursionStatuses.Contains(r.Status));
        if (f.ReviewState is { } rs) q = q.Where(r => r.ReviewState == rs);
        if (!string.IsNullOrWhiteSpace(f.Analyst)) q = q.Where(r => r.Analyst == f.Analyst);
        if (!string.IsNullOrWhiteSpace(f.Q))
        {
            var like = $"%{f.Q.Trim()}%";
            q = q.Where(r =>
                EF.Functions.Like(r.Sample!.SampleNo, like) ||
                EF.Functions.Like(r.Sample.BatchLot, like) ||
                EF.Functions.Like(r.Sample.Supplier, like) ||
                EF.Functions.Like(r.Sample.SamplingPosition, like) ||
                EF.Functions.Like(r.OrganismText, like) ||
                EF.Functions.Like(r.TestDef!.Code, like) ||
                (r.Sample.Item != null && (EF.Functions.Like(r.Sample.Item.Name, like) || EF.Functions.Like(r.Sample.Item.Code, like))) ||
                (r.Location != null && (EF.Functions.Like(r.Location.Name, like) || EF.Functions.Like(r.Location.Group, like) || EF.Functions.Like(r.Location.Description, like))));
        }
        return q;
    }

    public static IQueryable<ResultRow> Project(IQueryable<TestResult> q) => q.Select(r => new ResultRow(
        r.Id, r.SampleId, r.Sample!.SampleNo, r.Sample.Category,
        r.Sample.Item != null ? r.Sample.Item.Name : r.Location != null ? r.Location.Name : "",
        r.Location != null ? r.Location.Group : r.Sample.Item != null ? r.Sample.Item.Code : "",
        r.Location != null ? r.Location.Grade : "",
        r.Location != null ? r.Location.SubType : "",
        r.Sample.BatchLot, r.Sample.Supplier, r.Sample.SamplingPosition, r.SampleType != "" ? r.SampleType : r.Sample.SampleType,
        r.Sample.SampledAt, r.Sample.CleaningDate, r.TestDate, r.ReadDate,
        r.TestDefId, r.TestDef!.Code, r.TestDef.Name,
        r.RawValue, r.NumericValue, r.IsTntc, r.Unit, r.Status,
        r.AlertLimit, r.ActionLimit, r.SpecLimit,
        r.Analyst, r.ReviewState, r.ReviewedBy, r.OrganismText, r.Sample.Comments,
        r.Sample.ItemId, r.LocationId,
        r.Sample.ControlNumber, r.Sample.CauseOfTesting, r.Sample.ProductionStage, r.Sample.SampledBy));

    public static List<ResultRow> Rows(LabDbContext db, ResultFilter f) =>
        Project(Apply(db.Results.AsNoTracking(), f)
            .OrderByDescending(r => r.Sample!.SampledAt).ThenByDescending(r => r.Id)).ToList();

    public static Page<ResultRow> Search(LabDbContext db, ResultFilter f, int page, int pageSize, string? sort, bool desc)
    {
        pageSize = Math.Clamp(pageSize, 1, 500);
        page = Math.Max(page, 1);
        var q = Apply(db.Results.AsNoTracking(), f);
        var total = q.Count();
        q = (sort ?? "").ToLowerInvariant() switch
        {
            "sampleno" => desc ? q.OrderByDescending(r => r.Sample!.SampleNo) : q.OrderBy(r => r.Sample!.SampleNo),
            "subject" => desc
                ? q.OrderByDescending(r => r.Sample!.Item != null ? r.Sample.Item.Name : r.Location!.Name)
                : q.OrderBy(r => r.Sample!.Item != null ? r.Sample.Item.Name : r.Location!.Name),
            "testcode" => desc ? q.OrderByDescending(r => r.TestDef!.Code) : q.OrderBy(r => r.TestDef!.Code),
            "status" => desc ? q.OrderByDescending(r => r.Status) : q.OrderBy(r => r.Status),
            "analyst" => desc ? q.OrderByDescending(r => r.Analyst) : q.OrderBy(r => r.Analyst),
            "category" => desc ? q.OrderByDescending(r => r.Sample!.Category) : q.OrderBy(r => r.Sample!.Category),
            _ => desc || string.IsNullOrEmpty(sort)
                ? q.OrderByDescending(r => r.Sample!.SampledAt).ThenByDescending(r => r.Id)
                : q.OrderBy(r => r.Sample!.SampledAt).ThenBy(r => r.Id),
        };
        var items = Project(q.Skip((page - 1) * pageSize).Take(pageSize)).ToList();
        return new Page<ResultRow>(items, total, page, pageSize);
    }

    /// <summary>Value used on charts and in statistics: &lt;n = 0, TNTC = excluded (null).</summary>
    public static decimal? ChartValue(ResultRow r) => r.IsTntc ? null : r.NumericValue;

    public static TrendStats Stats(IReadOnlyCollection<ResultRow> rows)
    {
        var values = rows.Select(ChartValue).Where(v => v.HasValue).Select(v => v!.Value).ToList();
        int n = rows.Count;
        int alert = rows.Count(r => r.Status == ResultStatus.AlertLimitExceeded);
        int action = rows.Count(r => r.Status == ResultStatus.ActionLimitExceeded);
        int oos = rows.Count(r => r.Status == ResultStatus.OutOfSpecification);
        double Pct(int x) => n == 0 ? 0 : Math.Round(100.0 * x / n, 1);
        return new TrendStats(n,
            values.Count > 0 ? Math.Round(values.Average(), 2) : null,
            values.Count > 0 ? values.Max() : null,
            alert + action + oos, action + oos, oos,
            Pct(alert + action + oos), Pct(action + oos), alert + action + oos);
    }

    public static List<TrendSeries> Trends(LabDbContext db, ResultFilter f)
    {
        if (f.TestDefId is null) throw new ValidationException("Choose a test to trend.");
        var rows = Rows(db, f).OrderBy(r => r.SampledAt).ThenBy(r => r.Id).ToList();
        return rows
            .GroupBy(r => r.ItemId is { } i ? $"item:{i}" : $"loc:{r.LocationId}|{r.SamplingPosition}|{r.SampleType}")
            .Select(g =>
            {
                var list = g.ToList();
                var latest = list[^1];
                var label = latest.ItemId != null || string.IsNullOrEmpty(latest.Group) || latest.Group == latest.Subject
                    ? latest.Subject : $"{latest.Group} / {latest.Subject}";
                if (!string.IsNullOrEmpty(latest.SamplingPosition)) label += $" · {latest.SamplingPosition}";
                return new TrendSeries(g.Key, label,
                    list.Select(r => new TrendPoint(r.SampledAt, ChartValue(r), r.Result, r.Status, r.SampleNo, r.Id, r.SamplingPosition)).ToList(),
                    latest.AlertLimit, latest.ActionLimit, latest.SpecLimit,
                    SpecLimitParser.Parse(latest.AlertLimit).Max, SpecLimitParser.Parse(latest.ActionLimit).Max, SpecLimitParser.Parse(latest.SpecLimit).Max,
                    latest.Unit, Stats(list));
            })
            .OrderBy(s => s.Label).ToList();
    }

    public static readonly string[] GroupByKeys =
        ["month", "week", "category", "group", "subject", "grade", "test", "status", "analyst", "supplier", "position", "cause", "stage"];

    public static string GroupKey(ResultRow r, string groupBy) => groupBy switch
    {
        "month" => r.SampledAt.ToString("yyyy-MM"),
        "week" => $"{System.Globalization.ISOWeek.GetYear(r.SampledAt)}-W{System.Globalization.ISOWeek.GetWeekOfYear(r.SampledAt):D2}",
        "category" => r.Category.ToString(),
        "group" => r.Group,
        "subject" => string.IsNullOrEmpty(r.Group) || r.ItemId != null ? r.Subject : $"{r.Group} / {r.Subject}",
        "grade" => string.IsNullOrEmpty(r.Grade) ? "(none)" : r.Grade,
        "test" => r.TestCode,
        "status" => r.Status.ToString(),
        "analyst" => r.Analyst,
        "supplier" => string.IsNullOrEmpty(r.Supplier) ? "(none)" : r.Supplier,
        "cause" => string.IsNullOrEmpty(r.CauseOfTesting) ? "(none)" : r.CauseOfTesting,
        "stage" => string.IsNullOrEmpty(r.ProductionStage) ? "(none)" : r.ProductionStage,
        "position" => string.IsNullOrEmpty(r.SamplingPosition) ? "(none)" : r.SamplingPosition,
        _ => throw new ValidationException($"Unknown grouping '{groupBy}'."),
    };

    public static List<GroupRow> Group(IEnumerable<ResultRow> rows, string groupBy) =>
        rows.GroupBy(r => GroupKey(r, groupBy))
            .Select(g =>
            {
                var list = g.ToList();
                var values = list.Select(ChartValue).Where(v => v.HasValue).Select(v => v!.Value).ToList();
                int within = list.Count(r => r.Status == ResultStatus.WithinLimits);
                int noLimits = list.Count(r => r.Status == ResultStatus.LimitsNotConfigured);
                int judged = list.Count - noLimits;
                return new GroupRow(g.Key, list.Count, within,
                    list.Count(r => r.Status == ResultStatus.AlertLimitExceeded),
                    list.Count(r => r.Status == ResultStatus.ActionLimitExceeded),
                    list.Count(r => r.Status == ResultStatus.OutOfSpecification),
                    noLimits,
                    values.Count > 0 ? values.Max() : null,
                    values.Count > 0 ? Math.Round(values.Average(), 2) : null,
                    judged == 0 ? 0 : Math.Round(100.0 * within / judged, 1));
            })
            .OrderBy(g => g.Key).ToList();
}

public record SampleFilter(
    List<SampleCategory>? Categories = null,
    SampleStatus? Status = null,
    bool OpenOnly = false,
    string? Q = null,
    string? Group = null,
    DateTime? From = null,
    DateTime? To = null);

public record SampleRow(
    int Id, string SampleNo, SampleCategory Category, string Subject, string Group, string Grade,
    string BatchLot, string ControlNumber, string CauseOfTesting, string SamplingPosition, string SampleType,
    DateTime SampledAt, DateTime ReceivedAt, string ReceivedBy, SampleStatus Status,
    int Tests, int Entered, int Reviewed, int Excursions, string TestCodes, int Locations = 0);

public record PendingRow(
    int ResultId, int SampleId, string SampleNo, SampleCategory Category, string Subject, string Group, string Grade,
    string SamplingPosition, string SampleType, DateTime SampledAt, int TestDefId, string TestCode, ResultKind Kind,
    string Unit, string Alert, string Action, string Spec, int? LocationId = null, string Description = "", int? SamplingPoints = null);

public static class RegisterQueries
{
    public static IQueryable<Sample> Apply(IQueryable<Sample> q, SampleFilter f)
    {
        if (f.Categories is { Count: > 0 } cats) q = q.Where(s => cats.Contains(s.Category));
        if (f.Status is { } st) q = q.Where(s => s.Status == st);
        if (f.OpenOnly) q = q.Where(s => s.Status == SampleStatus.NeedsPreparation || s.Status == SampleStatus.Received || s.Status == SampleStatus.InTesting);
        if (!string.IsNullOrWhiteSpace(f.Group)) q = q.Where(s => (s.GroupRef != null && s.GroupRef.Name == f.Group) || (s.Location != null && s.Location.Group == f.Group));
        if (f.From is { } from) q = q.Where(s => s.CreatedAt >= from.Date);
        if (f.To is { } to) { var end = to.Date.AddDays(1); q = q.Where(s => s.CreatedAt < end); }
        if (!string.IsNullOrWhiteSpace(f.Q))
        {
            var like = $"%{f.Q.Trim()}%";
            q = q.Where(s =>
                EF.Functions.Like(s.SampleNo, like) || EF.Functions.Like(s.BatchLot, like) || EF.Functions.Like(s.ControlNumber, like) ||
                EF.Functions.Like(s.SamplingPosition, like) || EF.Functions.Like(s.CauseOfTesting, like) ||
                (s.Item != null && (EF.Functions.Like(s.Item.Name, like) || EF.Functions.Like(s.Item.Code, like))) ||
                (s.GroupRef != null && EF.Functions.Like(s.GroupRef.Name, like)) ||
                s.Results.Any(r => r.Location != null && (EF.Functions.Like(r.Location.Name, like) || EF.Functions.Like(r.Location.Description, like))));
        }
        return q;
    }

    public static Page<SampleRow> Register(LabDbContext db, SampleFilter f, int page, int pageSize)
    {
        pageSize = Math.Clamp(pageSize, 1, 500);
        page = Math.Max(page, 1);
        var q = Apply(db.Samples.AsNoTracking(), f);
        var total = q.Count();
        var rows = q.OrderByDescending(s => s.CreatedAt).ThenByDescending(s => s.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(s => new
            {
                s.Id, s.SampleNo, s.Category,
                Subject = s.Item != null ? s.Item.Name : s.GroupRef != null ? s.GroupRef.Name : "",
                Group = s.Item != null ? s.Item.Code : "",
                Grade = s.GroupRef != null ? s.GroupRef.Grade : "",
                s.BatchLot, s.ControlNumber, s.CauseOfTesting, s.SamplingPosition, s.SampleType,
                s.SampledAt, s.CreatedAt, s.CreatedBy, s.Status,
                Results = s.Results.Select(r => new { r.ReviewState, r.Status, r.TestDef!.Code, r.LocationId }).ToList(),
            })
            .ToList()
            .Select(s => new SampleRow(s.Id, s.SampleNo, s.Category, s.Subject, s.Group, s.Grade, s.BatchLot, s.ControlNumber,
                s.CauseOfTesting, s.SamplingPosition, s.SampleType, s.SampledAt, s.CreatedAt, s.CreatedBy, s.Status,
                s.Results.Count,
                s.Results.Count(r => r.ReviewState != ReviewState.Pending),
                s.Results.Count(r => r.ReviewState == ReviewState.Reviewed),
                s.Results.Count(r => r.ReviewState != ReviewState.Pending && QueryService.ExcursionStatuses.Contains(r.Status)),
                string.Join(", ", s.Results.Select(r => r.Code).Distinct()),
                s.Results.Where(r => r.LocationId != null).Select(r => r.LocationId).Distinct().Count()))
            .ToList();
        return new Page<SampleRow>(rows, total, page, pageSize);
    }

    public static Dictionary<SampleStatus, int> StatusCounts(LabDbContext db, SampleFilter f) =>
        Apply(db.Samples.AsNoTracking(), f with { Status = null, OpenOnly = false })
            .GroupBy(s => s.Status).Select(g => new { g.Key, N = g.Count() }).ToList()
            .ToDictionary(x => x.Key, x => x.N);

    /// <summary>Tests waiting for a result, with the limits that would apply now (for the entry grid).</summary>
    public static List<PendingRow> Pending(LabDbContext db, SampleFilter f)
    {
        var samples = Apply(db.Samples.AsNoTracking(), f with { Status = null }).Where(s => s.Status != SampleStatus.Void);
        var rows = db.Results.AsNoTracking()
            .Where(r => r.ReviewState == ReviewState.Pending && samples.Any(s => s.Id == r.SampleId))
            .Select(r => new
            {
                r.Id, r.SampleId, r.Sample!.SampleNo, r.Sample.Category, r.Sample.ItemId, r.LocationId, r.LimitConfigId,
                Subject = r.Sample.Item != null ? r.Sample.Item.Name : r.Location != null ? r.Location.Name : "",
                Group = r.Location != null ? r.Location.Group : r.Sample.Item != null ? r.Sample.Item.Code : "",
                Grade = r.Location != null ? r.Location.Grade : "",
                Description = r.Location != null ? r.Location.Description : "",
                r.Sample.SamplingPosition, SampleType = r.SampleType != "" ? r.SampleType : r.Sample.SampleType, r.Sample.SampledAt,
                r.TestDefId, r.TestDef!.Code, r.TestDef.Kind, r.TestDef.Unit,
            })
            // Test first, so a column of the same test can be typed straight down.
            .OrderBy(r => r.Kind).ThenBy(r => r.Code).ThenBy(r => r.SampleNo).ThenBy(r => r.Group).ThenBy(r => r.Subject).ThenBy(r => r.SamplingPosition)
            .Take(2000)
            .ToList();
        var configIds = rows.Where(r => r.LimitConfigId != null).Select(r => r.LimitConfigId).Distinct().ToList();
        var itemIds = rows.Where(r => r.ItemId != null).Select(r => r.ItemId).Distinct().ToList();
        var locIds = rows.Where(r => r.LocationId != null).Select(r => r.LocationId).Distinct().ToList();
        var limits = db.Limits.AsNoTracking()
            .Where(l => configIds.Contains(l.Id) || (l.IsActive && (itemIds.Contains(l.ItemId) || locIds.Contains(l.LocationId)))).ToList();
        return rows.Select(r =>
        {
            var l = r.LimitConfigId is { } cid ? limits.FirstOrDefault(x => x.Id == cid)
                : limits.Where(x => x.TestDefId == r.TestDefId && (r.ItemId != null ? x.ItemId == r.ItemId : x.LocationId == r.LocationId))
                    .OrderByDescending(x => x.SampleType == r.SampleType).FirstOrDefault();
            var unit = !string.IsNullOrEmpty(l?.Unit) ? l!.Unit
                : ResultService.DefaultUnit(r.Category, r.SampleType, new TestDef { Kind = r.Kind, Unit = r.Unit });
            return new PendingRow(r.Id, r.SampleId, r.SampleNo, r.Category, r.Subject, r.Group, r.Grade, r.SamplingPosition, r.SampleType,
                r.SampledAt, r.TestDefId, r.Code, r.Kind, unit, l?.Alert ?? "", l?.Action ?? "", l?.Spec ?? "", r.LocationId, r.Description, l?.SamplingPoints);
        }).ToList();
    }
}
