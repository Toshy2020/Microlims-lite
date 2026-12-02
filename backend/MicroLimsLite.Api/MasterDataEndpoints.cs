using Microsoft.EntityFrameworkCore;
using MicroLimsLite.Core;

namespace MicroLimsLite.Api;

public record TestDto(string Code, string Name, ResultKind Kind, string? Unit, bool IsActive = true);
public record ItemDto(SampleCategory Category, string Name, string? Code, string? SopNumber, string? Supplier, bool IsActive = true,
    decimal? MinSampleQuantity = null, string? MinSampleQuantityUnit = null);
public record LookupDto(string ListKey, string Name, bool IsActive = true, int? SortOrder = null);
public record LocationDto(SampleCategory Category, string? Group, string Name, string? SubType, string? Grade, string? Positions, bool IsActive = true,
    int? GroupId = null, string? Description = null, string? Kind = null, int? ParentId = null);
public record GroupDto(SampleCategory Category, string Name, string? Grade, bool IsActive = true);
public record LimitDto(int TestDefId, int? ItemId, int? LocationId, string? SampleType, string? Alert, string? Action, string? Spec, string? Unit, bool IsActive = true, int? SamplingPoints = null);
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
        write.MapPost("/locations", (LocationDto d, LabDbContext db) => Save(db, new Location(), l => ApplyLocation(db, l, d)));
        write.MapPut("/locations/{id:int}", (int id, LocationDto d, LabDbContext db) => Save(db, Find(db.Locations, id), l => ApplyLocation(db, l, d)));

        // ---- Water systems / EM departments / machines (MicroLIMS WaterDepartment / Department / Machine)
        read.MapGet("/groups", (LabDbContext db, SampleCategory? category) =>
            db.Groups.Where(g => category == null || g.Category == category).OrderBy(g => g.Name).ToList());
        write.MapPost("/groups", (GroupDto d, LabDbContext db) => Save(db, new LocationGroup(), g => ApplyGroup(db, g, d)));
        write.MapPut("/groups/{id:int}", (int id, GroupDto d, LabDbContext db) => Save(db, Find(db.Groups, id), g => ApplyGroup(db, g, d)));

        // Preparation checklist: the group's active locations, each with its configured tests.
        read.MapGet("/groups/{id:int}/checklist", (int id, LabDbContext db) =>
        {
            var group = Find(db.Groups, id);
            var locations = db.Locations.Where(l => l.GroupId == id && l.IsActive).OrderBy(l => l.Name).ToList();
            var ids = locations.Select(l => l.Id).ToList();
            var configs = db.Limits.Include(l => l.TestDef)
                .Where(l => l.IsActive && l.LocationId != null && ids.Contains(l.LocationId.Value) && l.TestDef!.IsActive).ToList();
            return new
            {
                group,
                locations = locations.Select(l => new
                {
                    location = l,
                    parent = l.ParentId is { } pid ? locations.FirstOrDefault(x => x.Id == pid)?.Name : null,
                    tests = configs.Where(c => c.LocationId == l.Id).OrderBy(c => c.TestDef!.Kind).ThenBy(c => c.TestDef!.Code)
                        .Select(c => new { limitConfigId = c.Id, testDefId = c.TestDefId, code = c.TestDef!.Code, kind = c.TestDef.Kind, c.SampleType, c.Alert, c.Action, c.Spec, c.Unit, c.SamplingPoints }),
                }),
            };
        });

        // ---- Limits
        read.MapGet("/limits", (LabDbContext db, int? itemId, int? locationId) =>
            db.Limits.AsNoTracking()
                .Where(l => (itemId == null || l.ItemId == itemId) && (locationId == null || l.LocationId == locationId))
                .Select(l => new
                {
                    l.Id, l.TestDefId, testCode = l.TestDef!.Code, l.ItemId, l.LocationId,
                    category = l.Item != null ? l.Item.Category : l.Location!.Category,
                    subject = l.Item != null ? l.Item.Name : l.Location!.Group + " / " + l.Location.Name,
                    l.SampleType, l.Alert, l.Action, l.Spec, l.Unit, l.IsActive, l.SamplingPoints,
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

        // ---- Dropdown lists (Samplers, Cause of Testing, Production Stages, Cleaning Techniques, Units)
        read.MapGet("/lookups", (LabDbContext db, string? listKey, bool? activeOnly) =>
            db.Lookups.Where(l => (listKey == null || l.ListKey == listKey) && (activeOnly != true || l.IsActive))
                .OrderBy(l => l.ListKey).ThenBy(l => l.SortOrder).ThenBy(l => l.Name).ToList());
        write.MapPost("/lookups", (LookupDto d, LabDbContext db) =>
        {
            var item = new LookupItem();
            ApplyLookup(db, item, d);
            item.SortOrder = d.SortOrder ?? (db.Lookups.Where(l => l.ListKey == item.ListKey).Max(l => (int?)l.SortOrder) ?? -1) + 1;
            db.Lookups.Add(item);
            db.SaveChanges();
            return Results.Ok(item);
        });
        write.MapPut("/lookups/{id:int}", (int id, LookupDto d, LabDbContext db) =>
        {
            var item = Find(db.Lookups, id);
            ApplyLookup(db, item, d with { ListKey = item.ListKey });
            if (d.SortOrder is { } so) item.SortOrder = so;
            db.SaveChanges();
            return Results.Ok(item);
        });
        write.MapDelete("/lookups/{id:int}", (int id, LabDbContext db) =>
        {
            // Samples store the text, so deleting an entry never changes existing samples.
            db.Lookups.Remove(Find(db.Lookups, id));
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
        if (!Categories.UsesItem(d.Category)) throw new ValidationException("Items are Finished Products, Raw Materials or Packaging Materials.");
        i.Category = d.Category;
        i.Name = Req(d.Name, "Name");
        i.Code = d.Code?.Trim() ?? "";
        i.SopNumber = d.SopNumber?.Trim() ?? "";
        i.Supplier = d.Supplier?.Trim() ?? "";
        if (d.MinSampleQuantity is < 0) throw new ValidationException("Minimum sample quantity cannot be negative.");
        i.MinSampleQuantity = d.MinSampleQuantity;
        i.MinSampleQuantityUnit = d.MinSampleQuantityUnit?.Trim() ?? "";
        i.IsActive = d.IsActive;
    }

    private static void ApplyLocation(LabDbContext db, Location l, LocationDto d)
    {
        if (!Categories.UsesLocation(d.Category)) throw new ValidationException("Locations are for Water, EM and After Cleaning.");
        l.Category = d.Category;
        if (d.GroupId is { } gid)
        {
            var g = db.Groups.Find(gid);
            if (g is null || g.Category != d.Category) throw new ValidationException("Choose a valid water system / department / machine.");
            l.GroupId = g.Id;
            l.Group = g.Name;
        }
        else
        {
            // Older clients send the group by name: find or create it.
            var name = Req(d.Group, "Water system / department / machine");
            var g = db.Groups.FirstOrDefault(x => x.Category == d.Category && x.Name == name)
                    ?? db.Groups.Add(new LocationGroup { Category = d.Category, Name = name }).Entity;
            l.GroupRef = g;
            l.Group = name;
        }
        l.Name = Req(d.Name, "Name");
        l.Description = d.Description?.Trim() ?? "";
        l.SubType = d.SubType?.Trim() ?? "";
        l.Grade = d.Grade?.Trim() ?? "";
        l.Kind = d.Category == SampleCategory.EnvironmentalMonitoring ? (d.Kind is "LAF" ? "LAF" : "Room") : "";
        l.ParentId = l.Kind == "LAF" ? d.ParentId : null;
        if (l.ParentId is { } pid && (pid == l.Id || db.Locations.Find(pid) is not { Kind: "Room" }))
            throw new ValidationException("An LAF unit must sit in a room.");
        l.Positions = string.Join(", ", (d.Positions ?? "").Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries));
        l.IsActive = d.IsActive;
    }

    private static void ApplyGroup(LabDbContext db, LocationGroup g, GroupDto d)
    {
        if (!Categories.UsesLocation(d.Category)) throw new ValidationException("Groups are for Water, EM and After Cleaning.");
        var name = Req(d.Name, "Name");
        if (db.Groups.Any(x => x.Category == d.Category && x.Name == name && x.Id != g.Id))
            throw new ValidationException($"'{name}' already exists.");
        g.Category = d.Category;
        g.Name = name;
        g.Grade = d.Grade?.Trim() ?? "";
        g.IsActive = d.IsActive;
        if (g.Id != 0)
            foreach (var l in db.Locations.Where(l => l.GroupId == g.Id)) l.Group = name; // keep the display name in step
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
        if (d.SamplingPoints is < 1 or > 50) throw new ValidationException("Number of sampling locations must be between 1 and 50.");
        l.SamplingPoints = d.SamplingPoints;
        l.IsActive = d.IsActive;
    }

    private static void ApplyLookup(LabDbContext db, LookupItem item, LookupDto d)
    {
        if (!LookupLists.All.Contains(d.ListKey)) throw new ValidationException("Unknown list.");
        var name = Req(d.Name, "Name");
        if (db.Lookups.Any(l => l.ListKey == d.ListKey && l.Name == name && l.Id != item.Id))
            throw new ValidationException($"'{name}' is already in this list.");
        item.ListKey = d.ListKey;
        item.Name = name;
        item.IsActive = d.IsActive;
    }

    private static void ApplyOrganism(Organism o, OrganismDto d)
    {
        o.ScientificName = Req(d.ScientificName, "Scientific name");
        o.AtccNumber = d.AtccNumber?.Trim() ?? "";
        o.CommonName = d.CommonName?.Trim() ?? "";
    }
}
