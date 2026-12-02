import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert, Autocomplete, Box, Button, Checkbox, Grid, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow,
  TextField, ToggleButton, ToggleButtonGroup, Typography,
} from "@mui/material";
import { api } from "../lib/api";
import type { ApplicableTest, Category, Location, ResultStatus } from "../lib/types";
import { CATEGORIES, EM_SAMPLE_TYPES, LOCATION_LABELS, isoDate, isoDateTime, usesItem } from "../lib/format";
import { type GridRow, buildGridRows, gridEntries } from "../lib/grid";
import { PageCard, PageHeader, StatusChip, locationLabel, useMasterData } from "../components/common";
import SampleDialog from "../components/SampleDialog";

interface Saved { id: number; sampleNo: string; location?: string; results: { id: number; code: string; rawValue: string; status: ResultStatus }[] }

export default function EnterResultsPage() {
  const md = useMasterData();
  const [category, setCategory] = useState<Category>("EnvironmentalMonitoring");
  const [mode, setMode] = useState<"single" | "grid">("grid");
  const [saved, setSaved] = useState<Saved[] | null>(null);
  const [openSample, setOpenSample] = useState<number | null>(null);

  const changeCategory = (c: Category | null) => {
    if (!c) return;
    setCategory(c);
    setSaved(null);
    setMode(usesItem(c) ? "single" : "grid");
  };

  return (
    <>
      <PageHeader title="Enter Results" subtitle="Results are flagged automatically against the configured limits when you save." />
      <PageCard>
        <Stack direction={{ xs: "column", md: "row" }} spacing={2} sx={{ alignItems: { md: "center" } }}>
          <ToggleButtonGroup exclusive value={category} onChange={(_, v) => changeCategory(v)} size="small" color="primary">
            {CATEGORIES.map((c) => <ToggleButton key={c.value} value={c.value}>{c.short}</ToggleButton>)}
          </ToggleButtonGroup>
          {!usesItem(category) && (
            <ToggleButtonGroup exclusive value={mode} onChange={(_, v) => v && (setMode(v), setSaved(null))} size="small">
              <ToggleButton value="grid">Grid (many locations)</ToggleButton>
              <ToggleButton value="single">Single sample</ToggleButton>
            </ToggleButtonGroup>
          )}
        </Stack>
      </PageCard>

      {saved ? (
        <PageCard title="Saved" actions={<Button variant="contained" onClick={() => setSaved(null)}>Enter more results</Button>}>
          <Alert severity="success" sx={{ mb: 2 }}>{saved.length} sample(s) saved.</Alert>
          <Box sx={{ overflowX: "auto" }}><Table size="small">
            <TableHead><TableRow><TableCell>Sample ID</TableCell><TableCell>Location</TableCell><TableCell>Test</TableCell><TableCell>Result</TableCell><TableCell>Flag</TableCell></TableRow></TableHead>
            <TableBody>
              {saved.flatMap((s) => s.results.map((r) => (
                <TableRow key={r.id} hover sx={{ cursor: "pointer" }} onClick={() => setOpenSample(s.id)}>
                  <TableCell>{s.sampleNo}</TableCell><TableCell>{s.location ?? ""}</TableCell>
                  <TableCell>{r.code}</TableCell><TableCell><b>{r.rawValue}</b></TableCell><TableCell><StatusChip status={r.status} /></TableCell>
                </TableRow>
              )))}
            </TableBody>
          </Table></Box>
        </PageCard>
      ) : mode === "grid" && !usesItem(category) ? (
        <GridEntry key={category} category={category} md={md} onSaved={setSaved} />
      ) : (
        <SingleEntry key={category} category={category} md={md} onSaved={(s) => setSaved([s])} />
      )}
      <SampleDialog sampleId={openSample} onClose={() => setOpenSample(null)} />
    </>
  );
}

