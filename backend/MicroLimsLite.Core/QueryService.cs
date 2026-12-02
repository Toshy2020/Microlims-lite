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
    int? ItemId, int? LocationId);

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
        if (f.Category is { } c) q = q.Where(r => r.Sample!.Category == c);
        if (f.ItemId is { } iid) q = q.Where(r => r.Sample!.ItemId == iid);
        if (f.LocationId is { } lid) q = q.Where(r => r.Sample!.LocationId == lid);
        if (f.ItemIds is { Count: > 0 } iids) q = q.Where(r => r.Sample!.ItemId != null && iids.Contains(r.Sample.ItemId.Value));
        if (f.LocationIds is { Count: > 0 } lids) q = q.Where(r => r.Sample!.LocationId != null && lids.Contains(r.Sample.LocationId.Value));
        if (!string.IsNullOrWhiteSpace(f.Group)) q = q.Where(r => r.Sample!.Location!.Group == f.Group);
        if (!string.IsNullOrWhiteSpace(f.Grade)) q = q.Where(r => r.Sample!.Location!.Grade == f.Grade);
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
                (r.Sample.Location != null && (EF.Functions.Like(r.Sample.Location.Name, like) || EF.Functions.Like(r.Sample.Location.Group, like))));
        }
        return q;
    }

    public static IQueryable<ResultRow> Project(IQueryable<TestResult> q) => q.Select(r => new ResultRow(
        r.Id, r.SampleId, r.Sample!.SampleNo, r.Sample.Category,
        r.Sample.Item != null ? r.Sample.Item.Name : r.Sample.Location != null ? r.Sample.Location.Name : "",
        r.Sample.Location != null ? r.Sample.Location.Group : r.Sample.Item != null ? r.Sample.Item.Code : "",
        r.Sample.Location != null ? r.Sample.Location.Grade : "",
        r.Sample.Location != null ? r.Sample.Location.SubType : "",
        r.Sample.BatchLot, r.Sample.Supplier, r.Sample.SamplingPosition, r.Sample.SampleType,
        r.Sample.SampledAt, r.Sample.CleaningDate, r.TestDate, r.ReadDate,
        r.TestDefId, r.TestDef!.Code, r.TestDef.Name,
        r.RawValue, r.NumericValue, r.IsTntc, r.Unit, r.Status,
        r.AlertLimit, r.ActionLimit, r.SpecLimit,
        r.Analyst, r.ReviewState, r.ReviewedBy, r.OrganismText, r.Sample.Comments,
        r.Sample.ItemId, r.Sample.LocationId));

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
                ? q.OrderByDescending(r => r.Sample!.Item != null ? r.Sample.Item.Name : r.Sample.Location!.Name)
                : q.OrderBy(r => r.Sample!.Item != null ? r.Sample.Item.Name : r.Sample.Location!.Name),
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
            .GroupBy(r => r.ItemId is { } i ? $"item:{i}" : $"loc:{r.LocationId}|{r.SamplingPosition}")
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
        ["month", "week", "category", "group", "subject", "grade", "test", "status", "analyst", "supplier", "position"];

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
