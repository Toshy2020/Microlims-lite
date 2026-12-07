import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  Alert, Box, Button, Chip, Grid, MenuItem, Paper, Stack, Tab, Table, TableBody, TableCell, TableContainer, TableHead,
  TablePagination, TableRow, Tabs, TextField, Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import { api } from "../lib/api";
import { hasValue } from "../lib/readings";
import type { Page, PendingRow, ResultStatus, SampleFilter, SampleRow } from "../lib/types";
import { GROUP_LABELS, LOCATION_LABELS, SAMPLE_STATUSES, WORK_AREAS, categoryShort, fmtDateTime, isoDate, sampleTypeLabel, usesItem } from "../lib/format";
import { PageCard, PageHeader, SampleStatusChip, StatusChip, useMasterData } from "../components/common";
import RunEntry from "../components/RunMatrix";
import SampleDialog, { LivePreview, ResultValueInput, toEntry } from "../components/SampleDialog";

type Tile = { key: string; label: string; filter: Partial<SampleFilter>; count: (c: Record<string, number>) => number };
const TILES: Tile[] = [
  { key: "open", label: "Open (waiting)", filter: { openOnly: true }, count: (c) => (c.NeedsPreparation ?? 0) + (c.Received ?? 0) + (c.InTesting ?? 0) },
  ...SAMPLE_STATUSES.map((s) => ({ key: s.value, label: s.label, filter: { status: s.value }, count: (c: Record<string, number>) => c[s.value] ?? 0 })),
  { key: "all", label: "All", filter: {}, count: (c) => Object.values(c).reduce((a, b) => a + b, 0) },
];

