import { useEffect, useMemo, useState } from "react";
import {
  Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Grid, MenuItem, Paper, Stack, TextField,
  Tooltip, Typography,
} from "@mui/material";
import { api } from "../lib/api";
import type { Category, Checklist } from "../lib/types";
import { LOCATION_LABELS, sampleTypeLabel } from "../lib/format";

export interface Preparation {
  limitConfigIds: number[];
  storageCondition: string;
  storageHours: string;
}

export const emptyPreparation = (): Preparation => ({ limitConfigIds: [], storageCondition: "", storageHours: "" });

/**
 * Preparation checklist (MicroLIMS EM / Water / After Cleaning "prepare" screens): tick the rooms, sampling points
 * or machine parts this sample covers. Ticking a location takes all its configured tests; single tests can be unticked.
 */
export function PrepareChecklist({ groupId, category, value, onChange, hideStorage }: {
  groupId: number; category: Category; value: Preparation; onChange: (v: Preparation) => void;
  /** Water storage was recorded when the sample was prepared; do not ask again (adding locations to a run). */
  hideStorage?: boolean;
}) {
  const [data, setData] = useState<Checklist | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    setData(null);
    api.get<Checklist>(`/api/groups/${groupId}/checklist`).then(setData).catch((e) => setError(e.message));
  }, [groupId]);

  const chosen = useMemo(() => new Set(value.limitConfigIds), [value.limitConfigIds]);
  const set = (ids: Set<number>) => onChange({ ...value, limitConfigIds: [...ids] });
  const allIds = (data?.locations ?? []).flatMap((l) => l.tests.map((t) => t.limitConfigId));
  const labels = LOCATION_LABELS[category];

  if (error) return <Alert severity="error">{error}</Alert>;
  if (!data) return <Typography color="text.secondary">Loading…</Typography>;

  return (
    <Box>
      {category === "Water" && !hideStorage && (
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ mb: 2 }}>
          <TextField select required label="Storage condition" value={value.storageCondition} sx={{ minWidth: 220 }}
            onChange={(e) => onChange({ ...value, storageCondition: e.target.value })}>
            <MenuItem value="RoomTemperature">Room temperature</MenuItem>
            <MenuItem value="Refrigerator">Refrigerator</MenuItem>
          </TextField>
          {value.storageCondition === "Refrigerator" && (
            <TextField required type="number" label="Storage time (hours)" value={value.storageHours} sx={{ width: 180 }}
              onChange={(e) => onChange({ ...value, storageHours: e.target.value })} slotProps={{ htmlInput: { min: 0 }, inputLabel: { shrink: true } }} />
          )}
        </Stack>
      )}
      <Stack direction="row" spacing={1} sx={{ mb: 1.5, alignItems: "center" }}>
        <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
          {chosen.size} test(s) at {(data.locations.filter((l) => l.tests.some((t) => chosen.has(t.limitConfigId)))).length} {labels.name.toLowerCase()}(s) chosen
        </Typography>
        <Button size="small" onClick={() => set(new Set(allIds))}>Select all</Button>
        <Button size="small" onClick={() => set(new Set())}>Clear</Button>
      </Stack>
      {data.locations.length === 0 && <Alert severity="warning">No active {labels.plural.toLowerCase()} in {data.group.name}. Add them in Setup.</Alert>}
      <Grid container spacing={1.5}>
        {data.locations.map(({ location: l, parent, tests }) => {
          const ids = tests.map((t) => t.limitConfigId);
          const n = ids.filter((id) => chosen.has(id)).length;
          return (
            <Grid key={l.id} size={{ xs: 12, sm: 6, md: 4 }}>
              <Paper sx={{ p: 1.5, height: "100%", borderColor: n ? "primary.main" : undefined, bgcolor: n ? "rgba(92,20,119,.03)" : undefined }}>
                <Stack component="label" direction="row" sx={{ alignItems: "flex-start", cursor: ids.length ? "pointer" : "default" }}>
                  <Checkbox sx={{ p: 0.5, mr: 0.5 }} disabled={ids.length === 0} checked={ids.length > 0 && n === ids.length} indeterminate={n > 0 && n < ids.length}
                    onChange={(e) => { const next = new Set(chosen); ids.forEach((id) => (e.target.checked ? next.add(id) : next.delete(id))); set(next); }} />
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="subtitle2">{l.name}{l.kind === "LAF" ? " (LAF)" : ""}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {[l.description, l.grade && `Grade ${l.grade}`, parent && `in ${parent}`, l.subType].filter(Boolean).join(" · ") || " "}
                    </Typography>
                  </Box>
                </Stack>
                <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: "wrap", mt: 1 }}>
                  {tests.length === 0 && <Typography variant="caption" color="warning.main">No tests set up</Typography>}
                  {tests.map((t) => {
                    const on = chosen.has(t.limitConfigId);
                    return (
                      <Tooltip key={t.limitConfigId} title={`Alert ${t.alert || "–"} · Action ${t.action || "–"} · Spec ${t.spec || "–"}`}>
                        <Chip size="small" label={`${t.code}${t.sampleType ? ` · ${sampleTypeLabel(t.sampleType)}` : ""}${t.samplingPoints ? ` × ${t.samplingPoints}` : ""}`}
                          color={on ? "primary" : "default"} variant={on ? "filled" : "outlined"}
                          onClick={() => { const next = new Set(chosen); if (on) next.delete(t.limitConfigId); else next.add(t.limitConfigId); set(next); }} />
                      </Tooltip>
                    );
                  })}
                </Stack>
              </Paper>
            </Grid>
          );
        })}
      </Grid>
    </Box>
  );
}

/** Dialog around the checklist: used when receiving (per row) and to prepare a received sample later. */
export function PrepareDialog({ open, title, groupId, category, initial, saveLabel, onClose, onSave, error, hideStorage }: {
  open: boolean; title: string; groupId: number; category: Category; initial?: Preparation; saveLabel: string;
  onClose: () => void; onSave: (p: Preparation) => void; error?: string; hideStorage?: boolean;
}) {
  const [value, setValue] = useState<Preparation>(initial ?? emptyPreparation());
  useEffect(() => { if (open) setValue(initial ?? emptyPreparation()); }, [open, initial]);
  const waterIncomplete = category === "Water" && !hideStorage && value.limitConfigIds.length > 0 &&
    (!value.storageCondition || (value.storageCondition === "Refrigerator" && value.storageHours === ""));
  return (
    <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <PrepareChecklist groupId={groupId} category={category} value={value} onChange={setValue} hideStorage={hideStorage} />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={waterIncomplete} onClick={() => onSave(value)}>{saveLabel}</Button>
      </DialogActions>
    </Dialog>
  );
}
