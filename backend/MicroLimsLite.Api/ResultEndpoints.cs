using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using MicroLimsLite.Core;

namespace MicroLimsLite.Api;

public record ReviewRequest(List<int> Ids);
public record EnterResultsRequest(List<ResultEntry> Entries);
public record VoidRequest(string? Reason);
public record RegisterRequest(SampleFilter? Filter, int Page = 1, int PageSize = 50);

/// <summary>Receiving and workspace (concepts from the full MicroLIMS, without testing workflows).</summary>
public static class ResultEndpoints
{
    public static void MapResultEndpoints(this WebApplication app)
    {
        var api = app.MapGroup("/api").RequireAuthorization();

        // Tests configured for an item / location (what a received sample will get).
        api.MapGet("/entry-template", (ResultService svc, int? itemId, int? locationId) =>
        {
            if (itemId is null && locationId is null) throw new ValidationException("Choose an item or location.");
            return svc.ApplicableTests(itemId, locationId);
        });

        // ---- Receiving
        api.MapPost("/samples/receive", (ReceiveInput input, ResultService svc, ClaimsPrincipal p) =>
            svc.Receive(input, p.Current()).Select(s => new
            {
                s.Id, s.SampleNo, subject = s.Item?.Name ?? s.GroupRef?.Name ?? "", s.Status,
                tests = s.Results.Select(r => r.TestDef!.Code).Distinct(),
                locations = s.Results.Where(r => r.Location != null).Select(r => r.Location!.Name).Distinct(),
            }));

        // ---- Workspace register
        api.MapPost("/samples/register", (RegisterRequest req, LabDbContext db) =>
        {
            var f = req.Filter ?? new SampleFilter();
            return new
            {
                page = RegisterQueries.Register(db, f, req.Page, req.PageSize),
                counts = RegisterQueries.StatusCounts(db, f).ToDictionary(k => k.Key.ToString(), v => v.Value),
            };
        });

        api.MapPost("/samples/pending", (SampleFilter filter, LabDbContext db) => RegisterQueries.Pending(db, filter));

        api.MapGet("/samples/{id:int}", (int id, LabDbContext db) =>
        {
            var s = db.Samples.AsNoTracking()
                .Include(x => x.Item).Include(x => x.Location).Include(x => x.GroupRef).Include(x => x.Events)
                .Include(x => x.Results).ThenInclude(r => r.Location)
                .Include(x => x.Results).ThenInclude(r => r.TestDef)
                .Include(x => x.Results).ThenInclude(r => r.History)
                .FirstOrDefault(x => x.Id == id) ?? throw new NotFoundException("Sample not found.");
            // Pending tests show the limits that apply now (they are copied onto the result when it is entered).
            var cfgIds = s.Results.Where(r => r.LimitConfigId != null).Select(r => r.LimitConfigId!.Value).Distinct().ToList();
            var cfgs = db.Limits.AsNoTracking().Where(l => cfgIds.Contains(l.Id)).ToDictionary(l => l.Id);
            LimitConfig? Cfg(TestResult r) => r.ReviewState == ReviewState.Pending && r.LimitConfigId is { } c ? cfgs.GetValueOrDefault(c) : null;
            return new
            {
                s.Id, s.SampleNo, s.Category, s.Item, s.Location, s.BatchLot, s.Supplier, s.SamplingPosition, s.SamplingMethod, s.SampleType,
                s.SampledAt, s.CleaningDate, s.Comments, receivedBy = s.CreatedBy, receivedAt = s.CreatedAt, s.Status,
                s.ControlNumber, s.CauseOfTesting, s.ProductionStage, s.SampledBy, s.Quantity, s.MfgDate, s.ExpDate,
                s.PreviousProduct, s.PreviousBatch, s.CleaningTechniques, s.VoidReason,
                group = s.GroupRef, s.GroupId, s.Prepared, s.StorageCondition, s.StorageHours,
                events = s.Events.OrderBy(e => e.At).ThenBy(e => e.Id),
                results = s.Results.OrderBy(r => r.TestDef!.Kind).ThenBy(r => r.TestDef!.Code).ThenBy(r => r.Location?.Name).Select(r => new
                {
                    r.Id, r.TestDefId, testCode = r.TestDef!.Code, testName = r.TestDef.Name, kind = r.TestDef.Kind,
                    r.LocationId, locationName = r.Location?.Name, locationDescription = r.Location?.Description, r.SampleType, r.Readings,
                    r.RawValue, r.Status,
                    alertLimit = Cfg(r)?.Alert ?? r.AlertLimit, actionLimit = Cfg(r)?.Action ?? r.ActionLimit, specLimit = Cfg(r)?.Spec ?? r.SpecLimit,
                    unit = Cfg(r) is { } c && c.Unit.Length > 0 ? c.Unit
                        : r.ReviewState == ReviewState.Pending ? ResultService.DefaultUnit(s.Category, r.SampleType, r.TestDef) : r.Unit,
                    r.TestDate, r.ReadDate,
                    samplingPoints = r.LimitConfigId is { } lc ? cfgs.GetValueOrDefault(lc)?.SamplingPoints : null,
                    r.OrganismText, r.Analyst, r.EnteredAt, r.ReviewState, r.ReviewedBy, r.ReviewedAt,
                    history = r.History.OrderBy(h => h.At).ThenBy(h => h.Id),
                }),
            };
        });

        api.MapPost("/samples/{id:int}/prepare", (int id, PrepareInput input, ResultService svc, ClaimsPrincipal p) =>
        {
            var s = svc.Prepare(id, input, p.Current());
            return Results.Ok(new { s.Id, s.SampleNo, s.Status, tests = s.Results.Count });
        });

        api.MapGet("/samples/{id:int}/matrix", (int id, LabDbContext db) => MatrixQueries.Build(db, id));

        api.MapPost("/samples/{id:int}/add-locations", (int id, AddLocationsInput input, ResultService svc, ClaimsPrincipal p) =>
            svc.AddLocations(id, input, p.Current()));

        api.MapPut("/samples/{id:int}", (int id, SampleDetailsUpdate u, ResultService svc, ClaimsPrincipal p) =>
        {
            var s = svc.UpdateDetails(id, u, p.Current());
            return Results.Ok(new { s.Id, s.SampleNo });
        });

        api.MapPost("/samples/{id:int}/void", (int id, VoidRequest req, ResultService svc, ClaimsPrincipal p) =>
        {
            var s = svc.Void(id, req.Reason, p.Current());
            return Results.Ok(new { s.Id, s.Status });
        });

        // ---- Results
        api.MapPost("/results/enter", (EnterResultsRequest req, ResultService svc, ClaimsPrincipal p) =>
            svc.EnterResults(req.Entries ?? [], p.Current()).Select(r => new
            {
                r.Id, r.SampleId, sampleNo = r.Sample!.SampleNo, r.TestDef!.Code, r.RawValue, r.Status,
            }));

        api.MapPut("/results/{id:int}", (int id, ResultUpdate update, ResultService svc, ClaimsPrincipal p) =>
        {
            var r = svc.UpdateResult(id, update, p.Current());
            return Results.Ok(new { r.Id, r.RawValue, r.Status });
        });

        api.MapPost("/results/review", (ReviewRequest req, ResultService svc, ClaimsPrincipal p) =>
            Results.Ok(new { reviewed = svc.Review(req.Ids ?? [], p.Current()) }));
    }
}
