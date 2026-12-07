namespace MicroLimsLite.Core;

/// <summary>After Cleaning part methods. Swab+Rinse is kept as one method but has two test rows.</summary>
public static class PartMethods
{
    public const string Swab = "Swab";
    public const string Rinse = "Rinse";
    public const string SwabRinse = "Swab+Rinse";

    public static readonly IReadOnlyList<string> All = [Swab, Rinse, SwabRinse];

    /// <summary>The LimitConfig sample types a part with this method must have.</summary>
    public static IReadOnlyList<string> SampleTypes(string method) => method switch
    {
        Swab => [Swab],
        Rinse => [Rinse],
        SwabRinse => [Swab, Rinse],
        _ => throw new ValidationException($"Unknown method '{method}'. Use Swab, Rinse or Swab+Rinse."),
    };

    /// <summary>Case-insensitive; "swab &amp; rinse", "swab and rinse", "swab + rinse" and "both" mean Swab+Rinse. Null when not understood.</summary>
    public static string? Parse(string? text)
    {
        var t = string.Join(' ', (text ?? "").Trim().ToLowerInvariant().Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        t = t.Replace(" + ", "+").Replace(" & ", "&").Replace(" +", "+").Replace("+ ", "+").Replace(" &", "&").Replace("& ", "&");
        return t switch
        {
            "swab" => Swab,
            "rinse" => Rinse,
            "swab+rinse" or "swab&rinse" or "swab and rinse" or "both" => SwabRinse,
            _ => null,
        };
    }
}

public record PartInput(string Name, string Code, string Method, int TestDefId, string Spec, string Unit, bool IsActive);

/// <summary>Keeps a part's LimitConfig rows in step with its method, test, spec and unit.</summary>
public static class PartConfigService
{
    /// <summary>Same code (both non-empty) or same name (case-insensitive, trimmed, inner spaces collapsed) as another part of the machine.</summary>
    public static string? DuplicateReason(IEnumerable<(string Name, string Code)> others, string name, string code)
    {
        var n = NameKey(name);
        var c = (code ?? "").Trim();
        foreach (var o in others)
        {
            if (c.Length > 0 && string.Equals(o.Code.Trim(), c, StringComparison.OrdinalIgnoreCase)) return $"Part code '{c}' is already used on this machine.";
            if (NameKey(o.Name) == n) return $"A part named '{name.Trim()}' already exists on this machine.";
        }
        return null;
    }

    public static string NameKey(string? s) => string.Join(' ', (s ?? "").Trim().ToLowerInvariant().Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));

    public static void EnsureNotDuplicate(LabDbContext db, int machineId, int? selfId, string name, string code)
    {
        var others = db.Locations.Where(l => l.GroupId == machineId && l.Id != selfId).Select(l => new { l.Name, l.Code }).AsEnumerable().Select(l => (l.Name, l.Code));
        if (DuplicateReason(others, name, code) is { } why) throw new ValidationException(why);
    }

    /// <summary>
    /// Creates or updates the part and makes its Swab / Rinse rows match the method: missing rows are created, existing ones updated,
    /// rows whose sample type no longer applies are removed (or only deactivated when results refer to them).
    /// Rows of other kinds (other tests, other sample types) are left alone.
    /// </summary>
    public static Location SavePart(LabDbContext db, LocationGroup machine, Location? part, PartInput input, bool saveChanges = true)
    {
        var name = (input.Name ?? "").Trim();
        if (name.Length == 0) throw new ValidationException("Part name is required.");
        var wanted = PartMethods.SampleTypes(input.Method);
        if (db.Tests.Find(input.TestDefId) is null) throw new ValidationException("Choose a test.");

        if (part is null)
        {
            part = new Location { Category = SampleCategory.AfterCleaning };
            db.Locations.Add(part);
        }
        part.Name = name;
        part.Code = (input.Code ?? "").Trim();
        part.SubType = input.Method;
        part.IsActive = input.IsActive;
        part.GroupRef = machine;
        part.GroupId = machine.Id == 0 ? null : machine.Id;
        part.Group = machine.Name;

        var existing = part.Id == 0 ? [] : db.Limits.Where(l => l.LocationId == part.Id).OrderBy(l => l.Id).ToList();
        var swabRinse = existing.Where(r => r.SampleType is PartMethods.Swab or PartMethods.Rinse).ToList();
        var primaryTest = (swabRinse.FirstOrDefault(r => r.IsActive) ?? swabRinse.FirstOrDefault())?.TestDefId;
        var managed = swabRinse.Where(r => r.TestDefId == primaryTest).ToList();
        var kept = new HashSet<LimitConfig>();
        foreach (var type in wanted)
        {
            var row = managed.FirstOrDefault(r => r.SampleType == type && r.IsActive && !kept.Contains(r))
                      ?? managed.FirstOrDefault(r => r.SampleType == type && !kept.Contains(r));
            if (row is null)
            {
                row = new LimitConfig { Location = part, SampleType = type };
                db.Limits.Add(row);
            }
            row.TestDefId = input.TestDefId;
            row.Spec = (input.Spec ?? "").Trim();
            row.Unit = (input.Unit ?? "").Trim();
            row.IsActive = true;
            kept.Add(row);
        }
        foreach (var row in managed.Where(r => !kept.Contains(r)))
        {
            if (db.Results.Any(r => r.LimitConfigId == row.Id)) row.IsActive = false;
            else db.Limits.Remove(row);
        }
        if (saveChanges) db.SaveChanges();
        return part;
    }

    /// <summary>Switches the method of an existing part, keeping its test, spec and unit (the default test is used when it has none).</summary>
    public static Location ChangeMethod(LabDbContext db, LocationGroup machine, Location part, string method, int defaultTestId, bool saveChanges = true)
    {
        var rows = db.Limits.Where(l => l.LocationId == part.Id && (l.SampleType == PartMethods.Swab || l.SampleType == PartMethods.Rinse)).OrderBy(l => l.Id).ToList();
        var primary = rows.FirstOrDefault(r => r.IsActive) ?? rows.FirstOrDefault();
        return SavePart(db, machine, part, new PartInput(part.Name, part.Code, method, primary?.TestDefId ?? defaultTestId, primary?.Spec ?? "", primary?.Unit ?? "", part.IsActive), saveChanges);
    }
}
