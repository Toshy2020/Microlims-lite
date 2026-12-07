import { useEffect, useMemo, useRef, useState } from "react";
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Autocomplete, Box, Button, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent,
  DialogTitle, FormControlLabel, Grid, IconButton, MenuItem, Paper, Radio, RadioGroup, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField,
  Tooltip, Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import CheckIcon from "@mui/icons-material/Check";
import UploadIcon from "@mui/icons-material/UploadFileOutlined";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import WarningIcon from "@mui/icons-material/WarningAmberOutlined";
import { api } from "../lib/api";
import type {
  ImportDecisions, ImportField, ImportMapping, ImportOptions, ImportPlan, ImportResult, ImportUpload, MachineList, MachineRow, PlanRow, TestDef,
} from "../lib/types";
import { IMPORT_FIELDS, guessMapping, missingRequired, summaryEquation } from "../lib/machines";
import { CodeChip, MethodChip } from "./machineBits";

const STEPS = ["Upload file", "Match columns", "Review and import"];
const NOT_IMPORTED = "";
type Filter = "all" | "new" | "duplicates" | "errors" | "decision";
const PREVIEW_ROWS = 100;

function StepHeader({ step }: { step: number }) {
  return (
    <Stack direction="row" spacing={3} sx={{ px: 3, py: 1.5, bgcolor: "#f9fafb", borderTop: "1px solid #e5e7eb", borderBottom: "1px solid #e5e7eb", alignItems: "center", flexWrap: "wrap" }}>
      {STEPS.map((label, i) => (
        <Stack key={label} direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <Box sx={{
            width: 24, height: 24, borderRadius: "50%", display: "grid", placeItems: "center", fontSize: 12, fontWeight: 700,
            bgcolor: i < step ? "#dcfce7" : i === step ? "primary.main" : "#e5e7eb", color: i < step ? "#166534" : i === step ? "#fff" : "#6b7280",
          }}>
            {i < step ? <CheckIcon sx={{ fontSize: 14 }} /> : i + 1}
          </Box>
          <Typography variant="body2" sx={{ fontWeight: i === step ? 700 : 500, color: i === step ? "primary.main" : "text.secondary" }}>{label}</Typography>
        </Stack>
      ))}
    </Stack>
  );
}

function ResultChips({ row }: { row: PlanRow }) {
  const chip = (label: string, bg: string, fg: string) => <Chip size="small" label={label} sx={{ bgcolor: bg, color: fg, fontWeight: 600, height: 22 }} />;
  const machine = row.machineState === "New" ? chip("New machine", "#f3e4fb", "#6b1d8f")
    : row.machineState === "Mapped" ? chip("Existing machine (chosen)", "#dcfce7", "#166534") : chip("Existing machine", "#dcfce7", "#166534");
  return (
    <Stack spacing={0.5} sx={{ alignItems: "flex-start" }}>
      <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: "wrap" }}>
        {row.outcome === "NewPart" && <>{machine}{row.twoTestRows && chip("2 test rows", "#f3e4fb", "#6b1d8f")}</>}
        {row.outcome === "UpdatesMethod" && <Tooltip title={row.message}>{chip("Updates method", "#dbeafe", "#1d4ed8")}</Tooltip>}
        {row.outcome === "DuplicateSkip" && <Tooltip title={row.message}>{chip("Duplicate part — skip", "#e5e7eb", "#374151")}</Tooltip>}
        {row.outcome === "SkippedInactive" && chip("Skipped — machine inactive", "#e5e7eb", "#374151")}
        {row.outcome === "NeedsDecision" && chip("Machine is inactive — needs your decision", "#fef3c7", "#92400e")}
        {row.outcome === "Error" && chip(`Error: ${row.message}`, "#fee2e2", "#991b1b")}
      </Stack>
      {row.warning && <Typography variant="caption" sx={{ color: "#92400e", display: "flex", alignItems: "center", gap: 0.5 }}><WarningIcon sx={{ fontSize: 14 }} />{row.warning}</Typography>}
    </Stack>
  );
}