/** Workspace per lab area (after the MicroLIMS Receiving & Testing workspace, without testing workflows). */
export default function WorkspacePage() {
  const { area: areaKey } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const area = WORK_AREAS.find((a) => a.key === areaKey) ?? WORK_AREAS[0];
  const md = useMasterData();
  const [tab, setTab] = useState<"register" | "grid">("register");
  const [tile, setTile] = useState("open");
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [data, setData] = useState<{ page: Page<SampleRow>; counts: Record<string, number> } | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  /** Water / EM / After Cleaning runs with tests waiting go straight to the result matrix. */
  const enterResults = (id: number) => { setOpen(null); setFocus(id); setTab("grid"); };
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => { setTile("open"); setGroup(""); setPage(0); setTab("register"); setFocus(null); setNotice((location.state as { notice?: string } | null)?.notice ?? ""); }, [area.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const isLocationArea = !usesItem(area.categories[0]);
  const groups = useMemo(
    () => [...new Set(md.locations.filter((l) => area.categories.includes(l.category)).map((l) => l.group).filter(Boolean))].sort(),
    [md.locations, area],
  );

  const baseFilter: SampleFilter = useMemo(() => ({
    categories: area.categories, q: q || undefined, group: group || undefined, from: from || undefined, to: to || undefined,
  }), [area, q, group, from, to]);

  const load = useCallback(() => {
    const t = TILES.find((x) => x.key === tile)!;
    api.post<{ page: Page<SampleRow>; counts: Record<string, number> }>("/api/samples/register", { filter: { ...baseFilter, ...t.filter }, page: page + 1, pageSize })
      .then((d) => { setData(d); setError(""); })
      .catch((e) => setError(e.message));
  }, [baseFilter, tile, page, pageSize]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load, reloadKey]);

  const refresh = () => setReloadKey((k) => k + 1);

  return (
    <>
      <PageHeader title="Workspace" subtitle="Receive samples, then enter their results when they are ready."
        actions={<Button variant="contained" startIcon={<AddIcon />} onClick={() => navigate(`/workspace/receive?type=${area.key}`)}>Receive samples</Button>} />
      <Paper sx={{ mb: 2 }}>
        <Tabs value={area.key} onChange={(_, v) => navigate(`/workspace/${v}`)} variant="scrollable" allowScrollButtonsMobile>
          {WORK_AREAS.map((a) => <Tab key={a.key} value={a.key} label={a.label} />)}
        </Tabs>
      </Paper>

      {notice && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setNotice("")}>{notice}</Alert>}
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      <Grid container spacing={1.5} sx={{ mb: 2 }}>
        {TILES.map((t) => {
          const active = tab === "register" && tile === t.key;
          const status = SAMPLE_STATUSES.find((s) => s.value === t.key);
          return (
            <Grid key={t.key} size={{ xs: 6, sm: 3, md: 1.5 }}>
              <Paper onClick={() => { setTab("register"); setTile(t.key); setPage(0); }}
                sx={{ p: 1.5, cursor: "pointer", height: "100%", borderColor: active ? "primary.main" : undefined, borderWidth: active ? 2 : 1, bgcolor: active ? "rgba(92,20,119,.04)" : undefined }}>
                <Typography variant="caption" color="text.secondary" sx={{ display: "block", fontWeight: 600 }}>{t.label}</Typography>
                <Typography sx={{ fontSize: 24, fontWeight: 700, color: status?.color }}>{data ? t.count(data.counts) : "–"}</Typography>
              </Paper>
            </Grid>
          );
        })}
      </Grid>

      <Paper sx={{ mb: 2 }}>
        <Tabs value={tab} onChange={(_, v) => setTab(v)}>
          <Tab value="register" label="Sample register" />
          <Tab value="grid" label={`Enter results${data ? ` (${(data.counts.Received ?? 0) + (data.counts.InTesting ?? 0)} sample(s))` : ""}`} />
        </Tabs>
      </Paper>

      <PageCard>
        <Grid container spacing={1.5}>
          <Grid size={{ xs: 12, md: 4 }}>
            <TextField fullWidth label="Search" placeholder="Sample ID, batch, control no., item, room…" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
          </Grid>
          {isLocationArea && (
            <Grid size={{ xs: 6, md: 3 }}>
              <TextField select fullWidth label={GROUP_LABELS[area.categories[0]].one} value={group} onChange={(e) => { setGroup(e.target.value); setPage(0); }}>
                <MenuItem value="">All</MenuItem>
                {groups.map((g) => <MenuItem key={g} value={g}>{g}</MenuItem>)}
              </TextField>
            </Grid>
          )}
          <Grid size={{ xs: 6, md: 2 }}>
            <TextField fullWidth type="date" label="Received from" value={from} onChange={(e) => setFrom(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
          </Grid>
          <Grid size={{ xs: 6, md: 2 }}>
            <TextField fullWidth type="date" label="Received to" value={to} onChange={(e) => setTo(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
          </Grid>
        </Grid>
      </PageCard>

      {tab === "register" ? (
        <Paper>
          <TableContainer sx={{ maxHeight: "calc(100vh - 420px)", minHeight: 200, "& td": { whiteSpace: "nowrap" } }}>
            <Table size="small" stickyHeader>
              <TableHead>
                <TableRow>
                  <TableCell>Sample ID</TableCell>
                  <TableCell>Received</TableCell>
                  {area.categories.length > 1 && <TableCell>Type</TableCell>}
                  <TableCell>{isLocationArea ? GROUP_LABELS[area.categories[0]].one : "Item"}</TableCell>
                  <TableCell>{isLocationArea ? LOCATION_LABELS[area.categories[0]].plural : "Batch / lot"}</TableCell>
                  <TableCell>Control no.</TableCell>
                  <TableCell>Cause</TableCell>
                  <TableCell>Sampled</TableCell>
                  <TableCell>Tests</TableCell>
                  <TableCell>Excursions</TableCell>
                  <TableCell>Status</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data?.page.items.map((r) => (
                  <TableRow key={r.id} hover sx={{ cursor: "pointer", opacity: r.status === "Void" ? 0.55 : 1 }} onClick={() => (isLocationArea && (r.status === "Received" || r.status === "InTesting") ? enterResults(r.id) : setOpen(r.id))}>
                    <TableCell><b>{r.sampleNo}</b></TableCell>
                    <TableCell>{fmtDateTime(r.receivedAt)}<Typography variant="caption" color="text.secondary"> · {r.receivedBy}</Typography></TableCell>
                    {area.categories.length > 1 && <TableCell>{categoryShort(r.category)}</TableCell>}
                    <TableCell>{r.subject}</TableCell>
                    <TableCell>{isLocationArea ? (r.status === "NeedsPreparation" ? "to choose" : r.locations) : r.batchLot}</TableCell>
                    <TableCell>{r.controlNumber}</TableCell>
                    <TableCell>{r.causeOfTesting}</TableCell>
                    <TableCell>{fmtDateTime(r.sampledAt)}</TableCell>
                    <TableCell title={r.testCodes}>
                      {r.tests > 0 && <Chip size="small" variant="outlined" label={`${r.entered}/${r.tests} entered`} color={r.entered === r.tests ? "success" : "default"} />}
                    </TableCell>
                    <TableCell sx={{ color: r.excursions ? "error.main" : undefined, fontWeight: r.excursions ? 700 : undefined }}>{r.excursions || ""}</TableCell>
                    <TableCell><SampleStatusChip status={r.status} /></TableCell>
                  </TableRow>
                ))}
                {data && data.page.items.length === 0 && (
                  <TableRow><TableCell colSpan={11} align="center" sx={{ py: 4, color: "text.secondary" }}>
                    No samples here. Use <b>Receive samples</b> to register new ones.
                  </TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination component="div" count={data?.page.total ?? 0} page={page} rowsPerPage={pageSize}
            onPageChange={(_, p) => setPage(p)} onRowsPerPageChange={(e) => { setPageSize(Number(e.target.value)); setPage(0); }}
            rowsPerPageOptions={[25, 50, 100, 200]} />
        </Paper>
      ) : isLocationArea ? (
        <RunEntry key={area.key} filter={baseFilter} reloadKey={reloadKey}
          onSaved={refresh} focusId={focus} onOpen={setOpen} />
      ) : (
        <PendingGrid filter={baseFilter} isLocationArea={isLocationArea} reloadKey={reloadKey}
          onSaved={(n) => { setNotice(`${n} result(s) saved.`); refresh(); }} onOpen={setOpen} />
      )}

      <SampleDialog sampleId={open} onClose={() => setOpen(null)} onChanged={refresh}
        onEnterResults={isLocationArea && tab === "register" ? enterResults : undefined} />
    </>
  );
}


/** Every test waiting for a result in the area, one row each: type down the column, Enter moves down. */
function PendingGrid({ filter, isLocationArea, reloadKey, onSaved, onOpen }: {
  filter: SampleFilter; isLocationArea: boolean; reloadKey: number; onSaved: (n: number) => void; onOpen: (sampleId: number) => void;
}) {
  const [rows, setRows] = useState<PendingRow[] | null>(null);
  const [values, setValues] = useState<Record<number, string>>({});
  const [testCode, setTestCode] = useState("");
  const [dates, setDates] = useState({ testDate: isoDate(new Date()), readDate: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<{ sampleNo: string; code: string; rawValue: string; status: ResultStatus }[]>([]);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    api.post<PendingRow[]>("/api/samples/pending", filter).then((r) => { setRows(r); setValues({}); }).catch((e) => setError(e.message));
  }, [filter, reloadKey]);

  const codes = useMemo(() => [...new Set((rows ?? []).map((r) => r.testCode))].sort(), [rows]);
  const shown = (rows ?? []).filter((r) => !testCode || r.testCode === testCode);
  const filled = shown.filter((r) => hasValue(values[r.resultId]));

  const save = async () => {
    setError("");
    setBusy(true);
    try {
      const res = await api.post<{ sampleNo: string; code: string; rawValue: string; status: ResultStatus }[]>("/api/results/enter", {
        entries: filled.map((r) => toEntry(r.resultId, values[r.resultId], r.kind, r.locationId != null, { testDate: dates.testDate || null, readDate: dates.readDate || null })),
      });
      setSaved(res);
      onSaved(res.length);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const limits = (r: PendingRow) => [r.alert && `A ${r.alert}`, r.action && `Ac ${r.action}`, r.spec && `S ${r.spec}`].filter(Boolean).join(" · ") || "No limits";

  return (
    <PageCard>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {saved.length > 0 && (
        <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSaved([])}>
          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center" }}>
            <span>Saved:</span>
            {saved.map((s, i) => <Stack key={i} direction="row" spacing={0.5} sx={{ alignItems: "center" }}><span>{s.sampleNo} {s.code} = <b>{s.rawValue}</b></span><StatusChip status={s.status} /></Stack>)}
          </Stack>
        </Alert>
      )}
      <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ mb: 2, alignItems: { md: "center" } }}>
        <TextField select label="Test" value={testCode} onChange={(e) => setTestCode(e.target.value)} sx={{ minWidth: 220 }}>
          <MenuItem value="">All tests</MenuItem>
          {codes.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
        </TextField>
        <TextField type="date" label="Test date" value={dates.testDate} onChange={(e) => setDates({ ...dates, testDate: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
        <TextField type="date" label="Read date" value={dates.readDate} onChange={(e) => setDates({ ...dates, readDate: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
        {shown.some((r) => r.kind === "PresenceAbsence" && !(values[r.resultId] ?? "")) && (
          <Button onClick={() => setValues((x) => {
            const next = { ...x };
            for (const r of shown) if (r.kind === "PresenceAbsence" && !next[r.resultId]) next[r.resultId] = "Absent";
            return next;
          })}>Set empty presence/absence to Absent</Button>
        )}
        <Box sx={{ flex: 1 }} />
        <Typography variant="body2" color="text.secondary">{filled.length} result(s) typed</Typography>
        <Button variant="contained" onClick={save} disabled={busy || filled.length === 0}>Save {filled.length} result(s)</Button>
      </Stack>
      {rows && shown.length === 0 ? (
        <Typography color="text.secondary" sx={{ py: 4, textAlign: "center" }}>No tests are waiting for results here.</Typography>
      ) : (
        <>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            Type each result and press <b>Enter</b> to move down. Leave blank to skip.
            {isLocationArea ? <> For counts, type the plate readings separated by commas (e.g. “12, 15”): the average is the result, “&lt;1” below 1 for EM and After Cleaning.</> : <> Counts accept numbers, “&lt;1” or “TNTC”.</>}
          </Typography>
          <Box sx={{ overflowX: "auto" }}>
            <Table size="small" sx={{ "& td": { whiteSpace: "nowrap" } }}>
              <TableHead>
                <TableRow>
                  <TableCell>Sample ID</TableCell>
                  <TableCell>{isLocationArea ? "Location" : "Item / batch"}</TableCell>
                  {isLocationArea && <TableCell>{GROUP_LABELS[filter.categories?.[0] ?? "Water"].one} / type</TableCell>}
                  <TableCell>Sampled</TableCell>
                  <TableCell>Test</TableCell>
                  <TableCell>Limits</TableCell>
                  <TableCell>Result</TableCell>
                  <TableCell>Average / flag</TableCell>
                  <TableCell>Unit</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {shown.map((r, i) => (
                  <TableRow key={r.resultId} sx={{ bgcolor: hasValue(values[r.resultId]) ? "rgba(42,120,214,.05)" : undefined }}>
                    <TableCell><Button size="small" sx={{ p: 0, minWidth: 0 }} onClick={() => onOpen(r.sampleId)}>{r.sampleNo}</Button></TableCell>
                    <TableCell><b>{r.subject}</b>{isLocationArea && r.description && r.description !== r.subject ? <Typography variant="caption" color="text.secondary"> · {r.description}</Typography> : null}</TableCell>
                    {isLocationArea && <TableCell>{[r.group, r.sampleType && sampleTypeLabel(r.sampleType)].filter(Boolean).join(" · ")}</TableCell>}
                    <TableCell>{fmtDateTime(r.sampledAt)}</TableCell>
                    <TableCell>{r.testCode}</TableCell>
                    <TableCell><Typography variant="caption">{limits(r)}</Typography></TableCell>
                    <TableCell>
                      <ResultValueInput kind={r.kind} value={values[r.resultId] ?? ""} onChange={(v) => setValues((x) => ({ ...x, [r.resultId]: v }))}
                        monitoring={r.locationId != null} points={r.samplingPoints} inputRef={(el) => { inputs.current[i] = el; }} onEnter={() => inputs.current[i + 1]?.focus()} />
                    </TableCell>
                    <TableCell><LivePreview value={values[r.resultId] ?? ""} kind={r.kind} category={r.category} monitoring={r.locationId != null} alert={r.alert} action={r.action} spec={r.spec} points={r.samplingPoints} /></TableCell>
                    <TableCell>{r.unit}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Box>
        </>
      )}
    </PageCard>
  );
}

