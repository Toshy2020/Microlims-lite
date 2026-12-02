import { useCallback, useEffect, useState } from "react";
import {
  Alert, Autocomplete, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Grid, IconButton, MenuItem, Stack, Table,
  TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from "@mui/material";
import EditIcon from "@mui/icons-material/EditOutlined";
import { api } from "../lib/api";
import type { Category, HistoryEntry, Item, Location, ResultKind, ResultStatus, ReviewState, SampleStatus } from "../lib/types";
import { EM_SAMPLE_TYPES, categoryLabel, fmtDate, fmtDateTime, isoDate, isoDateTime, sampleTypeLabel, statusInfo, usesItem } from "../lib/format";
import { useAuth } from "../auth";
import { SampleStatusChip, StatusChip, useLookups } from "./common";

interface SampleEventEntry { id: number; at: string; by: string; action: string; details: string }

interface SampleDetail {
  id: number;
  sampleNo: string;
  category: Category;
  item: Item | null;
  location: Location | null;
  batchLot: string;
  supplier: string;
  samplingPosition: string;
  sampleType: string;
  sampledAt: string;
  cleaningDate: string | null;
  comments: string;
  receivedBy: string;
  receivedAt: string;
  status: SampleStatus;
  controlNumber: string;
  causeOfTesting: string;
  productionStage: string;
  sampledBy: string;
  quantity: string;
  mfgDate: string | null;
  expDate: string | null;
  previousProduct: string;
  previousBatch: string;
  cleaningTechniques: string;
  voidReason: string;
  events: SampleEventEntry[];
  results: {
    id: number; testCode: string; testName: string; kind: ResultKind; rawValue: string; status: ResultStatus;
    alertLimit: string; actionLimit: string; specLimit: string; unit: string; testDate: string | null; readDate: string | null;
    organismText: string; analyst: string; reviewState: ReviewState; reviewedBy: string; reviewedAt: string | null;
    history: HistoryEntry[];
  }[];
}
type Result = SampleDetail["results"][number];

/** Result entry box shared by the sample panel and the grid. */
export function ResultValueInput({ kind, value, onChange, inputRef, onEnter, label }: {
  kind: ResultKind; value: string; onChange: (v: string) => void; label?: string;
  inputRef?: (el: HTMLInputElement | null) => void; onEnter?: () => void;
}) {
  if (kind === "PresenceAbsence")
    return (
      <TextField select label={label} value={value} onChange={(e) => onChange(e.target.value)} sx={{ minWidth: 130 }} inputRef={inputRef}>
        <MenuItem value="">–</MenuItem>
        <MenuItem value="Absent">Absent</MenuItem>
        <MenuItem value="Present">Present</MenuItem>
      </TextField>
    );
  return (
    <TextField label={label} value={value} onChange={(e) => onChange(e.target.value)} placeholder="e.g. 3, <1, TNTC" sx={{ width: 140 }}
      inputRef={inputRef} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onEnter?.(); } }} />
  );
}