/** "Import parts from Excel": upload, match columns, review (nothing is written until the final confirm). */
export default function ImportPartsDialog({ open, onClose, onImported, scope }: {
  open: boolean; onClose: () => void; onImported: () => void; scope?: { id: number; name: string };
}) {
  const [step, setStep] = useState(0);
  const [upload, setUpload] = useState<ImportUpload | null>(null);
  const [mapping, setMapping] = useState<ImportMapping | null>(null);
  const [tests, setTests] = useState<TestDef[]>([]);
  const [machines, setMachines] = useState<MachineRow[]>([]);
  const [options, setOptions] = useState<ImportOptions>({ createMachines: true, skipExisting: true, updateMethod: false, testDefId: 0, scopeMachineId: scope?.id ?? null });
  const [decisions, setDecisions] = useState<ImportDecisions>({ mapToMachine: {}, inactiveMachines: {} });
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [planning, setPlanning] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const planSeq = useRef(0);

  useEffect(() => {
    if (!open) return;
    setStep(0); setUpload(null); setMapping(null); setPlan(null); setResult(null); setError(""); setFilter("all"); setNewOpen(false);
    setDecisions({ mapToMachine: {}, inactiveMachines: {} });
    void Promise.all([api.get<TestDef[]>("/api/tests"), api.get<MachineList>("/api/machines?status=all&pageSize=1000")]).then(([t, m]) => {
      const usable = t.filter((x) => x.isActive && x.kind === "Count");
      setTests(usable);
      setMachines(m.items);
      setOptions({ createMachines: true, skipExisting: true, updateMethod: false, scopeMachineId: scope?.id ?? null,
        testDefId: (usable.find((x) => x.code === "After cleaning TAMC") ?? usable[0])?.id ?? 0 });
    });
  }, [open, scope?.id]);

  const body = useMemo(() => upload && mapping ? { token: upload.token, mapping, options, decisions } : null, [upload, mapping, options, decisions]);

  // Re-plan on the server whenever anything on the review step changes.
  useEffect(() => {
    if (step !== 2 || !body || options.testDefId === 0) return;
    const seq = ++planSeq.current;
    setPlanning(true);
    const t = setTimeout(() => {
      api.post<ImportPlan>("/api/machines/import/plan", body).then((p) => {
        if (seq !== planSeq.current) return;
        setPlan(p); setError("");
        if (p.sheetMachines.some((m) => m.state === "NameConflict" || m.state === "None")) setNewOpen(true);
      }).catch((e) => { if (seq === planSeq.current) setError((e as Error).message); }).finally(() => { if (seq === planSeq.current) setPlanning(false); });
    }, 150);
    return () => clearTimeout(t);
  }, [step, body, options.testDefId]);

  const chooseFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setError("");
    try {
      const u = await api.upload<ImportUpload>("/api/machines/import/upload", file);
      setUpload(u);
      setMapping(guessMapping(u.headers));
      setStep(1);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const setColumn = (col: number, field: string) => {
    setMapping((prev) => {
      const next = { ...prev! };
      for (const f of IMPORT_FIELDS) if (next[f.key] === col) next[f.key] = null;
      if (field !== NOT_IMPORTED) next[field as ImportField] = col;
      return next;
    });
  };
  const fieldOfColumn = (col: number) => IMPORT_FIELDS.find((f) => mapping?.[f.key] === col)?.key ?? NOT_IMPORTED;

  const commit = async () => {
    if (!body) return;
    setBusy(true); setError("");
    try {
      setResult(await api.post<ImportResult>("/api/machines/import/commit", body));
      setStep(3);
      onImported();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const missing = mapping ? missingRequired(mapping, !!scope) : [];
  const s = plan?.summary;
  const shownRows = useMemo(() => {
    const rows = plan?.rows ?? [];
    return rows.filter((r) => filter === "all" || (filter === "new" && r.machineState === "New") || (filter === "duplicates" && r.outcome === "DuplicateSkip")
      || (filter === "errors" && r.outcome === "Error") || (filter === "decision" && r.outcome === "NeedsDecision"));
  }, [plan, filter]);

  const newSheetMachines = plan?.sheetMachines.filter((m) => m.state === "New" || m.state === "NameConflict" || m.state === "None" || (m.state === "Mapped")) ?? [];
  const inactiveSheetMachines = (() => {
    const seen = new Map<number, { id: number; name: string; rows: number }>();
    for (const m of plan?.sheetMachines ?? []) if (m.matchedInactive && m.matchedId !== null) {
      const cur = seen.get(m.matchedId);
      seen.set(m.matchedId, { id: m.matchedId, name: m.matchedName ?? "", rows: (cur?.rows ?? 0) + m.rows });
    }
    return [...seen.values()];
  })();
  const existingAdds = plan?.sheetMachines.filter((m) => m.state === "Existing" || m.state === "Mapped") ?? [];
  const renamed = existingAdds.filter((m) => m.matchedName && m.name.trim().toLowerCase() !== m.matchedName.trim().toLowerCase());

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="xl" fullWidth slotProps={{ paper: { sx: { height: { md: "calc(100vh - 64px)" } } } }}>
      <DialogTitle sx={{ pb: 1.5 }}>
        <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "flex-start" }}>
          <Box>
            <Typography variant="h6">Import parts from Excel{scope ? ` · ${scope.name}` : ""}</Typography>
            <Typography variant="body2" color="text.secondary">
              {upload ? `${upload.fileName} · ${upload.rowCount} rows${plan && !scope ? ` · ${plan.sheetMachines.length} machines` : ""} · ` : ""}nothing is saved until you confirm
            </Typography>
          </Box>
          <IconButton aria-label="Close" onClick={onClose} disabled={busy}><CloseIcon /></IconButton>
        </Stack>
      </DialogTitle>
      <StepHeader step={Math.min(step, 3)} />
      <DialogContent sx={{ p: 0, display: "flex", flexDirection: "column" }}>
        {error && <Alert severity="error" sx={{ m: 2, mb: 0 }}>{error}</Alert>}

        {step === 0 && (
          <Box sx={{ p: 3 }}>
            <Paper onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void chooseFile(e.dataTransfer.files[0]); }}
              sx={{ p: 5, textAlign: "center", borderStyle: "dashed", borderWidth: 2, borderColor: "#c4b5d0", bgcolor: "#fbf8fd" }}>
              <UploadIcon sx={{ fontSize: 40, color: "primary.main" }} />
              <Typography variant="subtitle1" sx={{ mt: 1 }}>Choose an Excel file (.xlsx)</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                The first worksheet is read; the first non-empty row is the header. Up to 5000 rows and 10 MB.
              </Typography>
              <input ref={fileInput} hidden type="file" accept=".xlsx" onChange={(e) => { void chooseFile(e.target.files?.[0]); e.target.value = ""; }} />
              <Button variant="contained" disabled={busy} onClick={() => fileInput.current?.click()} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined}>
                {busy ? "Reading file…" : "Choose file"}
              </Button>
            </Paper>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
              Expected columns: machine name{scope ? " (optional, this machine is used)" : ""}, machine code, department, part name, part code and the sample method
              (Swab, Rinse, or Swab &amp; Rinse). Other columns are ignored.
            </Typography>
          </Box>
        )}

        {step === 1 && upload && mapping && (
          <Box sx={{ p: 3 }}>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
              Tell us what each column holds. We guessed from the header text; set a column to “Not imported” to ignore it.
            </Typography>
            {missing.length > 0 && <Alert severity="warning" sx={{ mb: 2 }}>Still needed: {missing.join(", ")}.</Alert>}
            <Paper sx={{ overflowX: "auto" }}>
              <Table size="small">
                <TableHead><TableRow><TableCell>Column in your file</TableCell><TableCell>Examples</TableCell><TableCell sx={{ width: 240 }}>Import as</TableCell></TableRow></TableHead>
                <TableBody>
                  {upload.headers.map((h, i) => (
                    <TableRow key={i}>
                      <TableCell><b>{h}</b></TableCell>
                      <TableCell><Typography variant="body2" color="text.secondary" noWrap sx={{ maxWidth: 420 }}>
                        {upload.sampleRows.map((r) => r[i]).filter(Boolean).slice(0, 3).join(" · ") || "—"}
                      </Typography></TableCell>
                      <TableCell>
                        <TextField select fullWidth value={fieldOfColumn(i)} onChange={(e) => setColumn(i, e.target.value)} aria-label={`Import ${h} as`}>
                          <MenuItem value={NOT_IMPORTED}><Typography color="text.secondary">Not imported</Typography></MenuItem>
                          {IMPORT_FIELDS.map((f) => <MenuItem key={f.key} value={f.key}>{f.label}{f.required && !(scope && f.key === "machine") ? " (required)" : ""}</MenuItem>)}
                        </TextField>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Paper>
          </Box>
        )}

        {step === 2 && upload && mapping && (
          <Grid container spacing={2} sx={{ p: 3 }}>
            <Grid size={{ xs: 12, md: 4 }}>
              <Paper sx={{ mb: 2 }}>
                <Typography variant="subtitle2" sx={{ p: 1.5, borderBottom: "1px solid #e5e7eb" }}>Your columns</Typography>
                {upload.headers.map((h, i) => {
                  const f = IMPORT_FIELDS.find((x) => mapping[x.key] === i);
                  return (
                    <Stack key={i} direction="row" sx={{ px: 1.5, py: 0.75, justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid #f1f3f5" }}>
                      <Typography variant="body2" noWrap sx={{ mr: 1 }}>{h}</Typography>
                      <Chip size="small" label={f?.label ?? "Not imported"} color={f ? "primary" : "default"} variant={f ? "outlined" : "filled"} sx={{ height: 22 }} />
                    </Stack>
                  );
                })}
              </Paper>
              <Paper sx={{ mb: 2 }}>
                <Typography variant="subtitle2" sx={{ p: 1.5, borderBottom: "1px solid #e5e7eb" }}>Options</Typography>
                <Stack sx={{ px: 1.5, py: 0.5 }}>
                  {!scope && <FormControlLabel control={<Checkbox checked={options.createMachines} onChange={(e) => setOptions({ ...options, createMachines: e.target.checked })} />} label="Create machines that do not exist yet" />}
                  <FormControlLabel control={<Checkbox checked={options.skipExisting} onChange={(e) => setOptions({ ...options, skipExisting: e.target.checked })} />} label="Skip parts that already exist" />
                  <FormControlLabel control={<Checkbox checked={options.updateMethod} onChange={(e) => setOptions({ ...options, updateMethod: e.target.checked })} />} label="Update method on existing parts" />
                </Stack>
                <Box sx={{ px: 1.5, pb: 1.5 }}>
                  <TextField select fullWidth label="Test for new parts" value={options.testDefId || ""} onChange={(e) => setOptions({ ...options, testDefId: Number(e.target.value) })}>
                    {tests.map((t) => <MenuItem key={t.id} value={t.id}>{t.code}{t.name !== t.code ? ` — ${t.name}` : ""}</MenuItem>)}
                  </TextField>
                </Box>
              </Paper>
              <Alert severity="info" icon={false} sx={{ bgcolor: "#f6ebfa", color: "#4a1260" }}>
                Swab and Rinse import as one method each. <b>Swab &amp; Rinse</b> is kept as one method and creates two test rows, one Swab and one Rinse.
              </Alert>
            </Grid>

            <Grid size={{ xs: 12, md: 8 }}>
              {inactiveSheetMachines.length > 0 && (
                <Alert severity="warning" sx={{ mb: 2 }}>
                  <Typography variant="body2" sx={{ fontWeight: 700, mb: 1 }}>These machines are inactive. Decide for each one before importing.</Typography>
                  <Stack spacing={1}>
                    {inactiveSheetMachines.map((m) => (
                      <Stack key={m.id} direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ alignItems: { sm: "center" } }}>
                        <Typography variant="body2" sx={{ minWidth: 200 }}><b>{m.name}</b> · {m.rows} {m.rows === 1 ? "row" : "rows"}</Typography>
                        <RadioGroup row value={decisions.inactiveMachines[m.id] ?? ""} onChange={(e) =>
                          setDecisions({ ...decisions, inactiveMachines: { ...decisions.inactiveMachines, [m.id]: e.target.value as "activate" | "skip" } })}>
                          <FormControlLabel value="activate" control={<Radio size="small" />} label="Activate and import" />
                          <FormControlLabel value="skip" control={<Radio size="small" />} label="Skip its rows" />
                        </RadioGroup>
                      </Stack>
                    ))}
                  </Stack>
                </Alert>
              )}

              {!scope && newSheetMachines.length > 0 && (
                <Accordion expanded={newOpen} onChange={(_, v) => setNewOpen(v)} disableGutters sx={{ mb: 2 }}>
                  <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                    <Typography variant="body2">
                      <b>{newSheetMachines.filter((m) => m.state !== "Mapped").length} machines are not in the list yet.</b>{" "}
                      Each is created as a new machine unless you add it to an existing one.
                    </Typography>
                  </AccordionSummary>
                  <AccordionDetails sx={{ maxHeight: 260, overflowY: "auto" }}>
                    <Stack spacing={1}>
                      {newSheetMachines.map((m) => {
                        const chosen = decisions.mapToMachine[m.key];
                        return (
                          <Stack key={m.key} direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ alignItems: { sm: "center" } }}>
                            <Box sx={{ width: { sm: 260 } }}>
                              <Typography variant="body2" sx={{ fontWeight: 600 }}>{m.name}</Typography>
                              <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                                <CodeChip code={m.code} emptyLabel="no code" />
                                <Typography variant="caption" color="text.secondary">{m.rows} {m.rows === 1 ? "row" : "rows"}</Typography>
                              </Stack>
                            </Box>
                            <Autocomplete size="small" sx={{ flex: 1, minWidth: 240 }} options={machines} getOptionLabel={(o) => `${o.name}${o.code ? ` (${o.code})` : ""}`}
                              value={machines.find((x) => x.id === chosen) ?? null} isOptionEqualToValue={(a, b) => a.id === b.id}
                              onChange={(_, v) => {
                                const next = { ...decisions.mapToMachine };
                                if (v) next[m.key] = v.id; else delete next[m.key];
                                setDecisions({ ...decisions, mapToMachine: next });
                              }}
                              renderInput={(p) => <TextField {...p} placeholder={m.state === "NameConflict" ? "Name already used — add to existing machine" : "Create as new machine"}
                                label="Add to existing machine" error={m.state === "NameConflict" || m.state === "None"} />} />
                          </Stack>
                        );
                      })}
                    </Stack>
                  </AccordionDetails>
                </Accordion>
              )}

              {renamed.length > 0 && (
                <Alert severity="warning" sx={{ mb: 2 }}>
                  <b>{renamed.length} {renamed.length === 1 ? "machine already exists" : "machines already exist"}.</b>{" "}
                  {renamed.slice(0, 3).map((m) => `“${m.name}” will add parts to ${m.matchedName}`).join(", ")}{renamed.length > 3 ? " and more" : ""}. No new machine is created for those rows.
                </Alert>
              )}

              <Stack direction="row" spacing={1} sx={{ mb: 1, alignItems: "center" }}>
                <Typography variant="subtitle2">Preview <Typography component="span" variant="body2" color="text.secondary">
                  first {Math.min(PREVIEW_ROWS, shownRows.length)} of {shownRows.length} rows</Typography></Typography>
                {planning && <CircularProgress size={16} />}
                <Box sx={{ flex: 1 }} />
                <TextField select label="Show" value={filter} onChange={(e) => setFilter(e.target.value as Filter)} sx={{ minWidth: 190 }}>
                  <MenuItem value="all">All rows</MenuItem><MenuItem value="new">New machines</MenuItem><MenuItem value="duplicates">Duplicates</MenuItem>
                  <MenuItem value="errors">Errors</MenuItem><MenuItem value="decision">Needs decision</MenuItem>
                </TextField>
              </Stack>
              <Paper sx={{ overflowX: "auto", opacity: planning ? 0.6 : 1 }}>
                <Table size="small">
                  <TableHead><TableRow><TableCell>Machine</TableCell><TableCell>Part</TableCell><TableCell>Code</TableCell><TableCell>Method</TableCell><TableCell>Result</TableCell></TableRow></TableHead>
                  <TableBody>
                    {shownRows.slice(0, PREVIEW_ROWS).map((r) => (
                      <TableRow key={r.index}>
                        <TableCell>
                          {scope ? <Typography variant="body2">{scope.name}</Typography> : (<>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>{r.machine || "—"}</Typography>
                            {r.machine && <CodeChip code={r.machineCode} emptyLabel="no code" />}
                          </>)}
                        </TableCell>
                        <TableCell>{r.part || "—"}</TableCell>
                        <TableCell><CodeChip code={r.partCode} /></TableCell>
                        <TableCell>{["Swab", "Rinse", "Swab+Rinse"].includes(r.method) ? <MethodChip method={r.method} /> : <Typography variant="body2">{r.method || "—"}</Typography>}</TableCell>
                        <TableCell><ResultChips row={r} /></TableCell>
                      </TableRow>
                    ))}
                    {shownRows.length === 0 && <TableRow><TableCell colSpan={5}><Typography color="text.secondary" sx={{ p: 2, textAlign: "center" }}>No rows in this view.</Typography></TableCell></TableRow>}
                  </TableBody>
                </Table>
              </Paper>
              {s && (
                <Stack direction="row" spacing={2} useFlexGap sx={{ mt: 1.5, flexWrap: "wrap" }}>
                  {[[s.rowsAddedToExisting, "rows add to existing machines"], [s.newMachines, "new machines"], [s.duplicatesSkipped, "duplicates skipped"],
                    [s.errors, "rows with errors"], [s.needsDecision, "need your decision"], [s.warnings, "with a warning"]].map(([n, label]) => (
                    <Typography key={label as string} variant="body2" color="text.secondary"><b>{n}</b> {label}</Typography>
                  ))}
                </Stack>
              )}
            </Grid>
          </Grid>
        )}

        {step === 3 && result && (
          <Box sx={{ p: 3 }}>
            <Alert severity="success">
              Imported {result.partsCreated} new {result.partsCreated === 1 ? "part" : "parts"}
              {result.partsUpdated > 0 && ` and updated ${result.partsUpdated} existing ${result.partsUpdated === 1 ? "part" : "parts"}`}.
              {" "}{result.machinesCreated} new machines created, {result.testRowsCreated} test rows added.
            </Alert>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>{summaryEquation(result.summary)}.</Typography>
          </Box>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 1.5, borderTop: "1px solid #e5e7eb", justifyContent: "space-between" }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          {step === 2 && s && (
            <>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>{summaryEquation(s)}</Typography>
              <Typography variant="caption" color="text.secondary">
                {s.newMachines} new machines · {s.twoTestRows} rows create 2 test rows · {s.errors > 0 ? `${s.errors} rows with errors will not be imported` : "no errors"}
              </Typography>
            </>
          )}
        </Box>
        <Stack direction="row" spacing={1}>
          {step === 3 ? <Button variant="contained" onClick={onClose}>Close</Button> : (
            <>
              <Button onClick={onClose} disabled={busy}>Cancel</Button>
              {step > 0 && <Button onClick={() => setStep(step - 1)} disabled={busy}>Back</Button>}
              {step === 1 && <Button variant="contained" disabled={missing.length > 0} onClick={() => setStep(2)}>Next</Button>}
              {step === 2 && (
                <Tooltip title={s && s.needsDecision > 0 ? "Decide what to do with the inactive machines first." : s && s.importCount === 0 ? "There is nothing to import." : ""}>
                  <span>
                    <Button variant="contained" disabled={busy || planning || !s?.canImport} onClick={commit}>
                      {busy ? "Importing…" : `Import ${s?.importCount ?? 0} parts`}
                    </Button>
                  </span>
                </Tooltip>
              )}
            </>
          )}
        </Stack>
      </DialogActions>
    </Dialog>
  );
}
