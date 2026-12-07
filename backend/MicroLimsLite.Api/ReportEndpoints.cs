using System.Security.Claims;
using System.Text.Json;
using ClosedXML.Excel;
using Microsoft.EntityFrameworkCore;
using MicroLimsLite.Core;

namespace MicroLimsLite.Api;

public record SearchRequest(ResultFilter? Filter, int Page = 1, int PageSize = 50, string? Sort = null, bool Desc = true);
public record ReportDefinition(ResultFilter? Filter, string? GroupBy, List<string>? Columns, bool Chart = false);
public record RunReportRequest(ReportDefinition Definition, string? Title);
public record SavedReportRequest(string Name, ReportDefinition Definition);
public record ExportColumn(string Key, string Header);
public record ExportRequest(string Title, string? Subtitle, List<ExportColumn> Columns, List<Dictionary<string, JsonElement>> Rows);
public record StarterReport(string Key, string Name, string Description, ReportDefinition Definition);

public static class ReportEndpoints
{
    public static readonly (string Key, string Header, Func<ResultRow, object?> Get)[] RowColumns =
    [
        ("sampleNo", "Sample ID", r => r.SampleNo),
        ("category", "Category", r => Label(r.Category)),
        ("sampledAt", "Sampled", r => r.SampledAt),
        ("subject", "Item / Location", r => r.Subject),
        ("group", "Group / Machine / Code", r => r.Group),
        ("grade", "Grade", r => r.Grade),
        ("subType", "Swab/Rinse", r => r.SubType),
        ("samplingPosition", "Position", r => r.SamplingPosition),
        ("sampleType", "Sample type", r => r.SampleType),
        ("batchLot", "Batch / Lot", r => r.BatchLot),
        ("controlNumber", "Control no.", r => r.ControlNumber),
        ("causeOfTesting", "Cause of testing", r => r.CauseOfTesting),
        ("productionStage", "Production stage", r => r.ProductionStage),
        ("sampledBy", "Sampled by", r => r.SampledBy),
        ("supplier", "Supplier", r => r.Supplier),
        ("cleaningDate", "Cleaning date", r => r.CleaningDate),
        ("testCode", "Test", r => r.TestCode),
        ("testName", "Test name", r => r.TestName),
        ("result", "Result", r => r.Result),
        ("unit", "Unit", r => r.Unit),
        ("alertLimit", "Alert", r => r.AlertLimit),
        ("actionLimit", "Action", r => r.ActionLimit),
        ("specLimit", "Spec", r => r.SpecLimit),
        ("status", "Flag", r => StatusLabel(r.Status)),
        ("organismText", "Organism", r => r.OrganismText),
        ("testDate", "Test date", r => r.TestDate),
        ("readDate", "Read date", r => r.ReadDate),
        ("analyst", "Analyst", r => r.Analyst),
        ("reviewState", "Review", r => r.ReviewState.ToString()),
        ("reviewedBy", "Reviewed by", r => r.ReviewedBy),
        ("comments", "Comments", r => r.Comments),
    ];

    public static readonly string[] DefaultColumns =
        ["sampleNo", "sampledAt", "category", "subject", "group", "batchLot", "testCode", "result", "unit", "alertLimit", "actionLimit", "specLimit", "status", "analyst", "reviewState"];

    public static string Label(SampleCategory c) => c switch
    {
        SampleCategory.FinishedProduct => "Finished Product",
        SampleCategory.RawMaterial => "Raw Material",
        SampleCategory.EnvironmentalMonitoring => "EM",
        SampleCategory.AfterCleaning => "After Cleaning",
        SampleCategory.PackagingMaterial => "Packaging Material",
        _ => c.ToString(),
    };

    public static string StatusLabel(ResultStatus s) => s switch
    {
        ResultStatus.WithinLimits => "Within limits",
        ResultStatus.AlertLimitExceeded => "Alert",
        ResultStatus.ActionLimitExceeded => "Action",
        ResultStatus.OutOfSpecification => "Out of spec",
        ResultStatus.LimitsNotConfigured => "No limits",
        _ => s.ToString(),
    };

