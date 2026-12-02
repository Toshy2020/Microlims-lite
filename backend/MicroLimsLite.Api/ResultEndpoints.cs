using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using MicroLimsLite.Core;

namespace MicroLimsLite.Api;

public record ReviewRequest(List<int> Ids);

public static class ResultEndpoints
{
    public static void MapResultEndpoints(this WebApplication app)
    {
        var api = app.MapGroup("/api").RequireAuthorization();

        api.MapGet("/entry-template", (ResultService svc, int? itemId, int? locationId) =>
        {
            if (itemId is null && locationId is null) throw new ValidationException("Choose an item or location.");
            return svc.ApplicableTests(itemId, locationId);
        });

        /// Grid template: every active location in a category (optionally one group) with its applicable tests.
        api.MapGet("/grid-template", (LabDbContext db, ResultService svc, SampleCategory category, string? group) =>
            db.Locations.Where(l => l.Category == category && l.IsActive && (group == null || l.Group == group))
                .OrderBy(l => l.Group).ThenBy(l => l.Name).ToList()
                .Select(l => new { location = l, tests = svc.ApplicableTests(null, l.Id) }));

        api.MapPost("/samples", (SampleInput input, ResultService svc, ClaimsPrincipal p) =>
        {
            var s = svc.CreateSample(input, p.Current());
            return Results.Ok(new { s.Id, s.SampleNo, results = s.Results.Select(r => new { r.Id, r.TestDef!.Code, r.RawValue, r.Status }) });
        });

        api.MapPost("/samples/grid", (GridInput input, ResultService svc, ClaimsPrincipal p) =>
        {
            var samples = svc.CreateGrid(input, p.Current());
            return Results.Ok(samples.Select(s => new
            {
                s.Id, s.SampleNo, location = s.Location!.Name,
                results = s.Results.Select(r => new { r.Id, r.TestDef!.Code, r.RawValue, r.Status }),
            }));
        });

        api.MapGet("/samples/{id:int}", (int id, LabDbContext db) =>
        {
            var s = db.Samples.AsNoTracking()
                .Include(x => x.Item).Include(x => x.Location)
                .Include(x => x.Results).ThenInclude(r => r.TestDef)
                .Include(x => x.Results).ThenInclude(r => r.History)
                .FirstOrDefault(x => x.Id == id) ?? throw new NotFoundException("Sample not found.");
            return new
            {
                s.Id, s.SampleNo, s.Category, s.Item, s.Location, s.BatchLot, s.Supplier, s.SamplingPosition, s.SampleType,
                s.SampledAt, s.CleaningDate, s.Comments, s.CreatedBy, s.CreatedAt,
                results = s.Results.Select(r => new
                {
                    r.Id, r.TestDefId, testCode = r.TestDef!.Code, testName = r.TestDef.Name, kind = r.TestDef.Kind,
                    r.RawValue, r.Status, r.AlertLimit, r.ActionLimit, r.SpecLimit, r.Unit, r.TestDate, r.ReadDate,
                    r.OrganismText, r.Analyst, r.EnteredAt, r.ReviewState, r.ReviewedBy, r.ReviewedAt,
                    history = r.History.OrderBy(h => h.At).ThenBy(h => h.Id),
                }),
            };
        });

        api.MapPut("/results/{id:int}", (int id, ResultUpdate update, ResultService svc, ClaimsPrincipal p) =>
        {
            var r = svc.UpdateResult(id, update, p.Current());
            return Results.Ok(new { r.Id, r.RawValue, r.Status });
        });

        api.MapPost("/results/review", (ReviewRequest req, ResultService svc, ClaimsPrincipal p) =>
            Results.Ok(new { reviewed = svc.Review(req.Ids ?? [], p.Current()) }));
    }
}