function CommonDates({ category, v, set }: { category: Category; v: DatesState; set: (p: Partial<DatesState>) => void }) {
  return (
    <>
      <Grid size={{ xs: 6, md: 3 }}>
        <TextField fullWidth required type="datetime-local" label="Sampled at" value={v.sampledAt} onChange={(e) => set({ sampledAt: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
      </Grid>
      {category === "AfterCleaning" && (
        <Grid size={{ xs: 6, md: 2 }}>
          <TextField fullWidth type="date" label="Cleaning date" value={v.cleaningDate} onChange={(e) => set({ cleaningDate: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
        </Grid>
      )}
      <Grid size={{ xs: 6, md: 2 }}>
        <TextField fullWidth type="date" label="Test date" value={v.testDate} onChange={(e) => set({ testDate: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
      </Grid>
      <Grid size={{ xs: 6, md: 2 }}>
        <TextField fullWidth type="date" label="Read date" value={v.readDate} onChange={(e) => set({ readDate: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
      </Grid>
    </>
  );
}

interface DatesState { sampledAt: string; cleaningDate: string; testDate: string; readDate: string }
const initialDates = (): DatesState => ({ sampledAt: isoDateTime(new Date()), cleaningDate: "", testDate: isoDate(new Date()), readDate: "" });
const orNull = (s: string) => (s ? s : null);

function ResultInput({ test, value, onChange, inputRef, onEnter }: {
  test: ApplicableTest; value: string; onChange: (v: string) => void;
  inputRef?: (el: HTMLInputElement | null) => void; onEnter?: () => void;
}) {
  if (test.kind === "PresenceAbsence")
    return (
      <TextField select value={value} onChange={(e) => onChange(e.target.value)} sx={{ minWidth: 130 }} inputRef={inputRef}>
        <MenuItem value="">–</MenuItem>
        <MenuItem value="Absent">Absent</MenuItem>
        <MenuItem value="Present">Present</MenuItem>
      </TextField>
    );
  return (
    <TextField value={value} onChange={(e) => onChange(e.target.value)} placeholder="e.g. 3, <1, TNTC" sx={{ width: 140 }}
      inputRef={inputRef} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onEnter?.(); } }} />
  );
}

const limitsText = (t: ApplicableTest) =>
  [t.alert && `Alert ${t.alert}`, t.action && `Action ${t.action}`, t.spec && `Spec ${t.spec}`].filter(Boolean).join(" · ") || "No limits set";

function SingleEntry({ category, md, onSaved }: { category: Category; md: ReturnType<typeof useMasterData>; onSaved: (s: Saved) => void }) {
  const isItem = usesItem(category);
  const [subjectId, setSubjectId] = useState<number | null>(null);
  const [tests, setTests] = useState<ApplicableTest[]>([]);
  const [values, setValues] = useState<Record<number, string>>({});
  const [organisms, setOrganisms] = useState<Record<number, string>>({});
  const [include, setInclude] = useState<Record<number, boolean>>({});
  const [batchLot, setBatchLot] = useState("");
  const [supplier, setSupplier] = useState("");
  const [position, setPosition] = useState("");
  const [sampleType, setSampleType] = useState("");
  const [comments, setComments] = useState("");
  const [dates, setDates] = useState(initialDates);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const options = isItem
    ? md.items.filter((i) => i.category === category && i.isActive).map((i) => ({ id: i.id, label: `${i.name} (${i.code})` }))
    : md.locations.filter((l) => l.category === category && l.isActive).map((l) => ({ id: l.id, label: locationLabel(l) }));
  const location = !isItem ? md.locations.find((l) => l.id === subjectId) : undefined;
  const positions = location?.positions ? location.positions.split(",").map((p) => p.trim()) : [];

  useEffect(() => {
    if (!subjectId) return setTests([]);
    const q = isItem ? `itemId=${subjectId}` : `locationId=${subjectId}`;
    api.get<ApplicableTest[]>(`/api/entry-template?${q}`).then((t) => {
      setTests(t);
      setValues({});
      setOrganisms({});
      setInclude(Object.fromEntries(t.map((x) => [x.testDefId, true])));
      if (isItem) setSupplier(md.items.find((i) => i.id === subjectId)?.supplier ?? "");
      if (category === "AfterCleaning") setSampleType(md.locations.find((l) => l.id === subjectId)?.subType ?? "");
    });
  }, [subjectId, isItem, category, md.items, md.locations]);

  const visible = tests.filter((t) => category !== "EnvironmentalMonitoring" || !sampleType || !t.sampleType || t.sampleType === sampleType);

  const save = async () => {
    setError("");
    const results = visible
      .filter((t) => include[t.testDefId] && (values[t.testDefId] ?? "").trim() !== "")
      .map((t) => ({ testDefId: t.testDefId, rawValue: values[t.testDefId], testDate: orNull(dates.testDate), readDate: orNull(dates.readDate), organismText: organisms[t.testDefId] ?? "" }));
    if (!subjectId) return setError(`Choose a ${isItem ? "product / material" : "location"}.`);
    if (results.length === 0) return setError("Enter at least one result.");
    setBusy(true);
    try {
      const s = await api.post<Saved>("/api/samples", {
        category, itemId: isItem ? subjectId : null, locationId: isItem ? null : subjectId,
        sampledAt: dates.sampledAt, cleaningDate: orNull(dates.cleaningDate),
        batchLot, supplier, samplingPosition: position, sampleType, comments, results,
      });
      onSaved({ ...s, location: options.find((o) => o.id === subjectId)?.label });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageCard title="Sample details">
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <Grid container spacing={1.5} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, md: 4 }}>
          <Autocomplete options={options} value={options.find((o) => o.id === subjectId) ?? null} onChange={(_, v) => setSubjectId(v?.id ?? null)}
            isOptionEqualToValue={(a, b) => a.id === b.id} size="small"
            renderInput={(p) => <TextField {...p} required label={isItem ? (category === "FinishedProduct" ? "Product" : "Raw material") : LOCATION_LABELS[category].name} />} />
        </Grid>
        {isItem && (
          <Grid size={{ xs: 6, md: 2 }}>
            <TextField fullWidth required label="Batch / lot no." value={batchLot} onChange={(e) => setBatchLot(e.target.value)} />
          </Grid>
        )}
        {category === "RawMaterial" && (
          <Grid size={{ xs: 6, md: 2 }}>
            <TextField fullWidth label="Supplier" value={supplier} onChange={(e) => setSupplier(e.target.value)} />
          </Grid>
        )}
        {category === "EnvironmentalMonitoring" && (
          <>
            <Grid size={{ xs: 6, md: 2 }}>
              <TextField select fullWidth label="Sample type" value={sampleType} onChange={(e) => setSampleType(e.target.value)}>
                <MenuItem value="">Any</MenuItem>
                {EM_SAMPLE_TYPES.map((t) => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}
              </TextField>
            </Grid>
            <Grid size={{ xs: 6, md: 2 }}>
              <Autocomplete freeSolo options={positions} value={position} onInputChange={(_, v) => setPosition(v)} size="small"
                renderInput={(p) => <TextField {...p} label="Sampling position" />} />
            </Grid>
          </>
        )}
        {category === "AfterCleaning" && (
          <Grid size={{ xs: 6, md: 2 }}>
            <TextField select fullWidth label="Swab / rinse" value={sampleType} onChange={(e) => setSampleType(e.target.value)}>
              <MenuItem value="">–</MenuItem><MenuItem value="Swab">Swab</MenuItem><MenuItem value="Rinse">Rinse</MenuItem>
            </TextField>
          </Grid>
        )}
        <CommonDates category={category} v={dates} set={(p) => setDates((d) => ({ ...d, ...p }))} />
        <Grid size={12}>
          <TextField fullWidth label="Comments" value={comments} onChange={(e) => setComments(e.target.value)} />
        </Grid>
      </Grid>

      {subjectId && (
        <>
          <Typography variant="subtitle1" sx={{ mb: 1 }}>Results</Typography>
          <Box sx={{ overflowX: "auto" }}><Table size="small">
            <TableHead><TableRow><TableCell padding="checkbox" /><TableCell>Test</TableCell><TableCell>Limits</TableCell><TableCell>Result</TableCell><TableCell>Unit</TableCell><TableCell>Organism (if identified)</TableCell></TableRow></TableHead>
            <TableBody>
              {visible.map((t) => (
                <TableRow key={`${t.testDefId}-${t.sampleType}`}>
                  <TableCell padding="checkbox"><Checkbox checked={!!include[t.testDefId]} onChange={(e) => setInclude({ ...include, [t.testDefId]: e.target.checked })} /></TableCell>
                  <TableCell><b>{t.code}</b><br /><Typography variant="caption" color="text.secondary">{t.name}</Typography></TableCell>
                  <TableCell><Typography variant="caption">{limitsText(t)}</Typography></TableCell>
                  <TableCell><ResultInput test={t} value={values[t.testDefId] ?? ""} onChange={(v) => setValues({ ...values, [t.testDefId]: v })} /></TableCell>
                  <TableCell>{t.unit}</TableCell>
                  <TableCell>
                    <Autocomplete freeSolo size="small" sx={{ minWidth: 200 }} options={md.organisms.map((o) => o.scientificName)}
                      value={organisms[t.testDefId] ?? ""} onInputChange={(_, v) => setOrganisms({ ...organisms, [t.testDefId]: v })}
                      renderInput={(p) => <TextField {...p} />} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table></Box>
          <Box sx={{ mt: 2, textAlign: "right" }}>
            <Button variant="contained" size="large" onClick={save} disabled={busy}>Save results</Button>
          </Box>
        </>
      )}
    </PageCard>
  );
}

function GridEntry({ category, md, onSaved }: { category: Category; md: ReturnType<typeof useMasterData>; onSaved: (s: Saved[]) => void }) {
  const labels = LOCATION_LABELS[category];
  const groups = useMemo(() => [...new Set(md.locations.filter((l) => l.category === category && l.isActive).map((l) => l.group))].sort(), [md.locations, category]);
  const [group, setGroup] = useState("");
  const [sampleType, setSampleType] = useState("");
  const [template, setTemplate] = useState<{ location: Location; tests: ApplicableTest[] }[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [comments, setComments] = useState("");
  const [dates, setDates] = useState(initialDates);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    if (!group) return setTemplate([]);
    api.get<{ location: Location; tests: ApplicableTest[] }[]>(`/api/grid-template?category=${category}&group=${encodeURIComponent(group)}`)
      .then((t) => { setTemplate(t); setValues({}); });
  }, [group, category]);

  const rows: GridRow[] = useMemo(() => buildGridRows(template, category === "EnvironmentalMonitoring" ? sampleType : undefined), [template, sampleType, category]);
  const filled = gridEntries(rows, values).length;

  const save = async () => {
    setError("");
    const entries = gridEntries(rows, values);
    if (entries.length === 0) return setError("Enter at least one result.");
    setBusy(true);
    try {
      const s = await api.post<Saved[]>("/api/samples/grid", {
        category, sampledAt: dates.sampledAt, cleaningDate: orNull(dates.cleaningDate), testDate: orNull(dates.testDate), readDate: orNull(dates.readDate),
        sampleType: category === "EnvironmentalMonitoring" ? sampleType : null, comments, entries,
      });
      onSaved(s);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageCard title={`Grid entry · ${labels.plural}`}>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <Grid container spacing={1.5} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, md: 3 }}>
          <TextField select fullWidth required label={labels.group} value={group} onChange={(e) => setGroup(e.target.value)}>
            {groups.map((g) => <MenuItem key={g} value={g}>{g || "(no group)"}</MenuItem>)}
          </TextField>
        </Grid>
        {category === "EnvironmentalMonitoring" && (
          <Grid size={{ xs: 6, md: 2 }}>
            <TextField select fullWidth label="Sample type" value={sampleType} onChange={(e) => setSampleType(e.target.value)}>
              <MenuItem value="">Any</MenuItem>
              {EM_SAMPLE_TYPES.map((t) => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}
            </TextField>
          </Grid>
        )}
        <CommonDates category={category} v={dates} set={(p) => setDates((d) => ({ ...d, ...p }))} />
        <Grid size={12}>
          <TextField fullWidth label="Comments (applied to every sample)" value={comments} onChange={(e) => setComments(e.target.value)} />
        </Grid>
      </Grid>

      {group && rows.length === 0 && <Alert severity="info">No active {labels.plural.toLowerCase()} in this {labels.group.toLowerCase()}.</Alert>}
      {rows.length > 0 && (
        <>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            Type each result and press <b>Enter</b> to move down. Leave blank to skip. Counts accept numbers, “&lt;1” or “TNTC”.
          </Typography>
          <Box sx={{ overflowX: "auto" }}><Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>{labels.name}</TableCell>
                {category === "EnvironmentalMonitoring" && <TableCell>Grade</TableCell>}
                {category === "EnvironmentalMonitoring" && <TableCell>Position</TableCell>}
                {category === "AfterCleaning" && <TableCell>Swab / rinse</TableCell>}
                <TableCell>Test</TableCell><TableCell>Limits</TableCell><TableCell>Result</TableCell><TableCell>Unit</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((r, i) => (
                <TableRow key={r.key} sx={{ bgcolor: values[r.key] ? "rgba(42,120,214,.05)" : undefined }}>
                  <TableCell><b>{r.location.name}</b></TableCell>
                  {category === "EnvironmentalMonitoring" && <TableCell>{r.location.grade}</TableCell>}
                  {category === "EnvironmentalMonitoring" && <TableCell>{r.position}</TableCell>}
                  {category === "AfterCleaning" && <TableCell>{r.test.sampleType || r.location.subType}</TableCell>}
                  <TableCell>{r.test.code}</TableCell>
                  <TableCell><Typography variant="caption">{limitsText(r.test)}</Typography></TableCell>
                  <TableCell>
                    <ResultInput test={r.test} value={values[r.key] ?? ""} onChange={(v) => setValues((x) => ({ ...x, [r.key]: v }))}
                      inputRef={(el) => { inputs.current[i] = el; }} onEnter={() => inputs.current[i + 1]?.focus()} />
                  </TableCell>
                  <TableCell>{r.test.unit}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table></Box>
          <Stack direction="row" spacing={2} sx={{ mt: 2, justifyContent: "flex-end", alignItems: "center" }}>
            <Typography variant="body2" color="text.secondary">{filled} result(s) entered</Typography>
            <Button variant="contained" size="large" onClick={save} disabled={busy || filled === 0}>Save {filled} result(s)</Button>
          </Stack>
        </>
      )}
    </PageCard>
  );
}
