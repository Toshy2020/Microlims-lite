import { useCallback, useEffect, useState } from "react";
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Grid, IconButton, MenuItem, Stack, Table, TableBody,
  TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from "@mui/material";
import EditIcon from "@mui/icons-material/EditOutlined";
import { api } from "../lib/api";
import type { Category, HistoryEntry, Item, Location, ResultKind, ResultStatus, ReviewState } from "../lib/types";
import { categoryLabel, fmtDate, fmtDateTime, sampleTypeLabel, statusInfo } from "../lib/format";
import { useAuth } from "../auth";
import { StatusChip } from "./common";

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
  createdBy: string;
  results: {
    id: number; testCode: string; testName: string; kind: ResultKind; rawValue: string; status: ResultStatus;
    alertLimit: string; actionLimit: string; specLimit: string; unit: string; testDate: string | null; readDate: string | null;
    organismText: string; analyst: string; reviewState: ReviewState; reviewedBy: string; reviewedAt: string | null;
    history: HistoryEntry[];
  }[];
}

export default function SampleDialog({ sampleId, onClose, onChanged }: { sampleId: number | null; onClose: () => void; onChanged?: () => void }) {
  const { me, isSupervisor } = useAuth();
  const [s, setS] = useState<SampleDetail | null>(null);
  const [editing, setEditing] = useState<SampleDetail["results"][number] | null>(null);
  const [value, setValue] = useState("");
  const [organism, setOrganism] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => {
    if (sampleId) api.get<SampleDetail>(`/api/samples/${sampleId}`).then(setS).catch((e) => setError(e.message));
  }, [sampleId]);
  useEffect(() => { setS(null); setError(""); load(); }, [load]);

  const startEdit = (r: SampleDetail["results"][number]) => {
    setEditing(r); setValue(r.rawValue); setOrganism(r.organismText); setReason(""); setError("");
  };
  const reasonNeeded = editing && (editing.reviewState === "Reviewed" || editing.analyst !== me.username);
  const canEdit = (r: SampleDetail["results"][number]) => isSupervisor || (r.reviewState === "Entered" && r.analyst === me.username);

  const save = async () => {
    try {
      await api.put(`/api/results/${editing!.id}`, { rawValue: value, organismText: organism, reason });
      setEditing(null);
      load();
      onChanged?.();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const review = async () => {
    try {
      await api.post("/api/results/review", { ids: s!.results.filter((r) => r.reviewState === "Entered").map((r) => r.id) });
      load();
      onChanged?.();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const subject = s?.item ? `${s.item.name} (${s.item.code})` : s?.location ? `${s.location.group} / ${s.location.name}` : "";
  const history = (s?.results ?? []).flatMap((r) => r.history.map((h) => ({ ...h, test: r.testCode }))).sort((a, b) => a.at.localeCompare(b.at));

  return (
    <Dialog open={!!sampleId} onClose={onClose} maxWidth="lg" fullWidth>
      <DialogTitle>Sample {s?.sampleNo}</DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {s && (
          <>
            <Grid container spacing={2} sx={{ mb: 2 }}>
              <Info label="Category" value={categoryLabel(s.category)} />
              <Info label={s.item ? "Item" : "Location"} value={subject} />
              {s.location?.grade && <Info label="Grade" value={s.location.grade} />}
              {s.batchLot && <Info label="Batch / Lot" value={s.batchLot} />}
              {s.supplier && <Info label="Supplier" value={s.supplier} />}
              {s.samplingPosition && <Info label="Position" value={s.samplingPosition} />}
              {s.sampleType && <Info label="Sample type" value={sampleTypeLabel(s.sampleType)} />}
              <Info label="Sampled" value={fmtDateTime(s.sampledAt)} />
              {s.cleaningDate && <Info label="Cleaning date" value={fmtDate(s.cleaningDate)} />}
              <Info label="Entered by" value={s.createdBy} />
              {s.comments && <Info label="Comments" value={s.comments} wide />}
            </Grid>
            <Box sx={{ overflowX: "auto" }}><Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Test</TableCell><TableCell>Result</TableCell><TableCell>Limits (alert / action / spec)</TableCell>
                  <TableCell>Flag</TableCell><TableCell>Organism</TableCell><TableCell>Test / read date</TableCell>
                  <TableCell>Analyst</TableCell><TableCell>Review</TableCell><TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {s.results.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell><b>{r.testCode}</b><br /><Typography variant="caption" color="text.secondary">{r.testName}</Typography></TableCell>
                    <TableCell><b>{r.rawValue}</b> {r.unit}</TableCell>
                    <TableCell>{[r.alertLimit, r.actionLimit, r.specLimit].map((x) => x || "–").join(" / ")}</TableCell>
                    <TableCell><StatusChip status={r.status} /></TableCell>
                    <TableCell>{r.organismText}</TableCell>
                    <TableCell>{fmtDate(r.testDate)}{r.readDate ? ` → ${fmtDate(r.readDate)}` : ""}</TableCell>
                    <TableCell>{r.analyst}</TableCell>
                    <TableCell>{r.reviewState === "Reviewed" ? `✔ ${r.reviewedBy}` : "Pending"}</TableCell>
                    <TableCell>
                      {canEdit(r) && <Tooltip title="Change result"><IconButton size="small" onClick={() => startEdit(r)}><EditIcon fontSize="small" /></IconButton></Tooltip>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table></Box>

            {editing && (
              <Box sx={{ mt: 2, p: 2, bgcolor: "#f9fafb", borderRadius: 1, border: "1px solid #e5e7eb" }}>
                <Typography variant="subtitle1" sx={{ mb: 1 }}>Change {editing.testCode}</Typography>
                <Stack direction={{ xs: "column", md: "row" }} spacing={1.5}>
                  {editing.kind === "PresenceAbsence" ? (
                    <TextField select label="Result" value={value} onChange={(e) => setValue(e.target.value)} sx={{ minWidth: 140 }}>
                      <MenuItem value="Absent">Absent</MenuItem><MenuItem value="Present">Present</MenuItem>
                    </TextField>
                  ) : (
                    <TextField label="Result" value={value} onChange={(e) => setValue(e.target.value)} helperText="Number, <1 or TNTC" />
                  )}
                  <TextField label="Organism" value={organism} onChange={(e) => setOrganism(e.target.value)} />
                  <TextField label={reasonNeeded ? "Reason (required)" : "Reason"} value={reason} onChange={(e) => setReason(e.target.value)} sx={{ flex: 1 }} required={!!reasonNeeded} />
                  <Stack direction="row" spacing={1} sx={{ alignItems: "flex-start" }}>
                    <Button variant="contained" onClick={save}>Save</Button>
                    <Button onClick={() => setEditing(null)}>Cancel</Button>
                  </Stack>
                </Stack>
              </Box>
            )}

            <Typography variant="subtitle1" sx={{ mt: 3, mb: 1 }}>Change history</Typography>
            <Box sx={{ overflowX: "auto" }}><Table size="small">
              <TableHead><TableRow><TableCell>When</TableCell><TableCell>Who</TableCell><TableCell>Test</TableCell><TableCell>What</TableCell><TableCell>Reason</TableCell></TableRow></TableHead>
              <TableBody>
                {history.map((h) => (
                  <TableRow key={h.id}>
                    <TableCell>{fmtDateTime(h.at)}</TableCell>
                    <TableCell>{h.by}</TableCell>
                    <TableCell>{h.test}</TableCell>
                    <TableCell>{h.action}{h.field ? ` ${h.field}` : ""}{h.oldValue || h.newValue ? `: ${histValue(h.field, h.oldValue)} → ${histValue(h.field, h.newValue)}` : ""}</TableCell>
                    <TableCell>{h.reason}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table></Box>
          </>
        )}
      </DialogContent>
      <DialogActions>
        {isSupervisor && s?.results.some((r) => r.reviewState === "Entered") && (
          <Button variant="contained" color="success" onClick={review}>Mark sample reviewed</Button>
        )}
        <Button onClick={onClose}>Close</Button>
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
