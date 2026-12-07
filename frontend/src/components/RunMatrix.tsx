import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Alert, Box, Button, Chip, LinearProgress, ListItemButton, Menu, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow,
  TextField, Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";
import PictureAsPdfIcon from "@mui/icons-material/PictureAsPdfOutlined";
import { api } from "../lib/api";
import { exportPdf } from "../lib/exportPdf";
import { fmtDate, isoDate, sampleTypeLabel, statusInfo } from "../lib/format";
import { hasValue } from "../lib/readings";
import {
  buildCells, buildColumns, cellKey, cyclePresence, filledPoints, fillDownValue, fitToPoints, hasLimits, limitsText, nextCellDown, previewCell, shortcutValue, zeroPlate,
} from "../lib/matrix";
import type { AddLocationsResult, MatrixResult, MatrixRun, Page, SampleFilter, SampleRow } from "../lib/types";
import { useAuth } from "../auth";
import { StatusChip } from "./common";
import { toEntry, ResultValueInput } from "./SampleDialog";
import { PrepareDialog } from "./PrepareChecklist";

const NOUN: Record<string, [string, string]> = {
  Water: ["point", "points"],
  EnvironmentalMonitoring: ["room", "rooms"],
  AfterCleaning: ["part", "parts"],
};
const count = (n: number, [one, many]: [string, string]) => `${n} ${n === 1 ? one : many}`;

const LEGEND = ["Tab next test", "Enter next location", "A absent", "P detected", "< below 1", "Ctrl+D fill down"];

/**
 * Result entry for Water, EM and After Cleaning: open runs on the left, the selected run as a locations × tests matrix on the right.
 */
export default function RunEntry({ filter, reloadKey, onSaved, focusId, onOpen }: {
  filter: SampleFilter; reloadKey: number; onSaved: (n: number) => void;
  /** Run to show first (e.g. the sample clicked in the register). */
  focusId?: number | null;
  /** Open the sample panel (details, history, review). */
  onOpen?: (id: number) => void;
}) {
  const [runs, setRuns] = useState<SampleRow[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState("");
  const typedRef = useRef(0);
  const select = (id: number) => {
    if (id === selected) return;
    if (typedRef.current > 0 && !window.confirm(`Discard ${typedRef.current} typed result${typedRef.current === 1 ? "" : "s"}?`)) return;
    setSelected(id);
  };

  useEffect(() => {
    api.post<{ page: Page<SampleRow> }>("/api/samples/register", { filter: { ...filter, status: undefined, openOnly: true }, page: 1, pageSize: 200 })
      .then((d) => {
        // A sample that still needs preparation has no tests yet.
        const open = d.page.items.filter((s) => s.status === "Received" || s.status === "InTesting");
        setRuns(open);
        setSelected((cur) => (focusId != null && open.some((s) => s.id === focusId) ? focusId : cur ?? open[0]?.id ?? null));
        setError("");
      })
      .catch((e) => setError(e.message));
  }, [filter, reloadKey, focusId]);

  return (
    <Box sx={{ display: "flex", gap: 2, alignItems: "flex-start", flexDirection: { xs: "column", md: "row" } }}>
      <Paper sx={{ width: { xs: "100%", md: 260 }, flexShrink: 0, overflow: "hidden" }}>
        <Box sx={{ px: 2, py: 1.5, borderBottom: 1, borderColor: "divider" }}>
          <Typography variant="subtitle2">Open runs</Typography>
          <Typography variant="caption" color="text.secondary">{runs ? `${runs.length} prepared with results to enter` : "Loading…"}</Typography>
        </Box>
        {error && <Alert severity="error" sx={{ m: 1 }}>{error}</Alert>}
        {runs?.length === 0 && (
          <Typography color="text.secondary" variant="body2" sx={{ p: 2 }}>
            No prepared samples are waiting for results. Samples that still need preparation are in the Sample register.
          </Typography>
        )}
        {runs?.map((r) => (
          <ListItemButton key={r.id} selected={r.id === selected} onClick={() => select(r.id)} sx={{ display: "block", borderBottom: 1, borderColor: "divider", py: 1.25 }}>
            <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "baseline" }}>
              <Typography variant="body2" sx={{ fontWeight: 700 }}>{r.subject}</Typography>
              <Typography variant="caption" color="text.secondary">{r.sampleNo}</Typography>
            </Stack>
            <Stack direction="row" sx={{ justifyContent: "space-between", mb: 0.5 }}>
              <Typography variant="caption" color="text.secondary">{r.locations} location{r.locations === 1 ? "" : "s"}</Typography>
              <Typography variant="caption" color="text.secondary">{r.entered}/{r.tests} entered</Typography>
            </Stack>
            <LinearProgress variant="determinate" value={r.tests ? (100 * r.entered) / r.tests : 0} />
          </ListItemButton>
        ))}
      </Paper>
      <Box sx={{ flex: 1, minWidth: 0, width: "100%" }}>
        {selected == null
          ? <Paper sx={{ p: 4, textAlign: "center", color: "text.secondary" }}>Select a run to enter its results.</Paper>
          : <RunMatrix key={selected} sampleId={selected} typedRef={typedRef} onChanged={onSaved} onOpen={onOpen} />}
      </Box>
    </Box>
  );
}

