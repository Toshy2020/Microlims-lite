namespace MicroLimsLite.Core;

/// <summary>Column index (0-based) in the sheet for each target field; null = not imported.</summary>
public record ImportMapping(int? Machine, int? MachineCode, int? Department, int? Part, int? PartCode, int? Method);

/// <param name="ScopeMachineId">When set, every row goes to this machine (import started from the machine page).</param>
public record ImportOptions(bool CreateMachines, bool SkipExisting, bool UpdateMethod, int TestDefId, int? ScopeMachineId = null);

/// <param name="MapToMachine">Sheet machine key (see <see cref="SheetMachine.Key"/>) to an existing machine id.</param>
/// <param name="InactiveMachines">Existing inactive machine id to "activate" or "skip".</param>
public record ImportDecisions(Dictionary<string, int>? MapToMachine = null, Dictionary<int, string>? InactiveMachines = null);

public record PlanMachine(int Id, string Name, string Code, bool IsActive, int? DepartmentId);
public record PlanPart(int Id, int MachineId, string Name, string Code, string Method);
public record PlanDepartment(int Id, string Name);

public enum RowOutcome { NewPart, UpdatesMethod, DuplicateSkip, SkippedInactive, NeedsDecision, Error }

public record PlanRow(int Index, int SheetRow, string Machine, string MachineCode, string Department, string Part, string PartCode, string Method,
    RowOutcome Outcome, string MachineState, int? MachineId, string? NewMachineKey, int? ExistingPartId, bool TwoTestRows, string Message, string Warning, string SheetMachineKey);

/// <summary>One distinct machine of the sheet and what it resolved to. State: Existing, Mapped, New, NameConflict or None.</summary>
public record SheetMachine(string Key, string Name, string Code, int Rows, string State, int? MatchedId, string? MatchedName, bool MatchedInactive, string? Decision);

public record PlannedMachine(string Key, string Name, string Code, int? DepartmentId);
public record MachineUpdate(int Id, string? Code, int? DepartmentId, bool Activate);

public record PlanSummary(int TotalRows, int NewParts, int UpdatedParts, int DuplicatesSkipped, int SkippedByDecision, int Errors, int NeedsDecision,
    int NewMachines, int RowsAddedToExisting, int TwoTestRows, int Warnings, int ImportCount, bool CanImport);

public record ImportPlan(List<PlanRow> Rows, List<SheetMachine> SheetMachines, List<PlannedMachine> NewMachines, List<MachineUpdate> MachineUpdates, PlanSummary Summary);

/// <summary>Pure planning of an "Import parts from Excel" run: classifies every row, nothing touches the database.</summary>
public static class PartImportPlanner
{
    private sealed class Part { public int? Id; public string Name = ""; public string Code = ""; public string Method = ""; }
    private sealed class Planned { public string Key = ""; public string Name = ""; public string Code = ""; public int? DepartmentId; public bool Used; }

    private static string K(string? s) => PartConfigService.NameKey(s);

