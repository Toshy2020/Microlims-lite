using Microsoft.EntityFrameworkCore;

namespace MicroLimsLite.Core;

public record MachineRow(int Id, string Name, string Code, int? DepartmentId, string DepartmentName, bool IsActive, int PartCount, int SwabParts, int RinseParts,
    int BothParts, int TestRows, int PartsWithoutTest, string? SamePartsAs);
public record MachineSummary(int Machines, int ActiveMachines, int Parts, int ActiveParts, int SwabRinseParts, int PartsWithoutTest);
public record MachineFilter(string? Q = null, int? DepartmentId = null, string? Method = null, string Status = "active", int Page = 1, int PageSize = 25);
public record MachineList(MachineSummary Summary, int Total, int PartsTotal, List<MachineRow> Items);
public record PartTestRow(int Id, int TestDefId, string TestCode, string SampleType, string Spec, string Unit);
public record PartRow(int Id, string Name, string Code, string Method, bool IsActive, int? TestDefId, string TestCode, string Spec, string Unit, List<PartTestRow> Rows);
public record MachineDetail(MachineRow Machine, List<PartRow> Parts);

/// <summary>After Cleaning machines with their computed counts and flags.</summary>
public static class MachineQueries
{
    /// <summary>A machine is flagged when at least this share of its part names also exist on another machine.</summary>
    public const double SamePartsShare = 0.8;
    /// <summary>...and it has at least this many parts (one-part machines would all match each other).</summary>
    public const int SamePartsMinParts = 3;

    private sealed class Data
    {
        public List<LocationGroup> Machines = [];
        public Dictionary<int, string> Departments = [];
        public ILookup<int, Location> Parts = null!;
        public ILookup<int, LimitConfig> Rows = null!;
    }

    private static Data Load(LabDbContext db)
    {
        var machines = db.Groups.AsNoTracking().Where(g => g.Category == SampleCategory.AfterCleaning).OrderBy(g => g.Name).ToList();
        var departments = db.Groups.AsNoTracking().Where(g => g.Category == SampleCategory.EnvironmentalMonitoring).ToDictionary(g => g.Id, g => g.Name);
        var parts = db.Locations.AsNoTracking().Where(l => l.Category == SampleCategory.AfterCleaning && l.GroupId != null).ToList();
        var rows = db.Limits.AsNoTracking().Include(l => l.TestDef).Where(l => l.IsActive && l.LocationId != null && l.Location!.Category == SampleCategory.AfterCleaning).ToList();
        return new Data { Machines = machines, Departments = departments, Parts = parts.ToLookup(p => p.GroupId!.Value), Rows = rows.ToLookup(r => r.LocationId!.Value) };
    }

    private static List<MachineRow> Rows(Data d)
    {
        var nameSets = d.Machines.ToDictionary(m => m.Id, m => d.Parts[m.Id].Select(p => PartConfigService.NameKey(p.Name)).ToHashSet());
        return d.Machines.Select(m =>
        {
            var parts = d.Parts[m.Id].ToList();
            var withoutTest = parts.Count(p => p.IsActive && !d.Rows[p.Id].Any());
            string? same = null;
            var mine = nameSets[m.Id];
            if (mine.Count >= SamePartsMinParts)
            {
                same = d.Machines.Where(o => o.Id != m.Id)
                    .Select(o => (o.Name, Overlap: mine.Count(n => nameSets[o.Id].Contains(n))))
                    .Where(x => x.Overlap >= SamePartsShare * mine.Count)
                    .OrderByDescending(x => x.Overlap).ThenBy(x => x.Name).Select(x => x.Name).FirstOrDefault();
            }
            return new MachineRow(m.Id, m.Name, m.Code, m.DepartmentId, m.DepartmentId is { } did && d.Departments.TryGetValue(did, out var dn) ? dn : "", m.IsActive,
                parts.Count, parts.Count(p => p.SubType == PartMethods.Swab), parts.Count(p => p.SubType == PartMethods.Rinse), parts.Count(p => p.SubType == PartMethods.SwabRinse),
                parts.Sum(p => d.Rows[p.Id].Count()), withoutTest, same);
        }).ToList();
    }

    public static MachineList List(LabDbContext db, MachineFilter f)
    {
        var d = Load(db);
        var all = Rows(d);
        var active = d.Machines.Where(m => m.IsActive).Select(m => m.Id).ToHashSet();
        var allParts = d.Machines.SelectMany(m => d.Parts[m.Id].Select(p => (Machine: m, Part: p))).ToList();
        var activeParts = allParts.Where(x => x.Part.IsActive && x.Machine.IsActive).ToList();
        var summary = new MachineSummary(all.Count, active.Count, allParts.Count, activeParts.Count(x => true),
            allParts.Count(x => x.Part.SubType == PartMethods.SwabRinse), activeParts.Count(x => !d.Rows[x.Part.Id].Any()));

        IEnumerable<MachineRow> q = all;
        q = f.Status switch { "inactive" => q.Where(m => !m.IsActive), "all" => q, _ => q.Where(m => m.IsActive) };
        if (f.DepartmentId is { } dep) q = q.Where(m => m.DepartmentId == dep);
        if (!string.IsNullOrEmpty(f.Method))
            q = q.Where(m => f.Method switch { PartMethods.Swab => m.SwabParts > 0, PartMethods.Rinse => m.RinseParts > 0, PartMethods.SwabRinse => m.BothParts > 0, _ => true });
        if (!string.IsNullOrWhiteSpace(f.Q))
        {
            var t = f.Q.Trim();
            bool Has(string? s) => s != null && s.Contains(t, StringComparison.OrdinalIgnoreCase);
            q = q.Where(m => Has(m.Name) || Has(m.Code) || d.Parts[m.Id].Any(p => Has(p.Name) || Has(p.Code)));
        }
        var list = q.ToList();
        var size = Math.Clamp(f.PageSize, 1, 1000);
        var page = Math.Max(1, f.Page);
        return new MachineList(summary, list.Count, list.Sum(m => m.PartCount), list.Skip((page - 1) * size).Take(size).ToList());
    }

    public static MachineDetail Detail(LabDbContext db, int id)
    {
        var d = Load(db);
        var machine = Rows(d).FirstOrDefault(m => m.Id == id) ?? throw new NotFoundException("Machine not found.");
        var parts = d.Parts[id].OrderBy(p => p.Code.Length == 0).ThenBy(p => p.Code.PadLeft(8, '0')).ThenBy(p => p.Name).Select(p =>
        {
            var rows = d.Rows[p.Id].OrderBy(r => r.SampleType == PartMethods.Swab ? 0 : 1).ThenBy(r => r.Id)
                .Select(r => new PartTestRow(r.Id, r.TestDefId, r.TestDef!.Code, r.SampleType, r.Spec, r.Unit)).ToList();
            var primary = rows.FirstOrDefault();
            return new PartRow(p.Id, p.Name, p.Code, p.SubType, p.IsActive, primary?.TestDefId, primary?.TestCode ?? "", primary?.Spec ?? "", primary?.Unit ?? "", rows);
        }).ToList();
        return new MachineDetail(machine, parts);
    }
}
