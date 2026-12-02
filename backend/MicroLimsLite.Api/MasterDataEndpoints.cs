using Microsoft.EntityFrameworkCore;
using MicroLimsLite.Core;

namespace MicroLimsLite.Api;

public record TestDto(string Code, string Name, ResultKind Kind, string? Unit, bool IsActive = true);
public record ItemDto(SampleCategory Category, string Name, string? Code, string? SopNumber, string? Supplier, bool IsActive = true);
public record LocationDto(SampleCategory Category, string Group, string Name, string? SubType, string? Grade, string? Positions, bool IsActive = true);
public record LimitDto(int TestDefId, int? ItemId, int? LocationId, string? SampleType, string? Alert, string? Action, string? Spec, string? Unit, bool IsActive = true);
public record OrganismDto(string ScientificName, string? AtccNumber, string? CommonName);
public record UserDto(string Username, string DisplayName, UserRole Role, string? Password, bool IsActive = true);

public static class MasterDataEndpoints
{
    private static string Req(string? v, string field) =>
        string.IsNullOrWhiteSpace(v) ? throw new ValidationException($"{field} is required.") : v.Trim();

    public static void MapMasterDataEndpoints(this WebApplication app)
    {
        var read = app.MapGroup("/api").RequireAuthorization();
        var write = app.MapGroup("/api").RequireAuthorization("Supervisor");

        // ---- Tests
        read.MapGet("/tests", (LabDbContext db) => db.Tests.OrderBy(t => t.Code).ToList());
        write.MapPost("/tests", (TestDto d, LabDbContext db) => Save(db, new TestDef(), t => ApplyTest(t, d)));
        write.MapPut("/tests/{id:int}", (int id, TestDto d, LabDbContext db) => Save(db, Find(db.Tests, id), t => ApplyTest(t, d)));

        // ---- Items (products / raw materials)
        read.MapGet("/items", (LabDbContext db, SampleCategory? category) =>
            db.Items.Where(i => category == null || i.Category == category).OrderBy(i => i.Name).ToList());
        write.MapPost("/items", (ItemDto d, LabDbContext db) => Save(db, new Item(), i => ApplyItem(i, d)));
        write.MapPut("/items/{id:int}", (int id, ItemDto d, LabDbContext db) => Save(db, Find(db.Items, id), i => ApplyItem(i, d)));

        // ---- Locations (water points, EM rooms, machine parts)
        read.MapGet("/locations", (LabDbContext db, SampleCategory? category) =>
            db.Locations.Where(l => category == null || l.Category == category).OrderBy(l => l.Group).ThenBy(l => l.Name).ToList());
        write.MapPost("/locations", (LocationDto d, LabDbContext db) => Save(db, new Location(), l => ApplyLocation(l, d)));
        write.MapPut("/locations/{id:int}", (int id, LocationDto d, LabDbContext db) => Save(db, Find(db.Locations, id), l => ApplyLocation(l, d)));

        // ---- Limits
        read.MapGet("/limits", (LabDbContext db, int? itemId, int? locationId) =>
            db.Limits.AsNoTracking()
                .Where(l => (itemId == null || l.ItemId == itemId) && (locationId == null || l.LocationId == locationId))
                .Select(l => new
                {
                    l.Id, l.TestDefId, testCode = l.TestDef!.Code, l.ItemId, l.LocationId,
                    category = l.Item != null ? l.Item.Category : l.Location!.Category,
                    subject = l.Item != null ? l.Item.Name : l.Location!.Group + " / " + l.Location.Name,
                    l.SampleType, l.Alert, l.Action, l.Spec, l.Unit, l.IsActive,
                })
                .OrderBy(l => l.category).ThenBy(l => l.subject).ThenBy(l => l.testCode).ToList());
        write.MapPost("/limits", (LimitDto d, LabDbContext db) => Save(db, new LimitConfig(), l => ApplyLimit(db, l, d)));
        write.MapPut("/limits/{id:int}", (int id, LimitDto d, LabDbContext db) => Save(db, Find(db.Limits, id), l => ApplyLimit(db, l, d)));
        write.MapDelete("/limits/{id:int}", (int id, LabDbContext db) =>
        {
            db.Limits.Remove(Find(db.Limits, id));
            db.SaveChanges();
            return Results.NoContent();
        });

        // ---- Organisms
        read.MapGet("/organisms", (LabDbContext db) => db.Organisms.OrderBy(o => o.ScientificName).ToList());
        write.MapPost("/organisms", (OrganismDto d, LabDbContext db) => Save(db, new Organism(), o => ApplyOrganism(o, d)));
        write.MapPut("/organisms/{id:int}", (int id, OrganismDto d, LabDbContext db) => Save(db, Find(db.Organisms, id), o => ApplyOrganism(o, d)));
        write.MapDelete("/organisms/{id:int}", (int id, LabDbContext db) =>
        {
            db.Organisms.Remove(Find(db.Organisms, id));
            db.SaveChanges();
            return Results.NoContent();
        });

        // ---- Users
        write.MapGet("/users", (LabDbContext db) =>
            db.Users.OrderBy(u => u.Username).Select(u => new { u.Id, u.Username, u.DisplayName, u.Role, u.IsActive }).ToList());
        write.MapPost("/users", (UserDto d, LabDbContext db) =>
        {
            var u = new User { Username = Req(d.Username, "Username").ToLowerInvariant() };
            if (db.Users.Any(x => x.Username == u.Username)) throw new ValidationException("That username already exists.");
            u.DisplayName = string.IsNullOrWhiteSpace(d.DisplayName) ? u.Username : d.DisplayName.Trim();
            u.Role = d.Role;
            u.IsActive = d.IsActive;
            u.PasswordHash = AuthEndpoints.Hash(u, d.Password ?? "");
            db.Users.Add(u);
            db.SaveChanges();
            return Results.Ok(new { u.Id, u.Username, u.DisplayName, u.Role, u.IsActive });
        });
        write.MapPut("/users/{id:int}", (int id, UserDto d, LabDbContext db, HttpContext ctx) =>
        {
            var u = Find(db.Users, id);
            var self = u.Username == ctx.User.Identity!.Name;
            if (self && (d.Role != UserRole.Supervisor || !d.IsActive))
                throw new ValidationException("You cannot remove your own supervisor access.");
            u.DisplayName = string.IsNullOrWhiteSpace(d.DisplayName) ? u.Username : d.DisplayName.Trim();
            u.Role = d.Role;
            u.IsActive = d.IsActive;
            if (!string.IsNullOrEmpty(d.Password)) u.PasswordHash = AuthEndpoints.Hash(u, d.Password);
            db.SaveChanges();
            return Results.Ok(new { u.Id, u.Username, u.DisplayName, u.Role, u.IsActive });
        });
    }