const cellSx = { minWidth: 128, verticalAlign: "top", py: 1, px: 1 };

function RunMatrix({ sampleId, onChanged, typedRef, onOpen }: { sampleId: number; onChanged: (savedCount: number) => void; typedRef: { current: number }; onOpen?: (id: number) => void }) {
  const { me } = useAuth();
  const navigate = useNavigate();
  const [run, setRun] = useState<MatrixRun | null>(null);
  const [values, setValues] = useState<Record<number, string>>({});
  const [testDate, setTestDate] = useState(isoDate(new Date()));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [bulkEl, setBulkEl] = useState<HTMLElement | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addError, setAddError] = useState("");
  const [notice, setNotice] = useState("");
  const refs = useRef(new Map<string, HTMLElement>());

  const load = useCallback(() => api.get<MatrixRun>(`/api/samples/${sampleId}/matrix`).then((r) => { setRun(r); setError(""); }).catch((e) => setError(e.message)), [sampleId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    typedRef.current = Object.values(values).filter(hasValue).length;
    return () => { typedRef.current = 0; };
  }, [values, typedRef]);

  const columns = useMemo(() => buildColumns(run?.results ?? []), [run]);
  const cells = useMemo(() => buildCells(run?.results ?? []), [run]);
  const locations = run?.locations ?? [];
  const pendingAt = (row: number, col: number): MatrixResult | undefined => {
    const r = cells.get(cellKey(locations[row].id, columns[col].key));
    return r?.reviewState === "Pending" ? r : undefined;
  };
  const editable = locations.map((_, row) => columns.map((_, col) => !!pendingAt(row, col)));

  if (!run) return error ? <Alert severity="error">{error}</Alert> : <Paper sx={{ p: 3 }}><Typography color="text.secondary">Loading…</Typography></Paper>;

  const category = run.sample.category;
  const total = run.results.length;
  const saved = run.results.filter((r) => r.reviewState !== "Pending").length;
  const pending = run.results.filter((r) => r.reviewState === "Pending");
  const typed = pending.filter((r) => hasValue(values[r.id]));
  const oos = typed.filter((r) => previewCell(values[r.id], r) === "OutOfSpecification").length;
  const done = saved + typed.length;
  const left = total - done;
  const title = run.sample.group?.name ?? run.sample.sampleNo;
  const noLimits = total > 0 && run.results.every((r) => !hasLimits(r));

  const setValue = (id: number, v: string) => setValues((x) => ({ ...x, [id]: v }));
  const focusCell = (row: number, col: number) => refs.current.get(`${row}|${col}`)?.focus();
  const moveDown = (row: number, col: number) => { const n = nextCellDown(editable, row, col); if (n) focusCell(n[0], n[1]); };
  const fillDown = (row: number, col: number) => {
    const target = pendingAt(row, col);
    if (!target) return;
    const above = locations.map((_, r) => (r < row ? (pendingAt(r, col) ? values[pendingAt(r, col)!.id] : undefined) : undefined));
    const src = fillDownValue(above, row);
    if (src != null) setValue(target.id, fitToPoints(src, target.samplingPoints));
  };
  const onCellKey = (e: React.KeyboardEvent, row: number, col: number, r: MatrixResult) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") { e.preventDefault(); fillDown(row, col); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "<" && r.kind === "Count" && r.samplingPoints && r.samplingPoints > 1) {
      e.preventDefault();
      const boxes = [...(e.currentTarget as HTMLElement).querySelectorAll("input")];
      const i = Math.max(0, boxes.indexOf(e.target as HTMLInputElement));
      setValue(r.id, zeroPlate(values[r.id] ?? "", r.samplingPoints, i));
      if (i < boxes.length - 1) boxes[i + 1].focus();
      return;
    }
    const v = shortcutValue(e.key, r.kind, r.samplingPoints);
    if (v !== null) { e.preventDefault(); setValue(r.id, v); return; }
    if (r.kind === "PresenceAbsence" && e.key === "Enter") { e.preventDefault(); moveDown(row, col); }
  };
  const setRef = (row: number, col: number) => (el: HTMLElement | null) => {
    if (el) refs.current.set(`${row}|${col}`, el); else refs.current.delete(`${row}|${col}`);
  };

  const bulk = (what: "absent" | "lt1") => {
    setBulkEl(null);
    setValues((x) => {
      const next = { ...x };
      for (const r of pending) {
        if (hasValue(next[r.id])) continue;
        if (what === "absent" && r.kind === "PresenceAbsence") next[r.id] = "Absent";
        if (what === "lt1" && r.kind === "Count") next[r.id] = "<1";
      }
      return next;
    });
  };
  const canAbsent = pending.some((r) => r.kind === "PresenceAbsence" && !hasValue(values[r.id]));
  const canLt1 = category !== "Water" && pending.some((r) => r.kind === "Count" && !hasValue(values[r.id]));

  const save = async () => {
    setError(""); setNotice("");
    setBusy(true);
    try {
      await api.post("/api/results/enter", { entries: typed.map((r) => toEntry(r.id, values[r.id], r.kind, true, { testDate: testDate || null })) });
      const n = typed.length;
      setValues({});
      await load();
      setNotice(`${n} result(s) saved.`);
      onChanged(n);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const report = () => {
    const rows = run.results.filter((r) => r.reviewState !== "Pending").map((r) => ({
      location: run.locations.find((l) => l.id === r.locationId)?.name ?? "",
      test: r.sampleType ? `${r.testCode} · ${sampleTypeLabel(r.sampleType)}` : r.testCode,
      result: r.rawValue,
      unit: r.unit,
      limits: limitsText(r),
      flag: statusInfo(r.status).label,
    }));
    exportPdf({
      title: `Run report · ${title} · ${run.sample.sampleNo}`,
      criteria: `${title}, sample ${run.sample.sampleNo}, sampled ${fmtDate(run.sample.sampledAt)}; ${rows.length} of ${total} results entered`,
      generatedBy: me.displayName || me.username,
      columns: [
        { key: "location", header: "Location" }, { key: "test", header: "Test" }, { key: "result", header: "Result" },
        { key: "unit", header: "Unit" }, { key: "limits", header: "Limits" }, { key: "flag", header: "Flag" },
      ],
      rows, flagKey: "flag",
    });
  };

  const addLocations = async (ids: number[]) => {
    setAddError("");
    try {
      const res = await api.post<AddLocationsResult>(`/api/samples/${sampleId}/add-locations`, { limitConfigIds: ids });
      setAddOpen(false);
      await load();
      setNotice(res.added > 0 ? `Added ${res.added} test(s) to this run.${res.alreadyPresent ? ` ${res.alreadyPresent} already in the run.` : ""}` : "Everything chosen was already in this run.");
      onChanged(0);
    } catch (e) {
      setAddError((e as Error).message);
    }
  };

  return (
    <Paper>
      <Box sx={{ p: 2, borderBottom: 1, borderColor: "divider" }}>
        <Stack direction="row" spacing={2} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center" }}>
          <Box sx={{ flex: "1 1 260px", minWidth: 0 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
              <Typography variant="h6" sx={{ whiteSpace: "nowrap" }}>{title}</Typography>
              <Chip size="small" label={run.sample.sampleNo} />
            </Stack>
            <Typography variant="body2" color="text.secondary">
              Sampled {fmtDate(run.sample.sampledAt)} · {count(locations.length, NOUN[category] ?? ["location", "locations"])} · {total} result{total === 1 ? "" : "s"}
            </Typography>
          </Box>
          <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center" }}>
            <Box sx={{ minWidth: 150 }}>
              <Typography variant="caption" color="text.secondary">{done} of {total} typed</Typography>
              <LinearProgress variant="determinate" value={total ? (100 * done) / total : 0} />
            </Box>
            <TextField type="date" size="small" label="Test date" value={testDate} onChange={(e) => setTestDate(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
            <Button endIcon={<ArrowDropDownIcon />} onClick={(e) => setBulkEl(e.currentTarget)}>Bulk fill</Button>
            <Menu anchorEl={bulkEl} open={!!bulkEl} onClose={() => setBulkEl(null)}>
              <MenuItem disabled={!canAbsent} onClick={() => bulk("absent")}>Set empty presence/absence to Absent</MenuItem>
              {category !== "Water" && <MenuItem disabled={!canLt1} onClick={() => bulk("lt1")}>Fill empty counts with &lt;1</MenuItem>}
            </Menu>
            {onOpen && <Button onClick={() => onOpen(sampleId)}>Details</Button>}
            <Button startIcon={<PictureAsPdfIcon />} onClick={report} disabled={saved === 0}>Run report</Button>
          </Stack>
        </Stack>
      </Box>

      <Box sx={{ p: 2, pb: 0 }}>
        {error && <Alert severity="error" sx={{ mb: 1.5 }}>{error}</Alert>}
        {notice && <Alert severity="success" sx={{ mb: 1.5 }} onClose={() => setNotice("")}>{notice}</Alert>}
        {noLimits && (
          <Alert severity="warning" sx={{ mb: 1.5 }}
            action={me.role === "Supervisor" ? <Button color="inherit" size="small" onClick={() => navigate("/setup")}>Set limits</Button> : undefined}>
            No limits are set for these tests, so results save without an automatic flag.
            {me.role !== "Supervisor" && " Ask a supervisor to set limits in Setup."}
          </Alert>
        )}
      </Box>

      <Box sx={{ overflowX: "auto" }}>
        <Table size="small" sx={{ "& td, & th": { borderRight: 1, borderColor: "divider" } }}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ position: "sticky", left: 0, bgcolor: "background.paper", zIndex: 2, minWidth: 160 }}>Location</TableCell>
              {columns.map((c) => (
                <TableCell key={c.key} sx={{ verticalAlign: "bottom" }}>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>{c.testCode}{c.sampleType ? ` · ${sampleTypeLabel(c.sampleType)}` : ""}</Typography>
                  <Typography variant="caption" color="text.secondary">{c.kind === "PresenceAbsence" ? "absence" : c.unit || "count"}</Typography>
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {locations.map((loc, row) => (
              <TableRow key={loc.id} hover>
                <TableCell sx={{ position: "sticky", left: 0, bgcolor: "background.paper", zIndex: 1, verticalAlign: "top" }}>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>{loc.name}{loc.kind === "LAF" ? " (LAF)" : ""}</Typography>
                  <Typography variant="caption" color="text.secondary">{[loc.description !== loc.name && loc.description, loc.grade && `Grade ${loc.grade}`].filter(Boolean).join(" · ") || " "}</Typography>
                </TableCell>
                {columns.map((c, col) => {
                  const r = cells.get(cellKey(loc.id, c.key));
                  if (!r) return <TableCell key={c.key} sx={{ ...cellSx, color: "text.disabled", textAlign: "center", bgcolor: "action.hover" }} aria-label="not applicable">—</TableCell>;
                  if (r.reviewState !== "Pending")
                    return (
                      <TableCell key={c.key} sx={cellSx}>
                        <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", flexWrap: "wrap" }} useFlexGap title={r.readings ? `Readings: ${r.readings.replace(/;/g, ", ")}` : undefined}>
                          <Typography variant="body2" sx={{ fontWeight: 700 }}>{r.rawValue}</Typography>
                          {r.status !== "LimitsNotConfigured" && <StatusChip status={r.status} />}
                        </Stack>
                      </TableCell>
                    );
                  const value = values[r.id] ?? "";
                  const flag = previewCell(value, r);
                  const info = flag && flag !== "WithinLimits" && flag !== "LimitsNotConfigured" ? statusInfo(flag) : null;
                  const partial = r.kind === "Count" && r.samplingPoints && r.samplingPoints > 1 && hasValue(value) && filledPoints(value) < r.samplingPoints;
                  return (
                    <TableCell key={c.key} sx={{ ...cellSx, bgcolor: info?.bg, outline: info ? `1px solid ${info.color}` : undefined, outlineOffset: -1 }}
                      onKeyDown={(e) => onCellKey(e, row, col, r)}>
                      {r.kind === "PresenceAbsence" ? (
                        <Box component="button" type="button" ref={setRef(row, col)} aria-label={`${loc.name} ${c.testCode}: ${value || "empty"}`}
                          onClick={() => setValue(r.id, cyclePresence(value))}
                          sx={{
                            font: "inherit", fontSize: 12, fontWeight: 700, cursor: "pointer", px: 1.25, py: 0.4, borderRadius: 4, minWidth: 84,
                            border: "1px", borderStyle: value ? "solid" : "dashed", borderColor: value === "Absent" ? "#166534" : value ? "#991b1b" : "text.disabled",
                            bgcolor: value === "Absent" ? "#dcfce7" : value ? "#fee2e2" : "transparent",
                            color: value === "Absent" ? "#166534" : value ? "#991b1b" : "text.secondary",
                            "&:focus-visible": { outline: "2px solid", outlineColor: "primary.main" },
                          }}>
                          {value || "type A / P"}
                        </Box>
                      ) : (
                        <Box sx={{ "& .MuiTextField-root": { width: "100%", minWidth: 120 }, "& .MuiInputBase-input": { py: 0.75, fontSize: 13 } }}>
                          <ResultValueInput kind="Count" monitoring points={r.samplingPoints} value={value} onChange={(v) => setValue(r.id, v)}
                            inputRef={setRef(row, col)} onEnter={() => moveDown(row, col)} />
                        </Box>
                      )}
                      <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", mt: 0.25 }}>
                        {(r.kind === "Count" || hasLimits(r) || info) && (
                          <Typography variant="caption" color={info ? undefined : "text.secondary"} sx={{ color: info?.color, fontWeight: info ? 700 : undefined }}>
                            {info ? `${info.label} · ` : ""}{limitsText(r)}
                          </Typography>
                        )}
                        {partial && <Typography variant="caption" sx={{ color: "warning.main", fontWeight: 700 }}>{filledPoints(value)}/{r.samplingPoints}</Typography>}
                      </Stack>
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
            <TableRow>
              <TableCell colSpan={columns.length + 1} sx={{ borderRight: 0 }}>
                <Button fullWidth startIcon={<AddIcon />} onClick={() => { setAddError(""); setAddOpen(true); }}
                  sx={{ border: "1px dashed", borderColor: "divider", textTransform: "none", color: "text.secondary" }}>
                  Add a location that was also sampled in this run
                </Button>
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </Box>

      <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ p: 2, alignItems: { md: "center" }, borderTop: 1, borderColor: "divider" }}>
        <Stack direction="row" spacing={1} useFlexGap sx={{ flex: 1, flexWrap: "wrap" }}>
          {LEGEND.map((l) => <Chip key={l} size="small" variant="outlined" label={l} />)}
        </Stack>
        <Typography variant="body2" color="text.secondary">
          {typed.length} typed · <Box component="span" sx={{ color: oos ? "error.main" : undefined, fontWeight: oos ? 700 : undefined }}>{oos} out of spec (preview)</Box> · {left} left
        </Typography>
        <Button variant="contained" disabled={busy || typed.length === 0} onClick={save}>Save {typed.length} result{typed.length === 1 ? "" : "s"}</Button>
      </Stack>

      {run.sample.group && (
        <PrepareDialog open={addOpen} title={`Add locations to ${run.sample.sampleNo}`} groupId={run.sample.group.id} category={category}
          saveLabel="Add to run" hideStorage error={addError} onClose={() => setAddOpen(false)} onSave={(p) => addLocations(p.limitConfigIds)} />
      )}
    </Paper>
  );
}