    public static readonly StarterReport[] Starters =
    [
        new("em-monthly", "Monthly EM summary by room", "EM results grouped by room with excursions and % compliance.",
            new(new ResultFilter(Category: SampleCategory.EnvironmentalMonitoring), "subject", null, true)),
        new("em-grade", "EM summary by grade", "EM results grouped by cleanroom grade.",
            new(new ResultFilter(Category: SampleCategory.EnvironmentalMonitoring), "grade", null)),
        new("water-points", "Water results per point", "Water results grouped by sampling point.",
            new(new ResultFilter(Category: SampleCategory.Water), "subject", null, true)),
        new("after-cleaning", "After-cleaning results by machine", "Swab / rinse results grouped by machine.",
            new(new ResultFilter(Category: SampleCategory.AfterCleaning), "group", null)),
        new("excursions", "Excursion list", "Every Alert, Action and Out-of-spec result.",
            new(new ResultFilter(ExcursionsOnly: true), null,
                ["sampleNo", "sampledAt", "category", "subject", "group", "testCode", "result", "unit", "alertLimit", "actionLimit", "specLimit", "status", "organismText", "analyst"])),
        new("product-batches", "Finished product batch results", "All finished product results by batch.",
            new(new ResultFilter(Category: SampleCategory.FinishedProduct), null,
                ["sampleNo", "sampledAt", "subject", "group", "batchLot", "testCode", "result", "unit", "specLimit", "status", "analyst", "reviewState"])),
        new("rm-supplier", "Raw material results by supplier", "Raw material results grouped by supplier.",
            new(new ResultFilter(Category: SampleCategory.RawMaterial), "supplier", null)),
        new("pending-review", "Pending review", "Results not yet reviewed by a supervisor.",
            new(new ResultFilter(ReviewState: ReviewState.Entered), null, null)),
    ];

