using System.Text.Json;

namespace MicroLimsLite.Core;

/// <summary>
/// Loads the lab's master data (exported from the full MicroLIMS) into an empty database.
/// </summary>
public static class SeedImporter
{
    /// <summary>
    /// Default dropdown lists, copied from the full MicroLIMS seed (DbSeeder: causes of testing;
    /// ProductionStageRole; after-cleaning techniques). Only lists that are still empty are filled.
    /// </summary>
    public static readonly IReadOnlyDictionary<string, string[]> DefaultLookups = new Dictionary<string, string[]>
    {
        [LookupLists.CauseOfTesting] = ["Routine", "Investigation", "Retest", "Periodic retest", "Complaint"],
        [LookupLists.ProductionStage] = ["Bulk", "In-process", "Finished", "Stability"],
        [LookupLists.CleaningTechnique] = ["UV", "HPLC", "ICP"],
        [LookupLists.Unit] = ["CFU/g", "CFU/mL", "CFU/100 mL", "CFU/plate", "CFU/m³", "CFU/swab"],
        [LookupLists.SamplingMethod] = ["Aseptic flush", "Direct tap", "Sampling valve"],
        [LookupLists.Sampler] = [],
    };

    public static void SeedLookups(LabDbContext db)
    {
        foreach (var (key, names) in DefaultLookups)
        {
            if (db.Lookups.Any(l => l.ListKey == key)) continue;
            for (var i = 0; i < names.Length; i++)
                db.Lookups.Add(new LookupItem { ListKey = key, Name = names[i], SortOrder = i });
        }
        db.SaveChanges();
    }