    private static T Find<T>(DbSet<T> set, int id) where T : class =>
        set.Find(id) ?? throw new NotFoundException("Record not found.");

    private static IResult Save<T>(LabDbContext db, T entity, Action<T> apply) where T : class
    {
        apply(entity);
        if (db.Entry(entity).State == EntityState.Detached) db.Add(entity);
        db.SaveChanges();
        return Results.Ok(entity);
    }

    private static void ApplyTest(TestDef t, TestDto d)
    {
        t.Code = Req(d.Code, "Code");
        t.Name = Req(d.Name, "Name");
        t.Kind = d.Kind;
        t.Unit = d.Unit?.Trim() ?? "";
        t.IsActive = d.IsActive;
    }

    private static void ApplyItem(Item i, ItemDto d)
    {
        if (!Categories.UsesItem(d.Category)) throw new ValidationException("Items are Finished Products or Raw Materials.");
        i.Category = d.Category;
        i.Name = Req(d.Name, "Name");
        i.Code = d.Code?.Trim() ?? "";
        i.SopNumber = d.SopNumber?.Trim() ?? "";
        i.Supplier = d.Supplier?.Trim() ?? "";
        i.IsActive = d.IsActive;
    }

    private static void ApplyLocation(Location l, LocationDto d)
    {
        if (!Categories.UsesLocation(d.Category)) throw new ValidationException("Locations are for Water, EM and After Cleaning.");
        l.Category = d.Category;
        l.Group = d.Group?.Trim() ?? "";
        l.Name = Req(d.Name, "Name");
        l.SubType = d.SubType?.Trim() ?? "";
        l.Grade = d.Grade?.Trim() ?? "";
        l.Positions = string.Join(", ", (d.Positions ?? "").Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries));
        l.IsActive = d.IsActive;
    }

    private static void ApplyLimit(LabDbContext db, LimitConfig l, LimitDto d)
    {
        if ((d.ItemId is null) == (d.LocationId is null)) throw new ValidationException("Choose either an item or a location.");
        if (db.Tests.Find(d.TestDefId) is null) throw new ValidationException("Choose a test.");
        if (d.ItemId is { } i && db.Items.Find(i) is null) throw new ValidationException("Item not found.");
        if (d.LocationId is { } loc && db.Locations.Find(loc) is null) throw new ValidationException("Location not found.");
        foreach (var (text, name) in new[] { (d.Alert, "Alert"), (d.Action, "Action") })
            if (!string.IsNullOrWhiteSpace(text) && !SpecLimitParser.Parse(text).HasLimit)
                throw new ValidationException($"{name} limit '{text}' is not understood. Use e.g. 50, NMT 50 or 10-50.");
        l.TestDefId = d.TestDefId;
        l.ItemId = d.ItemId;
        l.LocationId = d.LocationId;
        l.SampleType = d.SampleType?.Trim() ?? "";
        l.Alert = d.Alert?.Trim() ?? "";
        l.Action = d.Action?.Trim() ?? "";
        l.Spec = d.Spec?.Trim() ?? "";
        l.Unit = d.Unit?.Trim() ?? "";
        l.IsActive = d.IsActive;
    }

    private static void ApplyOrganism(Organism o, OrganismDto d)
    {
        o.ScientificName = Req(d.ScientificName, "Scientific name");
        o.AtccNumber = d.AtccNumber?.Trim() ?? "";
        o.CommonName = d.CommonName?.Trim() ?? "";
    }
}