export default function SampleDialog({ sampleId, onClose, onChanged }: { sampleId: number | null; onClose: () => void; onChanged?: () => void }) {
  const { me, isSupervisor } = useAuth();
  const [s, setS] = useState<SampleDetail | null>(null);
  const [editing, setEditing] = useState<Result | null>(null);
  const [value, setValue] = useState("");
  const [organism, setOrganism] = useState("");
  const [reason, setReason] = useState("");
  const [drafts, setDrafts] = useState<Record<number, { value: string; organism: string }>>({});
  const [dates, setDates] = useState({ testDate: isoDate(new Date()), readDate: "" });
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [voidOpen, setVoidOpen] = useState(false);
  const [voidReason, setVoidReason] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => {
    if (sampleId) api.get<SampleDetail>(`/api/samples/${sampleId}`).then(setS).catch((e) => setError(e.message));
  }, [sampleId]);
  useEffect(() => { setS(null); setError(""); setDrafts({}); setEditing(null); load(); }, [load]);

  const changed = () => { load(); onChanged?.(); };
  const run = async (fn: () => Promise<unknown>) => {
    setError("");
    try { await fn(); changed(); return true; } catch (e) { setError((e as Error).message); return false; }
  };

  const isVoid = s?.status === "Void";
  const pending = (s?.results ?? []).filter((r) => r.reviewState === "Pending");
  const done = (s?.results ?? []).filter((r) => r.reviewState !== "Pending");
  const reasonNeeded = editing && (editing.reviewState === "Reviewed" || editing.analyst !== me.username);
  const canEdit = (r: Result) => !isVoid && (isSupervisor || (r.reviewState === "Entered" && r.analyst === me.username));
  const canEditDetails = !!s && !isVoid && (isSupervisor || (s.status === "Received" && s.receivedBy === me.username));

  const enterPending = () =>
    run(async () => {
      await api.post("/api/results/enter", {
        entries: pending.map((r) => ({
          resultId: r.id, rawValue: drafts[r.id]?.value ?? "", organismText: drafts[r.id]?.organism ?? "",
          testDate: dates.testDate || null, readDate: dates.readDate || null,
        })),
      });
      setDrafts({});
    });

  const subject = s?.item ? `${s.item.name} (${s.item.code})` : s?.location ? `${s.location.group} / ${s.location.name}` : "";
  const history = [
    ...(s?.results ?? []).flatMap((r) => r.history.map((h) => ({ key: `h${h.id}`, at: h.at, by: h.by, test: r.testCode,
      what: `${h.action}${h.field ? ` ${h.field}` : ""}${h.oldValue || h.newValue ? `: ${histValue(h.field, h.oldValue)} → ${histValue(h.field, h.newValue)}` : ""}`, reason: h.reason }))),
    ...(s?.events ?? []).map((e) => ({ key: `e${e.id}`, at: e.at, by: e.by, test: "Sample", what: `${e.action}${e.details ? `: ${e.details}` : ""}`, reason: "" })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const filledDrafts = pending.filter((r) => (drafts[r.id]?.value ?? "").trim() !== "").length;

  return (
    <Dialog open={!!sampleId} onClose={onClose} maxWidth="lg" fullWidth>
      <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
        Sample {s?.sampleNo} {s && <SampleStatusChip status={s.status} />}
      </DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {isVoid && <Alert severity="warning" sx={{ mb: 2 }}>This sample is void: {s?.voidReason}. Its results are left out of search, trends and reports.</Alert>}
        {s && (
          <>
            <Grid container spacing={2} sx={{ mb: 2 }}>
              <Info label="Category" value={categoryLabel(s.category)} />
              <Info label={s.item ? "Item" : "Location"} value={subject} />
              {s.location?.grade && <Info label="Grade" value={s.location.grade} />}
              {s.batchLot && <Info label="Batch / Lot" value={s.batchLot} />}
              {s.controlNumber && <Info label="Control no." value={s.controlNumber} />}
              <Info label="Cause of testing" value={s.causeOfTesting} />
              {s.productionStage && <Info label="Production stage" value={s.productionStage} />}
              {s.supplier && <Info label="Supplier" value={s.supplier} />}
              {s.quantity && <Info label="Quantity" value={s.quantity} />}
              {(s.mfgDate || s.expDate) && <Info label="Mfg / Exp" value={`${fmtDate(s.mfgDate) || "–"} / ${fmtDate(s.expDate) || "–"}`} />}
              {s.samplingPosition && <Info label="Position" value={s.samplingPosition} />}
              {s.sampleType && <Info label="Sample type" value={sampleTypeLabel(s.sampleType)} />}
              {s.cleaningDate && <Info label="Cleaning date" value={fmtDate(s.cleaningDate)} />}
              {(s.previousProduct || s.previousBatch) && <Info label="Previous product / batch" value={`${s.previousProduct || "–"} / ${s.previousBatch || "–"}`} />}
              {s.cleaningTechniques && <Info label="Cleaning techniques" value={s.cleaningTechniques} />}
              <Info label="Sampled" value={`${fmtDateTime(s.sampledAt)}${s.sampledBy ? ` by ${s.sampledBy}` : ""}`} />
              <Info label="Received" value={`${fmtDateTime(s.receivedAt)} by ${s.receivedBy}`} />
              {s.comments && <Info label="Comments" value={s.comments} wide />}
            </Grid>

            {pending.length > 0 && !isVoid && (
              <Box sx={{ mb: 2, p: 2, bgcolor: "rgba(42,120,214,.05)", borderRadius: 1, border: "1px solid #dbeafe" }}>
                <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ mb: 1, alignItems: { md: "center" }, justifyContent: "space-between" }}>
                  <Typography variant="subtitle1">Enter results ({pending.length} waiting)</Typography>
                  <Stack direction="row" spacing={1}>
                    <TextField type="date" label="Test date" value={dates.testDate} onChange={(e) => setDates({ ...dates, testDate: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
                    <TextField type="date" label="Read date" value={dates.readDate} onChange={(e) => setDates({ ...dates, readDate: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
                  </Stack>
                </Stack>
                <Box sx={{ overflowX: "auto" }}><Table size="small">
                  <TableHead><TableRow><TableCell>Test</TableCell><TableCell>Result</TableCell><TableCell>Unit</TableCell><TableCell>Organism (if identified)</TableCell></TableRow></TableHead>
                  <TableBody>
                    {pending.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell><b>{r.testCode}</b><br /><Typography variant="caption" color="text.secondary">{r.testName}</Typography></TableCell>
                        <TableCell>
                          <ResultValueInput kind={r.kind} value={drafts[r.id]?.value ?? ""}
                            onChange={(v) => setDrafts((d) => ({ ...d, [r.id]: { value: v, organism: d[r.id]?.organism ?? "" } }))} />
                        </TableCell>
                        <TableCell>{r.unit}</TableCell>
                        <TableCell>
                          <TextField value={drafts[r.id]?.organism ?? ""} sx={{ minWidth: 200 }}
                            onChange={(e) => setDrafts((d) => ({ ...d, [r.id]: { value: d[r.id]?.value ?? "", organism: e.target.value } }))} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table></Box>
                <Box sx={{ textAlign: "right", mt: 1 }}>
                  <Button variant="contained" onClick={enterPending} disabled={filledDrafts === 0}>Save {filledDrafts} result(s)</Button>
                </Box>
              </Box>
            )}

            {done.length > 0 && (
              <Box sx={{ overflowX: "auto" }}><Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Test</TableCell><TableCell>Result</TableCell><TableCell>Limits (alert / action / spec)</TableCell>
                    <TableCell>Flag</TableCell><TableCell>Organism</TableCell><TableCell>Test / read date</TableCell>
                    <TableCell>Analyst</TableCell><TableCell>Review</TableCell><TableCell />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {done.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell><b>{r.testCode}</b><br /><Typography variant="caption" color="text.secondary">{r.testName}</Typography></TableCell>
                      <TableCell><b>{r.rawValue}</b> {r.unit}</TableCell>
                      <TableCell>{[r.alertLimit, r.actionLimit, r.specLimit].map((x) => x || "–").join(" / ")}</TableCell>
                      <TableCell><StatusChip status={r.status} /></TableCell>
                      <TableCell>{r.organismText}</TableCell>
                      <TableCell>{fmtDate(r.testDate)}{r.readDate ? ` → ${fmtDate(r.readDate)}` : ""}</TableCell>
                      <TableCell>{r.analyst}</TableCell>
                      <TableCell>{r.reviewState === "Reviewed" ? `✔ ${r.reviewedBy}` : "Not reviewed"}</TableCell>
                      <TableCell>
                        {canEdit(r) && <Tooltip title="Change result"><IconButton size="small" onClick={() => { setEditing(r); setValue(r.rawValue); setOrganism(r.organismText); setReason(""); }}><EditIcon fontSize="small" /></IconButton></Tooltip>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table></Box>
            )}

            {editing && (
              <Box sx={{ mt: 2, p: 2, bgcolor: "#f9fafb", borderRadius: 1, border: "1px solid #e5e7eb" }}>
                <Typography variant="subtitle1" sx={{ mb: 1 }}>Change {editing.testCode}</Typography>
                <Stack direction={{ xs: "column", md: "row" }} spacing={1.5}>
                  <ResultValueInput kind={editing.kind} label="Result" value={value} onChange={setValue} />
                  <TextField label="Organism" value={organism} onChange={(e) => setOrganism(e.target.value)} />
                  <TextField label={reasonNeeded ? "Reason (required)" : "Reason"} value={reason} onChange={(e) => setReason(e.target.value)} sx={{ flex: 1 }} required={!!reasonNeeded} />
                  <Stack direction="row" spacing={1} sx={{ alignItems: "flex-start" }}>
                    <Button variant="contained" onClick={async () => { if (await run(() => api.put(`/api/results/${editing.id}`, { rawValue: value, organismText: organism, reason }))) setEditing(null); }}>Save</Button>
                    <Button onClick={() => setEditing(null)}>Cancel</Button>
                  </Stack>
                </Stack>
              </Box>
            )}

            <Typography variant="subtitle1" sx={{ mt: 3, mb: 1 }}>History</Typography>
            <Box sx={{ overflowX: "auto" }}><Table size="small">
              <TableHead><TableRow><TableCell>When</TableCell><TableCell>Who</TableCell><TableCell>Test</TableCell><TableCell>What</TableCell><TableCell>Reason</TableCell></TableRow></TableHead>
              <TableBody>
                {history.map((h) => (
                  <TableRow key={h.key}>
                    <TableCell sx={{ whiteSpace: "nowrap" }}>{fmtDateTime(h.at)}</TableCell>
                    <TableCell>{h.by}</TableCell>
                    <TableCell>{h.test}</TableCell>
                    <TableCell>{h.what}</TableCell>
                    <TableCell>{h.reason}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table></Box>
          </>
        )}
      </DialogContent>
      <DialogActions>
        {canEditDetails && <Button onClick={() => setDetailsOpen(true)}>Edit details</Button>}
        {isSupervisor && s && !isVoid && <Button color="error" onClick={() => { setVoidReason(""); setVoidOpen(true); }}>Void sample</Button>}
        <Box sx={{ flex: 1 }} />
        {isSupervisor && !isVoid && s?.results.some((r) => r.reviewState === "Entered") && (
          <Button variant="contained" color="success" onClick={() => run(() => api.post("/api/results/review", { ids: s.results.filter((r) => r.reviewState === "Entered").map((r) => r.id) }))}>
            Mark results reviewed
          </Button>
        )}
        <Button onClick={onClose}>Close</Button>
      </DialogActions>

      {s && detailsOpen && (
        <EditDetailsDialog sample={s} onClose={() => setDetailsOpen(false)}
          onSave={async (body) => { if (await run(() => api.put(`/api/samples/${s.id}`, body))) setDetailsOpen(false); }} error={error} />
      )}
      <Dialog open={voidOpen} onClose={() => setVoidOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Void sample {s?.sampleNo}?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 2 }}>The sample stays in the register marked Void. Its results leave search, trends and reports. This cannot be undone.</Typography>
          <TextField fullWidth autoFocus required label="Reason" value={voidReason} onChange={(e) => setVoidReason(e.target.value)} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setVoidOpen(false)}>Cancel</Button>
          <Button color="error" variant="contained" disabled={!voidReason.trim()}
            onClick={async () => { if (await run(() => api.post(`/api/samples/${s!.id}/void`, { reason: voidReason }))) setVoidOpen(false); }}>
            Void
          </Button>
        </DialogActions>
      </Dialog>
    </Dialog>
  );
}

function EditDetailsDialog({ sample: s, onClose, onSave, error }: {
  sample: SampleDetail; onClose: () => void; onSave: (body: Record<string, unknown>) => void; error: string;
}) {
  const lookups = useLookups();
  const toLocal = (iso: string | null) => (iso ? isoDateTime(new Date(iso)) : "");
  const toDate = (iso: string | null) => (iso ? iso.slice(0, 10) : "");
  const [v, setV] = useState({
    sampledAt: toLocal(s.sampledAt), batchLot: s.batchLot, controlNumber: s.controlNumber, causeOfTesting: s.causeOfTesting,
    productionStage: s.productionStage, sampledBy: s.sampledBy, quantity: s.quantity, mfgDate: toDate(s.mfgDate), expDate: toDate(s.expDate),
    supplier: s.supplier, samplingPosition: s.samplingPosition, sampleType: s.sampleType, cleaningDate: toDate(s.cleaningDate),
    previousProduct: s.previousProduct, previousBatch: s.previousBatch, cleaningTechniques: s.cleaningTechniques, comments: s.comments, reason: "",
  });
  const item = usesItem(s.category);
  const text = (key: keyof typeof v, label: string, extra: object = {}) =>
    <TextField fullWidth label={label} value={v[key]} onChange={(e) => setV({ ...v, [key]: e.target.value })} {...extra} />;
  const lookup = (key: keyof typeof v, label: string, list: string) => (
    <Autocomplete freeSolo size="small" options={lookups[list] ?? []} inputValue={v[key]} onInputChange={(_, x) => setV({ ...v, [key]: x })}
      renderInput={(p) => <TextField {...p} label={label} />} />
  );
  const date = (key: keyof typeof v, label: string, time = false) =>
    text(key, label, { type: time ? "datetime-local" : "date", slotProps: { inputLabel: { shrink: true } } });

  return (
    <Dialog open onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>Edit details · {s.sampleNo}</DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <Grid container spacing={1.5} sx={{ mt: 0.5 }}>
          <Grid size={{ xs: 12, md: 4 }}>{date("sampledAt", "Sampled at", true)}</Grid>
          <Grid size={{ xs: 12, md: 4 }}>{lookup("causeOfTesting", "Cause of testing", "CauseOfTesting")}</Grid>
          <Grid size={{ xs: 12, md: 4 }}>{text("controlNumber", "Control no.")}</Grid>
          <Grid size={{ xs: 12, md: 4 }}>{lookup("sampledBy", "Sampled by", "Sampler")}</Grid>
          {item && (
            <>
              <Grid size={{ xs: 12, md: 4 }}>{text("batchLot", "Batch / lot no.")}</Grid>
              <Grid size={{ xs: 12, md: 4 }}>{lookup("productionStage", "Production stage", "ProductionStage")}</Grid>
              <Grid size={{ xs: 12, md: 4 }}>{text("quantity", "Quantity")}</Grid>
              <Grid size={{ xs: 12, md: 4 }}>{date("mfgDate", "Mfg date")}</Grid>
              <Grid size={{ xs: 12, md: 4 }}>{date("expDate", "Exp date")}</Grid>
              {s.category !== "FinishedProduct" && <Grid size={{ xs: 12, md: 4 }}>{text("supplier", "Supplier")}</Grid>}
            </>
          )}
          {s.category === "EnvironmentalMonitoring" && (
            <>
              <Grid size={{ xs: 12, md: 4 }}>{text("samplingPosition", "Position")}</Grid>
              <Grid size={{ xs: 12, md: 4 }}>
                <TextField select fullWidth label="Sample type" value={v.sampleType} onChange={(e) => setV({ ...v, sampleType: e.target.value })}>
                  <MenuItem value="">Any</MenuItem>
                  {EM_SAMPLE_TYPES.map((t) => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}
                </TextField>
              </Grid>
            </>
          )}
          {s.category === "AfterCleaning" && (
            <>
              <Grid size={{ xs: 12, md: 4 }}>{date("cleaningDate", "Cleaning date")}</Grid>
              <Grid size={{ xs: 12, md: 4 }}>{text("previousProduct", "Previous product")}</Grid>
              <Grid size={{ xs: 12, md: 4 }}>{text("previousBatch", "Previous batch")}</Grid>
              <Grid size={{ xs: 12, md: 4 }}>{lookup("cleaningTechniques", "Cleaning techniques", "CleaningTechnique")}</Grid>
            </>
          )}
          <Grid size={12}>{text("comments", "Comments")}</Grid>
          {s.status !== "Received" && <Grid size={12}>{text("reason", "Reason for the change (required)", { required: true })}</Grid>}
        </Grid>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" onClick={() => onSave({
          ...v, mfgDate: v.mfgDate || null, expDate: v.expDate || null, cleaningDate: v.cleaningDate || null,
        })}>Save</Button>
      </DialogActions>
    </Dialog>
  );
}

const histValue = (field: string, v: string) =>
  !v ? "–" : field === "Status" ? statusInfo(v as ResultStatus).label : v;

function Info({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <Grid size={{ xs: 6, md: wide ? 12 : 3 }}>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>{value}</Typography>
    </Grid>
  );
}
