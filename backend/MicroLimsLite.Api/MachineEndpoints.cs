using System.Text.Json;
using ClosedXML.Excel;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Caching.Memory;
using MicroLimsLite.Core;

namespace MicroLimsLite.Api;

public record MachineDto(string Name, string? Code, int? DepartmentId, bool IsActive = true);
public record PartDto(string Name, string? Code, string Method, int TestDefId, string? Spec, string? Unit, bool IsActive = true);
public record ImportRequest(string Token, ImportMapping Mapping, ImportOptions Options, ImportDecisions? Decisions);

public record ParsedSheet(string FileName, List<string> Headers, List<string[]> Rows, List<int> RowNumbers);

/// <summary>Reads the first worksheet of an .xlsx: header row = first non-empty row, then data rows (empty rows are skipped).</summary>
public static class ExcelParser
{
    public const int MaxBytes = 10 * 1024 * 1024;
    public const int MaxRows = 5000;

    public static ParsedSheet Parse(Stream stream, string fileName)
    {
        XLWorkbook wb;
        try { wb = new XLWorkbook(stream); }
        catch (Exception) { throw new ValidationException("That file could not be read. Upload an .xlsx Excel workbook."); }
        using (wb)
        {
            var ws = wb.Worksheets.FirstOrDefault() ?? throw new ValidationException("The workbook has no worksheet.");
            var used = ws.RangeUsed();
            if (used is null) throw new ValidationException("The first worksheet is empty.");
            var firstRow = used.FirstRow().RowNumber();
            var lastRow = used.LastRow().RowNumber();
            var firstCol = used.FirstColumn().ColumnNumber();
            var lastCol = used.LastColumn().ColumnNumber();
            string Text(int r, int c) => ws.Cell(r, c).GetFormattedString().Trim();
            string[] Line(int r) => Enumerable.Range(firstCol, lastCol - firstCol + 1).Select(c => Text(r, c)).ToArray();

            var headerRow = firstRow;
            while (headerRow <= lastRow && Line(headerRow).All(x => x.Length == 0)) headerRow++;
            if (headerRow > lastRow) throw new ValidationException("The first worksheet is empty.");
            var headers = Line(headerRow).Select((h, i) => h.Length > 0 ? h : $"Column {i + 1}").ToList();
            var rows = new List<string[]>();
            var numbers = new List<int>();
            for (var r = headerRow + 1; r <= lastRow; r++)
            {
                var line = Line(r);
                if (line.All(x => x.Length == 0)) continue;
                if (rows.Count >= MaxRows) throw new ValidationException($"The sheet has more than {MaxRows} rows. Split it into smaller files.");
                rows.Add(line);
                numbers.Add(r);
            }
            if (rows.Count == 0) throw new ValidationException("The sheet has a header row but no data rows.");
            return new ParsedSheet(fileName, headers, rows, numbers);
        }
    }
}

public static class MachineEndpoints
{

    private static string Req(string? v, string field) =>
        string.IsNullOrWhiteSpace(v) ? throw new ValidationException($"{field} is required.") : v.Trim();

