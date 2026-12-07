import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert, Box, Breadcrumbs, Button, Chip, Collapse, Grid, IconButton, InputAdornment, Link, MenuItem, Paper, Stack, Switch, Table, TableBody, TableCell,
  TableContainer, TableHead, TablePagination, TableRow, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import CloseIcon from "@mui/icons-material/Close";
import EditIcon from "@mui/icons-material/EditOutlined";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import SearchIcon from "@mui/icons-material/Search";
import UploadIcon from "@mui/icons-material/UploadFileOutlined";
import { Link as RouterLink, useParams } from "react-router-dom";
import { api } from "../lib/api";
import type { MachineDetail, PartMethod, PartRow, TestDef } from "../lib/types";
import { METHODS, machineLine } from "../lib/machines";
import { ActiveDot, CodeChip, MethodChip } from "../components/machineBits";
import MachineDialog from "../components/MachineDialog";
import ImportPartsDialog from "../components/ImportPartsDialog";

const PAGE_SIZE = 25;
const DEFAULT_TEST = "After cleaning TAMC";

interface PartForm { id: number | null; name: string; code: string; method: PartMethod; testDefId: number | ""; spec: string; unit: string; isActive: boolean }

function PartPanel({ form, setForm, tests, busy, error, onSave, onDeactivate, onClose }: {
  form: PartForm; setForm: (f: PartForm) => void; tests: TestDef[]; busy: boolean; error: string; onSave: () => void; onDeactivate: () => void; onClose: () => void;
}) {
  return (
    <Paper>
      <Stack direction="row" sx={{ p: 2, borderBottom: "1px solid #e5e7eb", justifyContent: "space-between", alignItems: "center" }}>
        <Typography variant="subtitle1">{form.id ? "Part" : "New part"}</Typography>
        <IconButton size="small" aria-label="Close panel" onClick={onClose}><CloseIcon fontSize="small" /></IconButton>
      </Stack>
      <Stack spacing={2} sx={{ p: 2 }}>
        {error && <Alert severity="error">{error}</Alert>}
        <TextField required label="Part name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
        <TextField label="Part code" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} helperText="Printed on the cleaning record and used when importing." />
        <Box>
          <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>Method</Typography>
          <ToggleButtonGroup exclusive fullWidth size="small" color="primary" value={form.method} onChange={(_, v) => v && setForm({ ...form, method: v })}>
            {METHODS.map((m) => <ToggleButton key={m.value} value={m.value}>{m.label}</ToggleButton>)}
          </ToggleButtonGroup>
          {form.method === "Swab+Rinse" && (
            <Alert severity="info" icon={false} sx={{ mt: 1, bgcolor: "#f6ebfa", color: "#4a1260" }}>
              Saves two test rows, one Swab and one Rinse, both on the same test. The part can be received by either method.
            </Alert>
          )}
        </Box>
        <TextField select label="Test" value={form.testDefId} onChange={(e) => setForm({ ...form, testDefId: Number(e.target.value) })}>
          {tests.map((t) => <MenuItem key={t.id} value={t.id}>{t.code}{t.name !== t.code ? ` — ${t.name}` : ""}</MenuItem>)}
        </TextField>
        <Stack direction="row" spacing={1.5}>
          <TextField label="Spec" placeholder="e.g. NMT 10" value={form.spec} onChange={(e) => setForm({ ...form, spec: e.target.value })} />
          <TextField label="Unit" placeholder="default" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} />
        </Stack>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <Switch checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
          <Typography variant="body2">Active</Typography>
        </Stack>
      </Stack>
      <Stack direction="row" spacing={1} sx={{ p: 2, borderTop: "1px solid #e5e7eb", alignItems: "center" }}>
        {form.id && form.isActive ? <Button color="error" disabled={busy} onClick={onDeactivate}>Deactivate</Button> : null}
        <Box sx={{ flex: 1 }} />
        <Button variant="outlined" color="inherit" onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={busy || !form.name.trim() || form.testDefId === ""} onClick={onSave}>Save part</Button>
      </Stack>
    </Paper>
  );
}