    public static ImportPlan Plan(IReadOnlyList<string[]> sheetRows, IReadOnlyList<int> sheetRowNumbers, ImportMapping map, ImportOptions opt, ImportDecisions decisions,
        IReadOnlyList<PlanMachine> machines, IReadOnlyList<PlanPart> parts, IReadOnlyList<PlanDepartment> departments)
    {
        string Cell(string[] r, int? i) => i is { } c && c >= 0 && c < r.Length ? (r[c] ?? "").Trim() : "";
        var mapTo = decisions.MapToMachine ?? [];
        var inactive = decisions.InactiveMachines ?? [];
        var byId = machines.ToDictionary(m => m.Id);
        var partsOf = new Dictionary<string, List<Part>>(); // "e:{id}" or "n:{key}"
        foreach (var g in parts.GroupBy(p => p.MachineId))
            partsOf["e:" + g.Key] = g.Select(p => new Part { Id = p.Id, Name = p.Name, Code = p.Code, Method = p.Method }).ToList();
        var planned = new List<Planned>();
        var rows = new List<PlanRow>();
        var sheetMachines = new Dictionary<string, (string Name, string Code, int Rows, string State, int? Id, string? MName, bool Inactive, string? Decision)>();
        var updates = new Dictionary<int, (string? Code, int? Dept, bool Activate)>();
        var activatedBy = new HashSet<int>();

        int? DeptId(string text) => text.Length == 0 ? null : departments.FirstOrDefault(d => K(d.Name) == K(text))?.Id;

        for (var i = 0; i < sheetRows.Count; i++)
        {
            var r = sheetRows[i];
            var machineName = Cell(r, map.Machine);
            var machineCode = Cell(r, map.MachineCode);
            var dept = Cell(r, map.Department);
            var partName = Cell(r, map.Part);
            var partCode = Cell(r, map.PartCode);
            var methodText = Cell(r, map.Method);
            var method = PartMethods.Parse(methodText);
            var key = opt.ScopeMachineId is not null ? "" : machineCode.Length > 0 ? "c:" + K(machineCode) : "n:" + K(machineName);

            PlanRow Row(RowOutcome o, string state, int? machineId, string? newKey, string msg, int? existingPart = null, string warn = "") =>
                new(i, sheetRowNumbers[i], machineName, machineCode, dept, partName, partCode, method ?? methodText, o, state, machineId, newKey, existingPart,
                    method == PartMethods.SwabRinse && (o == RowOutcome.NewPart || o == RowOutcome.UpdatesMethod), msg, warn, key);

            // ---- required fields
            string? missing = null;
            if (opt.ScopeMachineId is null && machineName.Length == 0) missing = "Missing machine";
            else if (partName.Length == 0) missing = "Missing part";
            else if (methodText.Length == 0) missing = "Missing method";
            else if (method is null) missing = $"Unknown method '{methodText}'";
            if (missing is not null) { rows.Add(Row(RowOutcome.Error, "", null, null, missing)); continue; }

            // ---- resolve the machine
            PlanMachine? existing = null;
            string state;
            string? error = null;
            Planned? newMachine = null;
            if (opt.ScopeMachineId is { } sid)
            {
                existing = byId.GetValueOrDefault(sid) ?? throw new ValidationException("Machine not found.");
                state = "Existing";
            }
            else if (mapTo.TryGetValue(key, out var mid) && byId.TryGetValue(mid, out var mapped))
            {
                existing = mapped;
                state = "Mapped";
            }
            else
            {
                state = "New";
                if (machineCode.Length > 0)
                    existing = machines.FirstOrDefault(m => m.Code.Length > 0 && string.Equals(m.Code.Trim(), machineCode, StringComparison.OrdinalIgnoreCase));
                if (existing is not null) state = "Existing";
                else
                {
                    var byName = machines.FirstOrDefault(m => K(m.Name) == K(machineName));
                    if (byName is not null)
                    {
                        if (machineCode.Length == 0 || byName.Code.Length == 0 || string.Equals(byName.Code.Trim(), machineCode, StringComparison.OrdinalIgnoreCase))
                        {
                            existing = byName;
                            state = "Existing";
                        }
                        else
                        {
                            state = "NameConflict";
                            error = $"Machine name '{byName.Name}' already exists with code '{byName.Code}'. Add it to an existing machine instead.";
                        }
                    }
                }
                if (existing is null && error is null)
                {
                    newMachine = machineCode.Length > 0 ? planned.FirstOrDefault(p => p.Code.Length > 0 && string.Equals(p.Code, machineCode, StringComparison.OrdinalIgnoreCase))
                                                          : planned.FirstOrDefault(p => K(p.Name) == K(machineName));
                    if (newMachine is null && planned.FirstOrDefault(p => K(p.Name) == K(machineName)) is { } clash &&
                        !(machineCode.Length == 0 || clash.Code.Length == 0 || string.Equals(clash.Code, machineCode, StringComparison.OrdinalIgnoreCase)))
                    {
                        state = "NameConflict";
                        error = $"Machine name '{clash.Name}' is used with code '{clash.Code}' elsewhere in the sheet. Add it to an existing machine instead.";
                    }
                    else if (newMachine is null && !opt.CreateMachines)
                    {
                        error = $"Machine '{machineName}' does not exist (creating machines is turned off)";
                    }
                    else if (newMachine is null)
                    {
                        newMachine = new Planned { Key = key, Name = machineName, Code = machineCode, DepartmentId = DeptId(dept) };
                        planned.Add(newMachine);
                    }
                    if (newMachine is not null && newMachine.Code.Length == 0 && machineCode.Length > 0) newMachine.Code = machineCode;
                    if (newMachine is not null && newMachine.DepartmentId is null && DeptId(dept) is { } did) newMachine.DepartmentId = did;
                }
            }

            string? decision = null;
            if (existing is { IsActive: false } && opt.ScopeMachineId is null)
                decision = inactive.GetValueOrDefault(existing.Id);
            if (key.Length > 0)
            {
                sheetMachines.TryGetValue(key, out var sm);
                sheetMachines[key] = (sm.Name ?? machineName, sm.Code ?? machineCode, sm.Rows + 1, error is not null && state != "NameConflict" ? "None" : state,
                    existing?.Id, existing?.Name, existing is { IsActive: false }, decision);
            }
            if (error is not null) { rows.Add(Row(RowOutcome.Error, state, null, null, error)); continue; }

            // ---- inactive machine
            if (existing is { IsActive: false } && opt.ScopeMachineId is null)
            {
                if (decision is null) { rows.Add(Row(RowOutcome.NeedsDecision, state, existing.Id, null, "Machine is inactive — needs your decision")); continue; }
                if (decision == "skip") { rows.Add(Row(RowOutcome.SkippedInactive, state, existing.Id, null, "Skipped — machine is inactive")); continue; }
            }

            // ---- duplicates and updates
            var pKey = existing is not null ? "e:" + existing.Id : "n:" + newMachine!.Key;
            if (!partsOf.TryGetValue(pKey, out var list)) partsOf[pKey] = list = [];
            var dup = list.FirstOrDefault(p => K(p.Name) == K(partName) || (partCode.Length > 0 && p.Code.Length > 0 && string.Equals(p.Code.Trim(), partCode, StringComparison.OrdinalIgnoreCase)));
            string warning = "";
            if (dept.Length > 0 && DeptId(dept) is null && (existing?.DepartmentId ?? newMachine?.DepartmentId) is null)
                warning = $"Unknown department '{dept}' — left empty";

            if (dup is not null)
            {
                if (dup.Id is not null && opt.UpdateMethod && dup.Method != method)
                {
                    rows.Add(Row(RowOutcome.UpdatesMethod, state, existing!.Id, null, $"Updates method {(dup.Method.Length > 0 ? dup.Method : "(none)")} to {method}", dup.Id, warning));
                    dup.Method = method!;
                    NoteMachine(existing);
                    continue;
                }
                if (dup.Id is null || opt.SkipExisting)
                {
                    rows.Add(Row(RowOutcome.DuplicateSkip, state, existing?.Id, newMachine?.Key, dup.Id is null ? "Duplicate part in the sheet — skip" : "Duplicate part — skip", dup.Id, warning));
                    continue;
                }
                rows.Add(Row(RowOutcome.Error, state, existing?.Id, newMachine?.Key, "Part already exists (turn on “Skip parts that already exist”)", dup.Id));
                continue;
            }

            list.Add(new Part { Name = partName, Code = partCode, Method = method! });
            if (newMachine is not null) newMachine.Used = true;
            else NoteMachine(existing!);
            rows.Add(Row(RowOutcome.NewPart, state, existing?.Id, newMachine?.Key, "", null, warning));

            void NoteMachine(PlanMachine m)
            {
                updates.TryGetValue(m.Id, out var u);
                var code = u.Code;
                if (code is null && opt.ScopeMachineId is null && state == "Existing" && m.Code.Length == 0 && machineCode.Length > 0) code = machineCode;
                var d = u.Dept;
                if (d is null && m.DepartmentId is null && DeptId(dept) is { } did) d = did;
                var activate = u.Activate || (!m.IsActive && decision == "activate");
                updates[m.Id] = (code, d, activate);
            }
        }

        var usedKeys = planned.Where(p => p.Used).Select(p => p.Key).ToHashSet();
        int Count(RowOutcome o) => rows.Count(r => r.Outcome == o);
        var newParts = Count(RowOutcome.NewPart);
        var updated = Count(RowOutcome.UpdatesMethod);
        var needs = Count(RowOutcome.NeedsDecision);
        var importCount = newParts + updated;
        var summary = new PlanSummary(rows.Count, newParts, updated, Count(RowOutcome.DuplicateSkip), Count(RowOutcome.SkippedInactive), Count(RowOutcome.Error), needs,
            usedKeys.Count, rows.Count(r => r.Outcome == RowOutcome.NewPart && r.MachineId is not null), rows.Count(r => r.TwoTestRows),
            rows.Count(r => r.Warning.Length > 0), importCount, needs == 0 && importCount > 0);
        return new ImportPlan(rows,
            sheetMachines.Select(kv => new SheetMachine(kv.Key, kv.Value.Name, kv.Value.Code, kv.Value.Rows, kv.Value.State, kv.Value.Id, kv.Value.MName, kv.Value.Inactive, kv.Value.Decision)).ToList(),
            planned.Where(p => p.Used).Select(p => new PlannedMachine(p.Key, p.Name, p.Code, p.DepartmentId)).ToList(),
            updates.Select(kv => new MachineUpdate(kv.Key, kv.Value.Code, kv.Value.Dept, kv.Value.Activate)).Where(u => u.Code is not null || u.DepartmentId is not null || u.Activate).ToList(),
            summary);
    }
}
