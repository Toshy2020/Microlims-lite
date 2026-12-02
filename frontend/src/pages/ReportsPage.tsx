import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Grid, IconButton, List, ListItemButton,
  ListItemText, ListSubheader, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField,
  FormControlLabel, Typography,
} from "@mui/material";
import DeleteIcon from "@mui/icons-material/DeleteOutlined";
import DownloadIcon from "@mui/icons-material/FileDownloadOutlined";
import PictureAsPdfIcon from "@mui/icons-material/PictureAsPdfOutlined";
import SaveIcon from "@mui/icons-material/SaveOutlined";
import PlayIcon from "@mui/icons-material/PlayArrowOutlined";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, download } from "../lib/api";
import type { GroupRow, ReportDefinition, ResultFilter, ResultRow } from "../lib/types";
import { categoryShort, cleanFilter, describeFilter, fmtDate, fmtDateTime, periodRange, statusInfo } from "../lib/format";
import { buildCsv, downloadCsv } from "../lib/exportCsv";
import { exportPdf } from "../lib/exportPdf";
import { captureChartsAsPng } from "../lib/chartExport";
import { useAuth } from "../auth";
import { PageCard, PageHeader, StatusChip, useMasterData } from "../components/common";
import FilterPanel from "../components/FilterPanel";

interface Starter { key: string; name: string; description: string; definition: ReportDefinition }
interface Saved { id: number; name: string; createdBy: string; definition: ReportDefinition }
interface RunResult { rows?: ResultRow[]; groups?: GroupRow[]; total: number; truncated?: boolean }

const GROUP_BY = [
  { value: "", label: "No grouping (list every result)" },
  { value: "month", label: "Month" },
  { value: "week", label: "Week" },
  { value: "category", label: "Category" },
  { value: "group", label: "Department / machine / system" },
  { value: "subject", label: "Item / location" },
  { value: "grade", label: "Cleanroom grade" },
  { value: "test", label: "Test" },
  { value: "status", label: "Flag" },
  { value: "analyst", label: "Analyst" },
  { value: "supplier", label: "Supplier" },
  { value: "position", label: "Sampling position" },
];

const DEFAULT_COLUMNS = ["sampleNo", "sampledAt", "category", "subject", "group", "batchLot", "testCode", "result", "unit", "alertLimit", "actionLimit", "specLimit", "status", "analyst", "reviewState"];

/** Display value for a row column (keys match the server's column catalogue). */
function cell(r: ResultRow, key: string): string {
  switch (key) {
    case "category": return categoryShort(r.category);
    case "sampledAt": return fmtDateTime(r.sampledAt);
    case "cleaningDate": case "testDate": case "readDate": return fmtDate(r[key]);
    case "status": return statusInfo(r.status).label;
    case "reviewState": return r.reviewState === "Reviewed" ? "Reviewed" : "Pending";
    default: {
      const v = (r as unknown as Record<string, unknown>)[key];
      return v == null ? "" : String(v);
    }
  }
}

const GROUP_COLS = [
  { key: "key", header: "Group" }, { key: "n", header: "Results" }, { key: "withinLimits", header: "Within" }, { key: "alert", header: "Alert" },
  { key: "action", header: "Action" }, { key: "outOfSpec", header: "Out of spec" }, { key: "noLimits", header: "No limits" },
  { key: "max", header: "Max" }, { key: "mean", header: "Mean" }, { key: "pctCompliant", header: "% compliant" },
];