    public static void ImportIfEmpty(LabDbContext db)
    {
        SeedLookups(db);
        if (db.Tests.Any() || db.Locations.Any() || db.Items.Any()) return;

        using var stream = typeof(SeedImporter).Assembly.GetManifestResourceStream("MicroLimsLite.Core.Seed.lab-seed.json")
            ?? throw new InvalidOperationException("Seed resource missing.");
        using var doc = JsonDocument.Parse(stream);
        var root = doc.RootElement;

        static string S(JsonElement e, string name) =>
            e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString()!.Trim() : "";
        static int I(JsonElement e, string name) => e.GetProperty(name).GetInt32();

        // Tests (WorkflowType 1 = pathogen detection in full MicroLIMS)
        var tests = new Dictionary<string, TestDef>(StringComparer.OrdinalIgnoreCase);
        foreach (var t in root.GetProperty("TestDefinitions").EnumerateArray())
        {
            var def = new TestDef
            {
                Code = S(t, "Code"),
                Name = S(t, "DisplayName"),
                Kind = I(t, "WorkflowType") == 1 ? ResultKind.PresenceAbsence : ResultKind.Count,
            };
            tests[def.Code] = def;
            db.Tests.Add(def);
        }
        TestDef Test(string code) => tests[code.Trim()];

        foreach (var o in root.GetProperty("Organisms").EnumerateArray())
            db.Organisms.Add(new Organism { ScientificName = S(o, "ScientificName"), AtccNumber = S(o, "AtccNumber"), CommonName = S(o, "CommonName") });

        var groups = new Dictionary<(SampleCategory, string), LocationGroup>();
        LocationGroup GroupFor(SampleCategory cat, string name, string grade = "")
        {
            if (!groups.TryGetValue((cat, name), out var g))
            {
                g = new LocationGroup { Category = cat, Name = name, Grade = grade };
                groups[(cat, name)] = g;
                db.Groups.Add(g);
            }
            return g;
        }
        // The export has no water departments: every point goes into one water system (rename / split it in Setup).
        const string waterSystem = "Water system";

        // Items: Category 0 = finished product, 1 = raw material, 2 = packaging material, 3 = water (becomes a water point).
        var itemById = new Dictionary<int, Item>();
        var waterByItemId = new Dictionary<int, Location>();
        foreach (var it in root.GetProperty("Items").EnumerateArray())
        {
            var cat = I(it, "Category");
            if (cat is 0 or 1 or 2)
            {
                var item = new Item
                {
                    Category = cat switch { 0 => SampleCategory.FinishedProduct, 1 => SampleCategory.RawMaterial, _ => SampleCategory.PackagingMaterial },
                    Name = S(it, "Name"), Code = S(it, "Code"), SopNumber = S(it, "SopNumber"),
                };
                itemById[I(it, "Id")] = item;
                db.Items.Add(item);
            }
            else if (cat == 3)
            {
                var loc = new Location { Category = SampleCategory.Water, Name = S(it, "Code"), Description = S(it, "Name"), Group = waterSystem, GroupRef = GroupFor(SampleCategory.Water, waterSystem) };
                waterByItemId[I(it, "Id")] = loc;
                db.Locations.Add(loc);
            }
        }

        foreach (var s in root.GetProperty("Specifications").EnumerateArray())
        {
            var itemId = I(s, "ItemId");
            var limit = new LimitConfig
            {
                TestDef = Test(S(s, "TestCode")),
                Alert = S(s, "AlertLimit"), Action = S(s, "ActionLimit"), Spec = S(s, "SpecLimit"),
            };
            if (itemById.TryGetValue(itemId, out var item)) limit.Item = item;
            else if (waterByItemId.TryGetValue(itemId, out var w)) limit.Location = w;
            else continue;
            db.Limits.Add(limit);
        }

        foreach (var w in root.GetProperty("WaterSamplingPoints").EnumerateArray())
        {
            var loc = new Location { Category = SampleCategory.Water, Name = S(w, "Code"), Description = S(w, "Location"), Group = waterSystem, GroupRef = GroupFor(SampleCategory.Water, waterSystem) };
            db.Locations.Add(loc);
            foreach (var code in w.GetProperty("AssignedTestCodes").EnumerateArray())
                db.Limits.Add(new LimitConfig { TestDef = Test(code.GetString()!), Location = loc });
        }

        var departments = root.GetProperty("Departments").EnumerateArray().ToDictionary(d => I(d, "Id"), d => (Name: S(d, "Name"), Class: S(d, "Class")));
        foreach (var r in root.GetProperty("Rooms").EnumerateArray())
        {
            var dept = departments.GetValueOrDefault(I(r, "DepartmentId"), (Name: "", Class: ""));
            db.Locations.Add(new Location
            {
                Category = SampleCategory.EnvironmentalMonitoring,
                Name = S(r, "Name"),
                Group = dept.Name,
                GroupRef = GroupFor(SampleCategory.EnvironmentalMonitoring, dept.Name, dept.Class),
                Grade = S(r, "GradeClassification"),
                Kind = "Room",
            });
        }

        var machines = root.GetProperty("Machines").EnumerateArray().ToDictionary(m => I(m, "Id"), m => S(m, "Name"));
        foreach (var machine in machines.Values) GroupFor(SampleCategory.AfterCleaning, machine); // every machine, even without parts yet
        var configs = root.GetProperty("MachinePartConfigurations").EnumerateArray().ToList();
        foreach (var p in root.GetProperty("MachineParts").EnumerateArray())
        {
            var partId = I(p, "Id");
            var partConfigs = configs.Where(c => I(c, "MachinePartId") == partId).ToList();
            var loc = new Location
            {
                Category = SampleCategory.AfterCleaning,
                Group = machines.GetValueOrDefault(I(p, "MachineId"), ""),
                GroupRef = GroupFor(SampleCategory.AfterCleaning, machines.GetValueOrDefault(I(p, "MachineId"), "")),
                Name = S(p, "Name"),
                SubType = partConfigs.Count > 0 ? S(partConfigs[0], "TestType") : "",
            };
            db.Locations.Add(loc);
            foreach (var c in partConfigs)
                db.Limits.Add(new LimitConfig
                {
                    TestDef = Test(S(c, "TestCode")), Location = loc, SampleType = S(c, "TestType"),
                    Alert = S(c, "AlertLimit"), Action = S(c, "ActionLimit"), Spec = S(c, "SpecLimit"),
                });
        }

        db.SaveChanges();
    }
}