    public static void MapReportEndpoints(this WebApplication app)
    {
        var api = app.MapGroup("/api").RequireAuthorization();

        api.MapPost("/results/search", (SearchRequest req, LabDbContext db) =>
            QueryService.Search(db, req.Filter ?? new(), req.Page, req.PageSize, req.Sort, req.Desc));

        api.MapPost("/trends", (ResultFilter filter, LabDbContext db) => QueryService.Trends(db, filter));

        api.MapGet("/reports/columns", () => RowColumns.Select(c => new { c.Key, c.Header }));
        api.MapGet("/reports/starters", () => Starters);

        api.MapPost("/reports/run", (ReportDefinition def, LabDbContext db) =>
        {
            var rows = QueryService.Rows(db, def.Filter ?? new());
            if (!string.IsNullOrEmpty(def.GroupBy))
                return Results.Ok(new { groups = QueryService.Group(rows, def.GroupBy), total = rows.Count });
            return Results.Ok(new { rows = rows.Take(5000), total = rows.Count, truncated = rows.Count > 5000 });
        });

        api.MapPost("/reports/export", (RunReportRequest req, LabDbContext db, ClaimsPrincipal p) =>
        {
            var def = req.Definition;
            var rows = QueryService.Rows(db, def.Filter ?? new());
            var title = string.IsNullOrWhiteSpace(req.Title) ? "MicroLIMS Lite report" : req.Title.Trim();
            using var wb = new XLWorkbook();
            var subtitle = $"{DescribeFilter(def.Filter)} · generated by {p.Identity!.Name} on {DateTime.Now:yyyy-MM-dd HH:mm}";
            if (!string.IsNullOrEmpty(def.GroupBy))
            {
                var groups = QueryService.Group(rows, def.GroupBy);
                Excel.AddSheet(wb, "Summary", title, subtitle,
                    ["Group", "Results", "Within limits", "Alert", "Action", "Out of spec", "No limits", "Max", "Mean", "% compliant"],
                    groups.Select(g => new object?[] { g.Key, g.N, g.WithinLimits, g.Alert, g.Action, g.OutOfSpec, g.NoLimits, g.Max, g.Mean, g.PctCompliant }));
            }
            var cols = SelectColumns(def.Columns);
            Excel.AddSheet(wb, "Results", title, subtitle, cols.Select(c => c.Header).ToArray(),
                rows.Select(r => cols.Select(c => c.Get(r)).ToArray()));
            return Excel.File(wb, title);
        });

        api.MapGet("/reports/saved", (LabDbContext db) =>
            db.SavedReports.OrderBy(r => r.Name).ToList().Select(r => new
            {
                r.Id, r.Name, r.CreatedBy, r.CreatedAt,
                definition = JsonSerializer.Deserialize<JsonElement>(r.DefinitionJson),
            }));

        api.MapPost("/reports/saved", (SavedReportRequest req, LabDbContext db, ClaimsPrincipal p, HttpContext ctx) =>
        {
            if (string.IsNullOrWhiteSpace(req.Name)) throw new ValidationException("Give the report a name.");
            var json = ctx.RequestServices.GetRequiredService<Microsoft.Extensions.Options.IOptions<Microsoft.AspNetCore.Http.Json.JsonOptions>>().Value.SerializerOptions;
            var existing = db.SavedReports.FirstOrDefault(r => r.Name == req.Name.Trim());
            var report = existing ?? new SavedReport { Name = req.Name.Trim(), CreatedBy = p.Identity!.Name!, CreatedAt = DateTime.Now };
            report.DefinitionJson = JsonSerializer.Serialize(req.Definition, json);
            if (existing is null) db.SavedReports.Add(report);
            db.SaveChanges();
            return Results.Ok(new { report.Id, report.Name });
        });

        api.MapDelete("/reports/saved/{id:int}", (int id, LabDbContext db, ClaimsPrincipal p) =>
        {
            var r = db.SavedReports.Find(id) ?? throw new NotFoundException("Report not found.");
            if (r.CreatedBy != p.Identity!.Name && !p.Current().IsSupervisor)
                throw new ForbiddenException("Only the creator or a supervisor can delete this report.");
            db.SavedReports.Remove(r);
            db.SaveChanges();
            return Results.NoContent();
        });

        api.MapPost("/export/xlsx", (ExportRequest req) =>
        {
            using var wb = new XLWorkbook();
            Excel.AddSheet(wb, "Data", req.Title, req.Subtitle ?? $"Generated {DateTime.Now:yyyy-MM-dd HH:mm}",
                req.Columns.Select(c => c.Header).ToArray(),
                req.Rows.Select(r => req.Columns.Select(c => r.TryGetValue(c.Key, out var v) ? Excel.FromJson(v) : null).ToArray()));
            return Excel.File(wb, req.Title);
        });

        api.MapGet("/export/all", (LabDbContext db) =>
        {
            using var wb = new XLWorkbook();
            var rows = QueryService.Rows(db, new ResultFilter());
            var sub = $"Full export {DateTime.Now:yyyy-MM-dd HH:mm}";
            Excel.AddSheet(wb, "Results", "All results", sub, RowColumns.Select(c => c.Header).ToArray(),
                rows.Select(r => RowColumns.Select(c => c.Get(r)).ToArray()));
            Excel.AddSheet(wb, "Samples", "All samples (including waiting and void)", sub,
                ["Sample ID", "Category", "Item / Location", "Group", "Batch / Lot", "Control no.", "Cause of testing", "Production stage", "Sampled by", "Sampling method",
                 "Quantity", "Sampled", "Received", "Received by", "Status", "Void reason"],
                db.Samples.AsNoTracking().Include(s => s.Item).Include(s => s.Location).Include(s => s.GroupRef).OrderBy(s => s.Id).ToList()
                    .Select(s => new object?[] { s.SampleNo, Label(s.Category), s.Item?.Name ?? s.GroupRef?.Name ?? s.Location?.Name, s.Item?.Code ?? "",
                        s.BatchLot, s.ControlNumber, s.CauseOfTesting, s.ProductionStage, s.SampledBy, s.SamplingMethod, s.Quantity, s.SampledAt, s.CreatedAt, s.CreatedBy,
                        s.Status.ToString(), s.VoidReason }));
            Excel.AddSheet(wb, "Items", "Products & materials", sub, ["Id", "Category", "Name", "Code", "SOP/STM", "Supplier", "Min. sample qty", "Unit", "Active"],
                db.Items.AsNoTracking().ToList().Select(i => new object?[] { i.Id, Label(i.Category), i.Name, i.Code, i.SopNumber, i.Supplier, i.MinSampleQuantity, i.MinSampleQuantityUnit, i.IsActive }));
            Excel.AddSheet(wb, "Dropdown lists", "Dropdown lists", sub, ["List", "Name", "Order", "Active"],
                db.Lookups.AsNoTracking().OrderBy(l => l.ListKey).ThenBy(l => l.SortOrder).ToList()
                    .Select(l => new object?[] { l.ListKey, l.Name, l.SortOrder, l.IsActive }));
            Excel.AddSheet(wb, "Locations", "Water points, EM rooms, machine parts", sub, ["Id", "Category", "System / department / machine", "Name", "Description", "Kind", "Swab/Rinse", "Grade", "Active"],
                db.Locations.AsNoTracking().ToList().Select(l => new object?[] { l.Id, Label(l.Category), l.Group, l.Name, l.Description, l.Kind, l.SubType, l.Grade, l.IsActive }));
            Excel.AddSheet(wb, "Limits", "Limits", sub, ["Id", "Test", "Item", "Location", "Sample type", "Alert", "Action", "Spec", "Unit", "Active"],
                db.Limits.AsNoTracking().Include(l => l.TestDef).Include(l => l.Item).Include(l => l.Location).ToList()
                    .Select(l => new object?[] { l.Id, l.TestDef!.Code, l.Item?.Name, l.Location is null ? null : $"{l.Location.Group} / {l.Location.Name}", l.SampleType, l.Alert, l.Action, l.Spec, l.Unit, l.IsActive }));
            Excel.AddSheet(wb, "Tests", "Tests", sub, ["Id", "Code", "Name", "Type", "Unit", "Active"],
                db.Tests.AsNoTracking().ToList().Select(t => new object?[] { t.Id, t.Code, t.Name, t.Kind.ToString(), t.Unit, t.IsActive }));
            Excel.AddSheet(wb, "History", "Change history", sub, ["Result Id", "At", "By", "Action", "Field", "Old", "New", "Reason"],
                db.History.AsNoTracking().OrderBy(h => h.Id).ToList().Select(h => new object?[] { h.TestResultId, h.At, h.By, h.Action, h.Field, h.OldValue, h.NewValue, h.Reason }));
            return Excel.File(wb, "MicroLIMS Lite full export");
        });

        api.MapGet("/backup", (LabDbContext db) =>
        {
            var path = Path.Combine(Path.GetTempPath(), $"microlims-lite-{Guid.NewGuid():N}.db");
            Backup.WriteTo(db, path);
            var bytes = File.ReadAllBytes(path);
            File.Delete(path);
            return Results.File(bytes, "application/octet-stream", $"microlims-lite-backup-{DateTime.Now:yyyyMMdd-HHmm}.db");
        }).RequireAuthorization("Supervisor");

        api.MapGet("/dashboard", (LabDbContext db) =>
        {
            var today = DateTime.Today;
            var weekStart = today.AddDays(-(((int)today.DayOfWeek + 6) % 7));
            var since = today.AddDays(-30);
            var sixMonths = new DateTime(today.Year, today.Month, 1).AddMonths(-5);
            var recent = QueryService.Rows(db, new ResultFilter(From: sixMonths));
            return new
            {
                resultsThisWeek = recent.Count(r => r.SampledAt >= weekStart),
                excursions30d = recent.Count(r => r.SampledAt >= since && QueryService.ExcursionStatuses.Contains(r.Status)),
                pendingReview = db.Results.Count(r => r.ReviewState == ReviewState.Entered && r.Sample!.Status != SampleStatus.Void),
                awaitingResults = db.Samples.Count(s => s.Status == SampleStatus.NeedsPreparation || s.Status == SampleStatus.Received || s.Status == SampleStatus.InTesting),
                pendingTests = db.Results.Count(r => r.ReviewState == ReviewState.Pending && r.Sample!.Status != SampleStatus.Void),
                noLimits30d = recent.Count(r => r.SampledAt >= since && r.Status == ResultStatus.LimitsNotConfigured),
                byMonth = Enumerable.Range(0, 6).Select(i => sixMonths.AddMonths(i)).Select(m => new
                {
                    month = m.ToString("yyyy-MM"),
                    total = recent.Count(r => r.SampledAt.Year == m.Year && r.SampledAt.Month == m.Month),
                    categories = Enum.GetValues<SampleCategory>().ToDictionary(c => c.ToString(), c =>
                        recent.Count(r => r.Category == c && r.SampledAt.Year == m.Year && r.SampledAt.Month == m.Month && QueryService.ExcursionStatuses.Contains(r.Status))),
                }),
                latestExcursions = recent.Where(r => QueryService.ExcursionStatuses.Contains(r.Status)).Take(10),
            };
        });
    }

