import { useMemo, useState } from "react";
import { Autocomplete, Button, Checkbox, FormControlLabel, Grid, MenuItem, TextField } from "@mui/material";
import type { Category, ResultFilter } from "../lib/types";
import { CATEGORIES, LOCATION_LABELS, PERIODS, STATUSES, periodRange, usesItem } from "../lib/format";
import { type MasterData, locationLabel } from "./common";

interface Props {
  value: ResultFilter;
  onChange: (f: ResultFilter) => void;
  md: MasterData;
  /** Show the full set of filters (search & reports) or the trend set. */
  mode?: "full" | "trend";
  period: string;
  onPeriodChange: (p: string) => void;
  /** Wider fields, for narrow containers. */
  dense?: boolean;
}

/** Shared filter panel for Search, Trends and Reports (ideas from MicroLIMS ReportFilterPanel / LocationCascadeFilter). */
export default function FilterPanel({ value: f, onChange, md, mode = "full", period, onPeriodChange, dense }: Props) {
  const w = (n: number) => (dense ? Math.min(12, n * 2) : n);
  const set = (patch: Partial<ResultFilter>) => onChange({ ...f, ...patch });
  const cat = f.category;
  const [showMore, setShowMore] = useState(false);

  const groups = useMemo(
    () => [...new Set(md.locations.filter((l) => l.category === cat && l.group).map((l) => l.group))].sort(),
    [md.locations, cat],
  );
  const grades = useMemo(() => [...new Set(md.locations.map((l) => l.grade).filter(Boolean))].sort(), [md.locations]);
  const items = md.items.filter((i) => i.category === cat);
  const locations = md.locations.filter((l) => l.category === cat && (!f.group || l.group === f.group));

  const setCategory = (c: Category | "") =>
    onChange({ ...f, category: c || undefined, itemId: undefined, locationId: undefined, itemIds: undefined, locationIds: undefined, group: undefined, testDefId: mode === "trend" ? undefined : f.testDefId });

  const subjectLabel = cat ? (usesItem(cat) ? (cat === "FinishedProduct" ? "Product" : "Material") : LOCATION_LABELS[cat].name) : "";

  return (
    <Grid container spacing={1.5} sx={{ alignItems: "center" }}>
      {mode === "full" && (
        <Grid size={{ xs: 12, md: w(3) }}>
          <TextField fullWidth label="Search text" placeholder="Sample ID, batch, room, organism…" value={f.q ?? ""}
            onChange={(e) => set({ q: e.target.value })} />
        </Grid>
      )}
      <Grid size={{ xs: 6, md: w(2) }}>
        <TextField select fullWidth label="Category" value={cat ?? ""} onChange={(e) => setCategory(e.target.value as Category)}>
          {mode === "full" && <MenuItem value="">All categories</MenuItem>}
          {CATEGORIES.map((c) => <MenuItem key={c.value} value={c.value}>{c.label}</MenuItem>)}
        </TextField>
      </Grid>
      {cat && !usesItem(cat) && (
        <Grid size={{ xs: 6, md: w(2) }}>
          <TextField select fullWidth label={LOCATION_LABELS[cat].group} value={f.group ?? ""}
            onChange={(e) => set({ group: e.target.value || undefined, locationId: undefined, locationIds: undefined })}>
            <MenuItem value="">All</MenuItem>
            {groups.map((g) => <MenuItem key={g} value={g}>{g}</MenuItem>)}
          </TextField>
        </Grid>
      )}
      {cat && mode === "full" && (
        <Grid size={{ xs: 6, md: w(2) }}>
          <Autocomplete
            options={usesItem(cat) ? items.map((i) => ({ id: i.id, label: `${i.name} (${i.code})` })) : locations.map((l) => ({ id: l.id, label: locationLabel(l) }))}
            value={(() => {
              const id = usesItem(cat) ? f.itemId : f.locationId;
              if (!id) return null;
              const it = usesItem(cat) ? items.find((i) => i.id === id) : locations.find((l) => l.id === id);
              return it ? { id, label: "code" in it ? `${it.name} (${it.code})` : locationLabel(it) } : null;
            })()}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            onChange={(_, v) => set(usesItem(cat) ? { itemId: v?.id } : { locationId: v?.id })}
            renderInput={(p) => <TextField {...p} label={subjectLabel} />}
            size="small"
          />
        </Grid>
      )}
      {cat && mode === "trend" && (
        <Grid size={{ xs: 12, md: w(4) }}>
          <Autocomplete
            multiple
            limitTags={2}
            options={usesItem(cat) ? items.map((i) => ({ id: i.id, label: `${i.name} (${i.code})` })) : locations.map((l) => ({ id: l.id, label: locationLabel(l) }))}
            value={(usesItem(cat) ? f.itemIds ?? [] : f.locationIds ?? []).map((id) => {
              const it = usesItem(cat) ? items.find((i) => i.id === id) : md.locations.find((l) => l.id === id);
              return { id, label: it ? ("code" in it ? `${it.name} (${it.code})` : locationLabel(it)) : String(id) };
            })}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            onChange={(_, v) => set(usesItem(cat) ? { itemIds: v.map((x) => x.id) } : { locationIds: v.map((x) => x.id) })}
            renderInput={(p) => <TextField {...p} label={`${subjectLabel}s (empty = all)`} />}
            size="small"
          />
        </Grid>
      )}
      <Grid size={{ xs: 6, md: w(2) }}>
        <TextField select fullWidth label="Test" value={f.testDefId ?? ""} required={mode === "trend"}
          onChange={(e) => set({ testDefId: e.target.value ? Number(e.target.value)  : undefined }} slotProps={{ inputLabel: { shrink: true } }}>
          {mode === "full" && <MenuItem value="">All tests</MenuItem>}
          {md.tests.filter((t) => mode === "full" || t.kind === "Count").map((t) => <MenuItem key={t.id} value={t.id}>{t.code}</MenuItem>)}
        </TextField>
      </Grid>
      <Grid size={{ xs: 6, md: w(mode === "trend" ? 2 : 1.5) }}>
        <TextField select fullWidth label="Period" value={period}
          onChange={(e) => { onPeriodChange(e.target.value); if (e.target.value !== "custom") onChange({ ...f, ...periodRange(e.target.value), ...(e.target.value === "all" ? { from: undefined, to: undefined } : {}) }); }}>
          {PERIODS.map((p) => <MenuItem key={p.key} value={p.key}>{p.label}</MenuItem>)}
        </TextField>
      </Grid>
      {period === "custom" && (
        <>
          <Grid size={{ xs: 6, md: w(1.5) }}>
            <TextField fullWidth type="date" label="From" value={f.from ?? ""} onChange={(e) => set({ from: e.target.value || undefined })} slotProps={{ inputLabel: { shrink: true } }} />
          </Grid>
          <Grid size={{ xs: 6, md: w(1.5) }}>
            <TextField fullWidth type="date" label="To" value={f.to ?? ""} onChange={(e) => set({ to: e.target.value || undefined })} slotProps={{ inputLabel: { shrink: true } }} />
          </Grid>
        </>
      )}
      {mode === "full" && (
        <>
          <Grid size={{ xs: 6, md: "auto" }}>
            <FormControlLabel control={<Checkbox checked={!!f.excursionsOnly} onChange={(e) => set({ excursionsOnly: e.target.checked, status: undefined })} />} label="Excursions only" />
          </Grid>
          <Grid size={{ xs: 6, md: "auto" }}>
            <Button size="small" onClick={() => setShowMore((s) => !s)}>{showMore ? "Fewer filters" : "More filters"}</Button>
          </Grid>
          {showMore && (
            <>
              <Grid size={{ xs: 6, md: w(2) }}>
                <TextField select fullWidth label="Flag" value={f.status ?? ""} onChange={(e) => set({ status: (e.target.value || undefined) as ResultFilter["status"], excursionsOnly: false })}>
                  <MenuItem value="">Any</MenuItem>
                  {STATUSES.map((s) => <MenuItem key={s.value} value={s.value}>{s.label}</MenuItem>)}
                </TextField>
              </Grid>
              <Grid size={{ xs: 6, md: w(2) }}>
                <TextField select fullWidth label="Review" value={f.reviewState ?? ""} onChange={(e) => set({ reviewState: (e.target.value || undefined) as ResultFilter["reviewState"] })}>
                  <MenuItem value="">Any</MenuItem>
                  <MenuItem value="Entered">Not reviewed</MenuItem>
                  <MenuItem value="Reviewed">Reviewed</MenuItem>
                </TextField>
              </Grid>
              <Grid size={{ xs: 6, md: w(2) }}>
                <TextField select fullWidth label="Grade" value={f.grade ?? ""} onChange={(e) => set({ grade: e.target.value || undefined })}>
                  <MenuItem value="">Any</MenuItem>
                  {grades.map((g) => <MenuItem key={g} value={g}>Grade {g}</MenuItem>)}
                </TextField>
              </Grid>
              <Grid size={{ xs: 6, md: w(2) }}>
                <TextField fullWidth label="Analyst (username)" value={f.analyst ?? ""} onChange={(e) => set({ analyst: e.target.value || undefined })} />
              </Grid>
              <Grid size={{ xs: 6, md: w(2) }}>
                <TextField fullWidth label="Supplier" value={f.supplier ?? ""} onChange={(e) => set({ supplier: e.target.value || undefined })} />
              </Grid>
            </>
          )}
        </>
      )}
    </Grid>
  );
}