export default function MachineDetailPage() {
  const { id } = useParams();
  const machineId = Number(id);
  const [data, setData] = useState<MachineDetail | null>(null);
  const [tests, setTests] = useState<TestDef[]>([]);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState<PartForm | null>(null);
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editMachine, setEditMachine] = useState(false);
  const [importing, setImporting] = useState(false);
  const [q, setQ] = useState("");
  const [method, setMethod] = useState("");
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const load = useCallback(() => {
    api.get<MachineDetail>(`/api/machines/${machineId}`).then((d) => { setData(d); setLoadError(""); }).catch((e) => setLoadError((e as Error).message));
  }, [machineId]);
  useEffect(load, [load]);
  useEffect(() => { void api.get<TestDef[]>("/api/tests").then((t) => setTests(t.filter((x) => x.isActive && x.kind === "Count"))); }, []);

  const defaultTest = tests.find((t) => t.code === DEFAULT_TEST) ?? tests[0];
  const parts = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data?.parts ?? []).filter((p) => (!method || p.method === method) && (!t || p.name.toLowerCase().includes(t) || p.code.toLowerCase().includes(t)));
  }, [data, q, method]);
  useEffect(() => setPage(0), [q, method]);

  const openAdd = () => { setFormError(""); setForm({ id: null, name: "", code: "", method: "Swab", testDefId: defaultTest?.id ?? "", spec: "", unit: "", isActive: true }); };
  const openEdit = (p: PartRow) => {
    setFormError("");
    setForm({ id: p.id, name: p.name, code: p.code, method: (METHODS.some((m) => m.value === p.method) ? p.method : "Swab") as PartMethod,
      testDefId: p.testDefId ?? defaultTest?.id ?? "", spec: p.spec, unit: p.unit, isActive: p.isActive });
    setExpanded(new Set(expanded).add(p.id));
  };

  const save = async (override?: Partial<PartForm>) => {
    const f = { ...form!, ...override };
    setBusy(true); setFormError("");
    try {
      const body = { name: f.name, code: f.code, method: f.method, testDefId: f.testDefId, spec: f.spec, unit: f.unit, isActive: f.isActive };
      if (f.id) await api.put(`/api/parts/${f.id}`, body); else await api.post(`/api/machines/${machineId}/parts`, body);
      setForm(null);
      load();
    } catch (e) { setFormError((e as Error).message); } finally { setBusy(false); }
  };

  const updateMachine = async (patch: { isActive?: boolean }) => {
    const m = data!.machine;
    try {
      await api.put(`/api/machines/${m.id}`, { name: m.name, code: m.code, departmentId: m.departmentId, isActive: m.isActive, ...patch });
      load();
    } catch (e) { setError((e as Error).message); }
  };

  if (loadError) return <Alert severity="error">{loadError}</Alert>;
  if (!data) return null;
  const m = data.machine;
  const pageParts = parts.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const toggle = (pid: number) => setExpanded((s) => { const n = new Set(s); if (n.has(pid)) n.delete(pid); else n.add(pid); return n; });

  return (
    <>
      <Breadcrumbs sx={{ mb: 1 }}>
        <Link component={RouterLink} to="/setup" underline="hover" color="text.secondary">Setup</Link>
        <Link component={RouterLink} to="/setup?tab=locations" underline="hover" color="text.secondary">Locations</Link>
        <Link component={RouterLink} to="/setup?tab=locations&area=AfterCleaning" underline="hover" color="text.secondary">After Cleaning</Link>
        <Typography color="text.primary">{m.name}</Typography>
      </Breadcrumbs>

      <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ mb: 2, justifyContent: "space-between", alignItems: { md: "flex-start" } }}>
        <Box>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", flexWrap: "wrap" }} useFlexGap>
            <Typography variant="h5">{m.name}</Typography>
            <CodeChip code={m.code} emptyLabel="no code" />
            <IconButton size="small" aria-label="Edit machine" onClick={() => setEditMachine(true)}><EditIcon fontSize="small" /></IconButton>
          </Stack>
          <Typography variant="body2" color="text.secondary">
            {m.departmentName || "No department"} · {machineLine(m).split(" · ").slice(0, 2).join(" · ")} ·{" "}
            <Box component="span" sx={{ color: m.partsWithoutTest === 0 ? "#15803d" : "#b45309" }}>{machineLine(m).split(" · ")[2]}</Box>
          </Typography>
        </Box>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
          <Stack direction="row" sx={{ alignItems: "center" }}>
            <Typography variant="body2" color="text.secondary">Active</Typography>
            <Switch checked={m.isActive} onChange={(e) => void updateMachine({ isActive: e.target.checked })} />
          </Stack>
          <Button variant="outlined" startIcon={<UploadIcon />} onClick={() => setImporting(true)}>Import parts</Button>
          <Button variant="contained" startIcon={<AddIcon />} onClick={openAdd}>Add part</Button>
        </Stack>
      </Stack>
      {error && <Alert severity="error" onClose={() => setError("")} sx={{ mb: 2 }}>{error}</Alert>}
      {!m.isActive && <Alert severity="info" sx={{ mb: 2 }}>This machine is inactive. It cannot be picked when receiving samples.</Alert>}

      <Grid container spacing={2} sx={{ alignItems: "flex-start" }}>
        <Grid size={{ xs: 12, lg: form ? 8 : 12 }}>
          <Paper>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ p: 2, alignItems: { sm: "center" } }}>
              <Typography variant="subtitle1">Parts <Typography component="span" color="text.secondary">{data.parts.length}</Typography></Typography>
              <Box sx={{ flex: 1 }} />
              <TextField placeholder="Find part or code…" value={q} onChange={(e) => setQ(e.target.value)} sx={{ minWidth: 240 }}
                slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }} />
              <TextField select label="Method" value={method} onChange={(e) => setMethod(e.target.value)} sx={{ minWidth: 150 }}>
                <MenuItem value="">All</MenuItem>{METHODS.map((x) => <MenuItem key={x.value} value={x.value}>{x.label}</MenuItem>)}
              </TextField>
            </Stack>
            <TableContainer>
              <Table size="small">
                <TableHead><TableRow><TableCell>Part</TableCell><TableCell>Code</TableCell><TableCell>Method</TableCell><TableCell>Test</TableCell><TableCell>Spec</TableCell><TableCell>Status</TableCell><TableCell /></TableRow></TableHead>
                <TableBody>
                  {pageParts.map((p) => (
                    <Fragment key={p.id}>
                      <TableRow hover selected={form?.id === p.id} sx={{ opacity: p.isActive ? 1 : 0.55, "& td": { borderBottom: expanded.has(p.id) && p.rows.length > 1 ? "none" : undefined } }}>
                        <TableCell sx={{ fontWeight: 600 }}>{p.name}</TableCell>
                        <TableCell><CodeChip code={p.code} /></TableCell>
                        <TableCell>{p.method ? <MethodChip method={p.method} /> : <Typography variant="caption" color="text.secondary">–</Typography>}</TableCell>
                        <TableCell>
                          {p.testCode ? p.testCode : <Chip size="small" color="warning" variant="outlined" label="No test" sx={{ height: 22 }} />}
                          {p.rows.length > 1 && (
                            <Chip size="small" label={`${p.rows.length} rows`} onClick={() => toggle(p.id)} sx={{ ml: 1, height: 20 }}
                              deleteIcon={<ExpandMoreIcon sx={{ transform: expanded.has(p.id) ? "rotate(180deg)" : "none" }} />} onDelete={() => toggle(p.id)} />
                          )}
                        </TableCell>
                        <TableCell>{p.spec || <Typography variant="caption" color="text.disabled">—</Typography>}</TableCell>
                        <TableCell><ActiveDot active={p.isActive} /></TableCell>
                        <TableCell align="right"><IconButton size="small" aria-label={`Edit ${p.name}`} onClick={() => openEdit(p)}><EditIcon fontSize="small" /></IconButton></TableCell>
                      </TableRow>
                      {p.rows.length > 1 && (
                        <TableRow>
                          <TableCell colSpan={7} sx={{ py: 0, borderBottom: expanded.has(p.id) ? undefined : "none" }}>
                            <Collapse in={expanded.has(p.id)} unmountOnExit>
                              <Box sx={{ my: 1, border: "1px solid #e9d5f2", borderRadius: 1, bgcolor: "#fcf8fe" }}>
                                <Table size="small">
                                  <TableHead><TableRow>
                                    <TableCell sx={{ bgcolor: "#f6ebfa", color: "primary.main" }}>Test row</TableCell><TableCell sx={{ bgcolor: "#f6ebfa" }}>Test</TableCell>
                                    <TableCell sx={{ bgcolor: "#f6ebfa" }}>Swab / rinse</TableCell><TableCell sx={{ bgcolor: "#f6ebfa" }}>Spec</TableCell><TableCell sx={{ bgcolor: "#f6ebfa" }} />
                                  </TableRow></TableHead>
                                  <TableBody>
                                    {p.rows.map((r, i) => (
                                      <TableRow key={r.id}>
                                        <TableCell sx={{ color: "text.secondary" }}>Row {i + 1} of {p.rows.length}</TableCell><TableCell>{r.testCode}</TableCell>
                                        <TableCell><MethodChip method={r.sampleType} /></TableCell><TableCell>{r.spec || "—"}</TableCell>
                                        <TableCell sx={{ color: "#15803d" }}>{p.isActive ? "can be received" : "part is inactive"}</TableCell>
                                      </TableRow>
                                    ))}
                                  </TableBody>
                                </Table>
                              </Box>
                            </Collapse>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  ))}
                  {parts.length === 0 && <TableRow><TableCell colSpan={7}><Typography color="text.secondary" sx={{ p: 2, textAlign: "center" }}>
                    {data.parts.length === 0 ? "No parts yet. Add a part or import them from Excel." : "No parts match."}</Typography></TableCell></TableRow>}
                </TableBody>
              </Table>
            </TableContainer>
            <TablePagination component="div" count={parts.length} page={page} rowsPerPage={PAGE_SIZE} rowsPerPageOptions={[PAGE_SIZE]} onPageChange={(_, p) => setPage(p)}
              labelDisplayedRows={() => `Showing ${parts.length ? page * PAGE_SIZE + 1 : 0}–${Math.min(parts.length, (page + 1) * PAGE_SIZE)} of ${parts.length} parts · ${m.testRows} test rows`} />
          </Paper>
        </Grid>
        {form && (
          <Grid size={{ xs: 12, lg: 4 }}>
            <PartPanel form={form} setForm={setForm} tests={tests} busy={busy} error={formError} onSave={() => void save()}
              onDeactivate={() => void save({ isActive: false })} onClose={() => setForm(null)} />
          </Grid>
        )}
      </Grid>

      <MachineDialog open={editMachine} machine={m} onClose={() => setEditMachine(false)} onSaved={() => { setEditMachine(false); load(); }} />
      <ImportPartsDialog open={importing} scope={{ id: m.id, name: m.name }} onClose={() => setImporting(false)} onImported={load} />
    </>
  );
}