    public static void MapMachineEndpoints(this WebApplication app)
    {
        var read = app.MapGroup("/api").RequireAuthorization("Supervisor");
        var write = app.MapGroup("/api").RequireAuthorization("Supervisor");

        read.MapGet("/machines", (LabDbContext db, string? q, int? departmentId, string? method, string? status, int? page, int? pageSize) =>
            MachineQueries.List(db, new MachineFilter(q, departmentId, method, status ?? "active", page ?? 1, pageSize ?? 25)));
        read.MapGet("/machines/{id:int}", (int id, LabDbContext db) => MachineQueries.Detail(db, id));

        write.MapPost("/machines", (MachineDto d, LabDbContext db) =>
        {
            var g = new LocationGroup { Category = SampleCategory.AfterCleaning };
            ApplyMachine(db, g, d);
            db.Groups.Add(g);
            db.SaveChanges();
            return Results.Ok(MachineQueries.Detail(db, g.Id).Machine);
        });
        write.MapPut("/machines/{id:int}", (int id, MachineDto d, LabDbContext db) =>
        {
            var g = Machine(db, id);
            ApplyMachine(db, g, d);
            db.SaveChanges();
            return Results.Ok(MachineQueries.Detail(db, g.Id).Machine);
        });

        // Delete a machine with its parts and their limits. Refused once any sample used it:
        // its results would lose their location, so it should be switched off instead.
        write.MapDelete("/machines/{id:int}", (int id, LabDbContext db) =>
        {
            var g = Machine(db, id);
            var partIds = db.Locations.Where(l => l.GroupId == id).Select(l => l.Id).ToList();
            var samples = db.Samples.Count(s => s.GroupId == id || (s.LocationId != null && partIds.Contains(s.LocationId.Value)))
                + db.Results.Where(r => r.LocationId != null && partIds.Contains(r.LocationId.Value)).Select(r => r.SampleId).Distinct().Count();
            if (samples > 0)
                throw new ValidationException($"{g.Name} has samples, so it can't be deleted without losing their results. Switch it off instead to hide it.");
            using var tx = db.Database.BeginTransaction();
            db.Limits.RemoveRange(db.Limits.Where(l => l.LocationId != null && partIds.Contains(l.LocationId.Value)));
            db.Locations.RemoveRange(db.Locations.Where(l => l.GroupId == id));
            db.Groups.Remove(g);
            db.SaveChanges();
            tx.Commit();
            return Results.Ok(new { deleted = g.Name, parts = partIds.Count });
        });

        write.MapPost("/machines/{id:int}/parts", (int id, PartDto d, LabDbContext db) =>
        {
            var machine = Machine(db, id);
            PartConfigService.EnsureNotDuplicate(db, id, null, Req(d.Name, "Part name"), d.Code ?? "");
            using var tx = db.Database.BeginTransaction();
            var part = PartConfigService.SavePart(db, machine, null, ToInput(d));
            tx.Commit();
            return Results.Ok(new { part.Id });
        });
        write.MapPut("/parts/{id:int}", (int id, PartDto d, LabDbContext db) =>
        {
            var part = db.Locations.Find(id) is { Category: SampleCategory.AfterCleaning } p ? p : throw new NotFoundException("Part not found.");
            var machine = Machine(db, part.GroupId ?? 0);
            PartConfigService.EnsureNotDuplicate(db, machine.Id, id, Req(d.Name, "Part name"), d.Code ?? "");
            using var tx = db.Database.BeginTransaction();
            PartConfigService.SavePart(db, machine, part, ToInput(d));
            tx.Commit();
            return Results.Ok(new { part.Id });
        });

        // ---- Import parts from Excel: upload → plan (preview, nothing written) → commit (one transaction)
        write.MapPost("/machines/import/upload", async (HttpRequest req, IMemoryCache cache) =>
        {
            if (!req.HasFormContentType) throw new ValidationException("Upload an .xlsx file.");
            var form = await req.ReadFormAsync();
            var file = form.Files.FirstOrDefault() ?? throw new ValidationException("Choose a file to upload.");
            if (file.Length > ExcelParser.MaxBytes) throw new ValidationException("The file is larger than 10 MB.");
            if (!file.FileName.EndsWith(".xlsx", StringComparison.OrdinalIgnoreCase)) throw new ValidationException("Upload an .xlsx Excel workbook.");
            using var ms = new MemoryStream();
            await file.CopyToAsync(ms);
            ms.Position = 0;
            var sheet = ExcelParser.Parse(ms, Path.GetFileName(file.FileName));
            var token = Guid.NewGuid().ToString("N");
            cache.Set(CacheKey(token), sheet, TimeSpan.FromMinutes(30));
            return Results.Ok(new { token, fileName = sheet.FileName, headers = sheet.Headers, rowCount = sheet.Rows.Count, sampleRows = sheet.Rows.Take(5) });
        }).DisableAntiforgery();

        write.MapPost("/machines/import/plan", (ImportRequest r, LabDbContext db, IMemoryCache cache) =>
        {
            var sheet = Sheet(cache, r.Token);
            return PartImportService.BuildPlan(db, sheet.Rows, sheet.RowNumbers, r.Mapping, r.Options, r.Decisions ?? new ImportDecisions());
        });
        write.MapPost("/machines/import/commit", (ImportRequest r, LabDbContext db, IMemoryCache cache) =>
        {
            var sheet = Sheet(cache, r.Token);
            var result = PartImportService.Commit(db, sheet.Rows, sheet.RowNumbers, r.Mapping, r.Options, r.Decisions ?? new ImportDecisions());
            cache.Remove(CacheKey(r.Token));
            return result;
        });
    }

    private static string CacheKey(string token) => "partimport:" + token;

    private static ParsedSheet Sheet(IMemoryCache cache, string token) =>
        cache.TryGetValue(CacheKey(token), out ParsedSheet? s) && s is not null ? s : throw new ValidationException("The uploaded file has expired. Upload it again.");

    private static LocationGroup Machine(LabDbContext db, int id) =>
        db.Groups.Find(id) is { Category: SampleCategory.AfterCleaning } g ? g : throw new NotFoundException("Machine not found.");

    private static PartInput ToInput(PartDto d)
    {
        var method = PartMethods.Parse(d.Method) ?? throw new ValidationException("Choose Swab, Rinse or Swab + Rinse.");
        return new PartInput(Req(d.Name, "Part name"), d.Code ?? "", method, d.TestDefId, d.Spec ?? "", d.Unit ?? "", d.IsActive);
    }

    private static void ApplyMachine(LabDbContext db, LocationGroup g, MachineDto d)
    {
        var name = Req(d.Name, "Machine name");
        if (db.Groups.Any(x => x.Category == SampleCategory.AfterCleaning && x.Name == name && x.Id != g.Id))
            throw new ValidationException($"'{name}' already exists.");
        if (d.DepartmentId is { } dep && db.Groups.Find(dep) is not { Category: SampleCategory.EnvironmentalMonitoring })
            throw new ValidationException("Choose a valid department.");
        g.Name = name;
        g.Code = d.Code?.Trim() ?? "";
        g.DepartmentId = d.DepartmentId;
        g.IsActive = d.IsActive;
        if (g.Id != 0)
            foreach (var l in db.Locations.Where(l => l.GroupId == g.Id)) l.Group = name;
    }
}