export default function ReportsPage() {
  const md = useMasterData();
  const { me } = useAuth();
  const [starters, setStarters] = useState<Starter[]>([]);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [columnsCatalog, setColumnsCatalog] = useState<{ key: string; header: string }[]>([]);
  const [name, setName] = useState("Custom report");
  const [period, setPeriod] = useState("lastMonth");
  const [filter, setFilter] = useState<ResultFilter>(() => periodRange("lastMonth"));
  const [groupBy, setGroupBy] = useState("");
  const [columns, setColumns] = useState<string[]>(DEFAULT_COLUMNS);
  const [chart, setChart] = useState(false);
  const [result, setResult] = useState<RunResult | null>(null);
  const [error, setError] = useState("");
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const chartRef = useRef<HTMLDivElement>(null);

  const loadSaved = () => api.get<Saved[]>("/api/reports/saved").then(setSaved);
  useEffect(() => {
    api.get<Starter[]>("/api/reports/starters").then(setStarters);
    api.get<{ key: string; header: string }[]>("/api/reports/columns").then(setColumnsCatalog);
    void loadSaved();
  }, []);

  const definition = (): ReportDefinition => ({ filter: cleanFilter(filter), groupBy: groupBy || null, columns, chart });

  const run = async (def = definition()) => {
    setError("");
    try {
      setResult(await api.post<RunResult>("/api/reports/run", def));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const load = (n: string, def: ReportDefinition, keepPeriod: boolean) => {
    const f = { ...(def.filter ?? {}) };
    const dates = keepPeriod && !f.from && !f.to ? { from: filter.from, to: filter.to } : {};
    const next = { ...f, ...dates };
    setName(n);
    setFilter(next);
    setGroupBy(def.groupBy ?? "");
    setColumns(def.columns?.length ? def.columns : DEFAULT_COLUMNS);
    setChart(!!def.chart);
    if (!keepPeriod || f.from || f.to) setPeriod("custom");
    void run({ filter: cleanFilter(next), groupBy: def.groupBy ?? null, columns: def.columns ?? DEFAULT_COLUMNS, chart: def.chart });
  };

  const criteria = describeFilter(filter) + (groupBy ? ` · grouped by ${GROUP_BY.find((g) => g.value === groupBy)?.label.toLowerCase()}` : "");
  const colHeaders = useMemo(() => columns.map((k) => ({ key: k, header: columnsCatalog.find((c) => c.key === k)?.header ?? k })), [columns, columnsCatalog]);

  const excel = () => download("/api/reports/export", { title: name, definition: definition() }).catch((e) => setError(e.message));

  const csv = () => {
    if (!result) return;
    const head = [[name], [criteria], [`Generated by ${me.displayName} on ${new Date().toLocaleString("en-GB")}`]];
    const content = result.groups
      ? buildCsv(head, GROUP_COLS.map((c) => c.header), result.groups.map((g) => GROUP_COLS.map((c) => String((g as unknown as Record<string, unknown>)[c.key] ?? ""))))
      : buildCsv(head, colHeaders.map((c) => c.header), (result.rows ?? []).map((r) => columns.map((k) => cell(r, k))));
    downloadCsv(`${name}.csv`, content);
  };

  const pdf = async () => {
    if (!result) return;
    let chartPng: string | undefined;
    if (chart && chartRef.current) {
      try { chartPng = await captureChartsAsPng(chartRef.current); } catch { /* ignore */ }
    }
    if (result.groups)
      exportPdf({
        title: name, criteria, generatedBy: me.displayName, chartPng, columns: GROUP_COLS,
        rows: result.groups.map((g) => ({ ...g, max: g.max ?? "", mean: g.mean ?? "", pctCompliant: `${g.pctCompliant}%` })),
      });
    else
      exportPdf({
        title: name, criteria, generatedBy: me.displayName, chartPng, columns: colHeaders, flagKey: "status",
        rows: (result.rows ?? []).map((r) => Object.fromEntries(columns.map((k) => [k, cell(r, k)]))),
      });
  };

  const save = async () => {
    try {
      const def = definition();
      if (period !== "custom") def.filter = { ...def.filter, from: undefined, to: undefined };
      await api.post("/api/reports/saved", { name: saveName, definition: def });
      setName(saveName);
      setSaveOpen(false);
      void loadSaved();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const remove = async (id: number) => {
    if (!confirm("Delete this saved report?")) return;
    await api.del(`/api/reports/saved/${id}`).catch((e) => setError(e.message));
    void loadSaved();
  };

  // Chart data: grouped → stacked flags per group; ungrouped → excursions per month.
  const chartData = useMemo(() => {
    if (!result) return [];
    if (result.groups) return result.groups.map((g) => ({ name: g.key, Within: g.withinLimits, Alert: g.alert, Action: g.action, "Out of spec": g.outOfSpec, "No limits": g.noLimits }));
    const byMonth = new Map<string, Record<string, number | string>>();
    for (const r of result.rows ?? []) {
      const m = r.sampledAt.slice(0, 7);
      const e = byMonth.get(m) ?? { name: m, Within: 0, Alert: 0, Action: 0, "Out of spec": 0, "No limits": 0 };
      const k = { WithinLimits: "Within", AlertLimitExceeded: "Alert", ActionLimitExceeded: "Action", OutOfSpecification: "Out of spec", LimitsNotConfigured: "No limits" }[r.status];
      e[k] = (e[k] as number) + 1;
      byMonth.set(m, e);
    }
    return [...byMonth.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }, [result]);

  return (
    <>
      <PageHeader title="Reports & Export" subtitle="Start from a ready-made report or build your own, then export to Excel, CSV or PDF."
        actions={<Button startIcon={<DownloadIcon />} onClick={() => download("/api/export/all").catch((e) => setError(e.message))}>Export all data (Excel)</Button>} />
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 3 }}>
          <Paper>
            <List dense subheader={<ListSubheader>Ready-made reports</ListSubheader>}>
              {starters.map((s) => (
                <ListItemButton key={s.key} onClick={() => load(s.name, s.definition, true)}>
                  <ListItemText primary={s.name} secondary={s.description} />
                </ListItemButton>
              ))}
            </List>
            <List dense subheader={<ListSubheader>Saved reports</ListSubheader>}>
              {saved.length === 0 && <Typography variant="caption" color="text.secondary" sx={{ px: 2, display: "block", pb: 1 }}>Build a report and press Save to reuse it.</Typography>}
              {saved.map((s) => (
                <ListItemButton key={s.id} onClick={() => load(s.name, s.definition, true)}>
                  <ListItemText primary={s.name} secondary={`by ${s.createdBy}`} />
                  <IconButton size="small" onClick={(e) => { e.stopPropagation(); void remove(s.id); }}><DeleteIcon fontSize="small" /></IconButton>
                </ListItemButton>
              ))}
            </List>
          </Paper>
        </Grid>
        <Grid size={{ xs: 12, md: 9 }}>
          <PageCard title={name} actions={
            <Stack direction="row" spacing={1}>
              <Button variant="contained" startIcon={<PlayIcon />} onClick={() => run()}>Run</Button>
              <Button startIcon={<SaveIcon />} onClick={() => { setSaveName(name); setSaveOpen(true); }}>Save</Button>
            </Stack>
          }>
            <FilterPanel dense value={filter} onChange={setFilter} md={md} period={period} onPeriodChange={setPeriod} />
            <Grid container spacing={1.5} sx={{ mt: 0.5, alignItems: "center" }}>
              <Grid size={{ xs: 12, md: 4 }}>
                <TextField select fullWidth label="Group by" value={groupBy} onChange={(e) => setGroupBy(e.target.value)}>
                  {GROUP_BY.map((g) => <MenuItem key={g.value} value={g.value}>{g.label}</MenuItem>)}
                </TextField>
              </Grid>
              <Grid size={{ xs: 12, md: 3 }}>
                <FormControlLabel control={<Checkbox checked={chart} onChange={(e) => setChart(e.target.checked)} />} label="Include chart" />
              </Grid>
            </Grid>
            {!groupBy && (
              <Box sx={{ mt: 1.5 }}>
                <Typography variant="caption" color="text.secondary">Columns (click to add or remove)</Typography>
                <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5, mt: 0.5 }}>
                  {columnsCatalog.map((c) => {
                    const on = columns.includes(c.key);
                    return <Chip key={c.key} size="small" label={c.header} color={on ? "primary" : "default"} variant={on ? "filled" : "outlined"}
                      onClick={() => setColumns(on ? columns.filter((k) => k !== c.key) : [...columns, c.key])} />;
                  })}
                </Box>
              </Box>
            )}
          </PageCard>

          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

          {result && (
            <PageCard title={`${result.total} result(s)`} actions={
              <Stack direction="row" spacing={1}>
                <Button startIcon={<DownloadIcon />} onClick={excel}>Excel</Button>
                <Button startIcon={<DownloadIcon />} onClick={csv}>CSV</Button>
                <Button startIcon={<PictureAsPdfIcon />} onClick={pdf}>PDF</Button>
              </Stack>
            }>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{criteria}</Typography>
              {result.truncated && <Alert severity="info" sx={{ mb: 1 }}>Showing the first 5,000 rows. Excel export includes everything.</Alert>}
              {chart && chartData.length > 0 && (
                <Box ref={chartRef} sx={{ height: 300, mb: 2 }}>
                  <ResponsiveContainer>
                    <BarChart data={chartData} margin={{ top: 10, right: 10, bottom: 30, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                      <XAxis dataKey="name" fontSize={11} angle={-20} textAnchor="end" interval={0} height={50} />
                      <YAxis allowDecimals={false} fontSize={12} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="Within" stackId="a" fill="#4ade80" isAnimationActive={false} />
                      <Bar dataKey="Alert" stackId="a" fill="#facc15" isAnimationActive={false} />
                      <Bar dataKey="Action" stackId="a" fill="#fb923c" isAnimationActive={false} />
                      <Bar dataKey="Out of spec" stackId="a" fill="#ef4444" isAnimationActive={false} />
                      <Bar dataKey="No limits" stackId="a" fill="#9ca3af" isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </Box>
              )}
              <TableContainer sx={{ maxHeight: 600, "& td": { whiteSpace: "nowrap" } }}>
                <Table size="small" stickyHeader>
                  {result.groups ? (
                    <>
                      <TableHead><TableRow>{GROUP_COLS.map((c) => <TableCell key={c.key} align={c.key === "key" ? "left" : "right"}>{c.header}</TableCell>)}</TableRow></TableHead>
                      <TableBody>
                        {result.groups.map((g) => (
                          <TableRow key={g.key}>
                            <TableCell><b>{g.key || "(none)"}</b></TableCell>
                            <TableCell align="right">{g.n}</TableCell>
                            <TableCell align="right">{g.withinLimits}</TableCell>
                            <TableCell align="right">{g.alert}</TableCell>
                            <TableCell align="right">{g.action}</TableCell>
                            <TableCell align="right">{g.outOfSpec}</TableCell>
                            <TableCell align="right">{g.noLimits}</TableCell>
                            <TableCell align="right">{g.max ?? "–"}</TableCell>
                            <TableCell align="right">{g.mean ?? "–"}</TableCell>
                            <TableCell align="right">{g.pctCompliant}%</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </>
                  ) : (
                    <>
                      <TableHead><TableRow>{colHeaders.map((c) => <TableCell key={c.key}>{c.header}</TableCell>)}</TableRow></TableHead>
                      <TableBody>
                        {(result.rows ?? []).map((r) => (
                          <TableRow key={r.id}>
                            {columns.map((k) => <TableCell key={k}>{k === "status" ? <StatusChip status={r.status} /> : cell(r, k)}</TableCell>)}
                          </TableRow>
                        ))}
                      </TableBody>
                    </>
                  )}
                </Table>
              </TableContainer>
            </PageCard>
          )}
        </Grid>
      </Grid>

      <Dialog open={saveOpen} onClose={() => setSaveOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Save report</DialogTitle>
        <DialogContent>
          <TextField fullWidth autoFocus label="Report name" value={saveName} onChange={(e) => setSaveName(e.target.value)} sx={{ mt: 1 }}
            helperText={period !== "custom" ? "The period is not saved, so the report always uses the period you pick when you run it." : "The custom dates are saved with the report."} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSaveOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={save} disabled={!saveName.trim()}>Save</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