    private static (string Key, string Header, Func<ResultRow, object?> Get)[] SelectColumns(List<string>? keys)
    {
        var wanted = keys is { Count: > 0 } ? keys : DefaultColumns.ToList();
        return wanted.Select(k => RowColumns.FirstOrDefault(c => c.Key == k)).Where(c => c.Key != null).ToArray();
    }

    public static string DescribeFilter(ResultFilter? f)
    {
        if (f is null) return "All results";
        var parts = new List<string>();
        if (f.Category is { } c) parts.Add(Label(c));
        if (f.From is { } from) parts.Add($"from {from:yyyy-MM-dd}");
        if (f.To is { } to) parts.Add($"to {to:yyyy-MM-dd}");
        if (f.ExcursionsOnly) parts.Add("excursions only");
        if (f.Status is { } s) parts.Add(StatusLabel(s));
        if (f.ReviewState is { } rs) parts.Add(rs.ToString());
        if (!string.IsNullOrWhiteSpace(f.Q)) parts.Add($"matching '{f.Q}'");
        return parts.Count == 0 ? "All results" : string.Join(", ", parts);
    }
}

public static class Excel
{
    public static void AddSheet(XLWorkbook wb, string name, string title, string subtitle, string[] headers, IEnumerable<object?[]> rows)
    {
        var ws = wb.Worksheets.Add(name);
        ws.Cell(1, 1).Value = title;
        ws.Cell(1, 1).Style.Font.Bold = true;
        ws.Cell(1, 1).Style.Font.FontSize = 14;
        ws.Cell(2, 1).Value = subtitle;
        ws.Cell(2, 1).Style.Font.Italic = true;
        for (var i = 0; i < headers.Length; i++)
        {
            var cell = ws.Cell(4, i + 1);
            cell.Value = headers[i];
            cell.Style.Font.Bold = true;
            cell.Style.Fill.BackgroundColor = XLColor.FromHtml("#E3ECF7");
        }
        var r = 5;
        foreach (var row in rows)
        {
            for (var i = 0; i < row.Length; i++)
            {
                var cell = ws.Cell(r, i + 1);
                switch (row[i])
                {
                    case null: break;
                    case DateTime dt:
                        cell.Value = dt;
                        cell.Style.DateFormat.Format = dt.TimeOfDay == TimeSpan.Zero ? "yyyy-mm-dd" : "yyyy-mm-dd hh:mm";
                        break;
                    case decimal m: cell.Value = m; break;
                    case double dbl: cell.Value = dbl; break;
                    case int n: cell.Value = n; break;
                    case bool b: cell.Value = b ? "Yes" : "No"; break;
                    default: cell.Value = row[i]!.ToString(); break;
                }
            }
            r++;
        }
        if (r > 5) ws.Range(4, 1, r - 1, Math.Max(headers.Length, 1)).SetAutoFilter();
        ws.SheetView.FreezeRows(4);
        ws.Columns().AdjustToContents(4, Math.Min(r, 300), 8, 50);
    }

    public static object? FromJson(JsonElement v) => v.ValueKind switch
    {
        JsonValueKind.Number => v.TryGetDecimal(out var d) ? d : v.GetDouble(),
        JsonValueKind.String => DateTime.TryParse(v.GetString(), null, System.Globalization.DateTimeStyles.RoundtripKind, out var dt) && v.GetString()!.Length >= 10 && v.GetString()![4] == '-'
            ? dt : v.GetString(),
        JsonValueKind.True => true,
        JsonValueKind.False => false,
        JsonValueKind.Null or JsonValueKind.Undefined => null,
        _ => v.ToString(),
    };

    public static IResult File(XLWorkbook wb, string title)
    {
        using var ms = new MemoryStream();
        wb.SaveAs(ms);
        var safe = string.Concat(title.Select(ch => Path.GetInvalidFileNameChars().Contains(ch) ? '_' : ch));
        return Results.File(ms.ToArray(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", $"{safe}.xlsx");
    }
}
