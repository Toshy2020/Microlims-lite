using Microsoft.EntityFrameworkCore;

namespace MicroLimsLite.Core;

public record ImportResult(int PartsCreated, int PartsUpdated, int MachinesCreated, int MachinesUpdated, int TestRowsCreated, PlanSummary Summary);

/// <summary>Plans an import against the current database and commits it in one transaction.</summary>
public static class PartImportService
{
    public static ImportPlan BuildPlan(LabDbContext db, IReadOnlyList<string[]> rows, IReadOnlyList<int> rowNumbers, ImportMapping map, ImportOptions opt, ImportDecisions decisions)
    {
        if (opt.ScopeMachineId is null && map.Machine is null) throw new ValidationException("Match the Machine column.");
        if (map.Part is null) throw new ValidationException("Match the Part column.");
        if (map.Method is null) throw new ValidationException("Match the Method column.");
        var machines = db.Groups.AsNoTracking().Where(g => g.Category == SampleCategory.AfterCleaning)
            .Select(g => new PlanMachine(g.Id, g.Name, g.Code, g.IsActive, g.DepartmentId)).ToList();
        var parts = db.Locations.AsNoTracking().Where(l => l.Category == SampleCategory.AfterCleaning && l.GroupId != null)
            .Select(l => new PlanPart(l.Id, l.GroupId!.Value, l.Name, l.Code, l.SubType)).ToList();
        var departments = db.Groups.AsNoTracking().Where(g => g.Category == SampleCategory.EnvironmentalMonitoring)
            .Select(g => new PlanDepartment(g.Id, g.Name)).ToList();
        return PartImportPlanner.Plan(rows, rowNumbers, map, opt, decisions, machines, parts, departments);
    }

    /// <summary>Re-runs the plan on the server (client numbers are never trusted) and writes everything or nothing.</summary>
    public static ImportResult Commit(LabDbContext db, IReadOnlyList<string[]> rows, IReadOnlyList<int> rowNumbers, ImportMapping map, ImportOptions opt, ImportDecisions decisions)
    {
        if (db.Tests.Find(opt.TestDefId) is null) throw new ValidationException("Choose the test to use for new parts.");
        var plan = BuildPlan(db, rows, rowNumbers, map, opt, decisions);
        if (plan.Summary.NeedsDecision > 0) throw new ValidationException("Decide what to do with the inactive machines first.");
        if (plan.Summary.ImportCount == 0) throw new ValidationException("There is nothing to import.");

        using var tx = db.Database.BeginTransaction();
        try
        {
            var created = plan.NewMachines.ToDictionary(m => m.Key, m =>
                db.Groups.Add(new LocationGroup { Category = SampleCategory.AfterCleaning, Name = m.Name, Code = m.Code, DepartmentId = m.DepartmentId, IsActive = true }).Entity);
            var existingIds = plan.Rows.Where(r => r.Outcome is RowOutcome.NewPart or RowOutcome.UpdatesMethod && r.MachineId is not null).Select(r => r.MachineId!.Value)
                .Concat(plan.MachineUpdates.Select(u => u.Id)).Distinct().ToList();
            var existing = db.Groups.Where(g => existingIds.Contains(g.Id)).ToDictionary(g => g.Id);
            foreach (var u in plan.MachineUpdates)
            {
                var g = existing[u.Id];
                if (u.Code is not null) g.Code = u.Code;
                if (u.DepartmentId is not null && g.DepartmentId is null) g.DepartmentId = u.DepartmentId;
                if (u.Activate) g.IsActive = true;
            }
            var partIds = plan.Rows.Where(r => r.Outcome == RowOutcome.UpdatesMethod).Select(r => r.ExistingPartId!.Value).ToList();
            var existingParts = db.Locations.Where(l => partIds.Contains(l.Id)).ToDictionary(l => l.Id);
            int made = 0, updated = 0, testRows = 0;
            foreach (var r in plan.Rows)
            {
                if (r.Outcome is not (RowOutcome.NewPart or RowOutcome.UpdatesMethod)) continue;
                var machine = r.NewMachineKey is not null ? created[r.NewMachineKey] : existing[r.MachineId!.Value];
                if (r.Outcome == RowOutcome.NewPart)
                {
                    PartConfigService.SavePart(db, machine!, null, new PartInput(r.Part, r.PartCode, r.Method, opt.TestDefId, "", "", true), saveChanges: false);
                    made++;
                    testRows += PartMethods.SampleTypes(r.Method).Count;
                }
                else if (r.Outcome == RowOutcome.UpdatesMethod)
                {
                    PartConfigService.ChangeMethod(db, machine!, existingParts[r.ExistingPartId!.Value], r.Method, opt.TestDefId, saveChanges: false);
                    updated++;
                }
            }
            db.SaveChanges();
            tx.Commit();
            return new ImportResult(made, updated, created.Count, plan.MachineUpdates.Count, testRows, plan.Summary);
        }
        catch
        {
            tx.Rollback();
            db.ChangeTracker.Clear();
            throw;
        }
    }
}
