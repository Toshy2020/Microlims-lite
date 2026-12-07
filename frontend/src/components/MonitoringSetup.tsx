import { useEffect, useMemo, useState } from "react";
import {
  Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Grid, IconButton, List,
  ListItemButton, ListItemText, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, ToggleButton,
  ToggleButtonGroup, Tooltip, Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import EditIcon from "@mui/icons-material/EditOutlined";
import DeleteIcon from "@mui/icons-material/DeleteOutlined";
import { useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import type { Category, Limit, Location, LocationGroup } from "../lib/types";
import MachinesSetup from "./MachinesSetup";
import { GROUP_LABELS, LOCATION_LABELS, sampleTypeLabel } from "../lib/format";

const AREAS: { value: Category; label: string }[] = [
  { value: "Water", label: "Water" },
  { value: "EnvironmentalMonitoring", label: "Environmental Monitoring" },
  { value: "AfterCleaning", label: "After Cleaning" },
];

/**
 * Monitoring configuration as in the full MicroLIMS:
 * Water systems → sampling points → tests & limits; Departments → rooms / LAF → sample type, test & limits;
 * Machines → parts → swab / rinse and pathogen tests.
 */
export default function MonitoringSetup({ locations, limits, filter, onChanged, onAddLimit, onEditLimit, onDeleteLimit }: {
  locations: Location[]; limits: Limit[]; filter: string; onChanged: () => void;
  onAddLimit: (location: Location) => void; onEditLimit: (l: Limit) => void; onDeleteLimit: (l: Limit) => void;
}) {
  const [params] = useSearchParams();
  const [category, setCategory] = useState<Category>(() => (AREAS.find((a) => a.value === params.get("area"))?.value ?? "EnvironmentalMonitoring"));
  const [groups, setGroups] = useState<LocationGroup[]>([]);
  const [groupId, setGroupId] = useState<number | null>(null);
  const [groupEdit, setGroupEdit] = useState<Partial<LocationGroup> | null>(null);
  const [locEdit, setLocEdit] = useState<Partial<Location> | null>(null);
  const [error, setError] = useState("");

  const loadGroups = () => api.get<LocationGroup[]>(`/api/groups?category=${category}`).then(setGroups);
  useEffect(() => { void loadGroups(); }, [category]); // eslint-disable-line react-hooks/exhaustive-deps

  const shownGroups = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return groups.filter((g) => !f || g.name.toLowerCase().includes(f) ||
      locations.some((l) => l.groupId === g.id && l.name.toLowerCase().includes(f)));
  }, [groups, locations, filter]);
  useEffect(() => {
    if (!shownGroups.some((g) => g.id === groupId)) setGroupId(shownGroups[0]?.id ?? null);
  }, [shownGroups, groupId]);

  const group = groups.find((g) => g.id === groupId) ?? null;
  const groupLocations = locations.filter((l) => l.groupId === groupId).sort((a, b) => a.name.localeCompare(b.name));
  const labels = LOCATION_LABELS[category];
  const gl = GROUP_LABELS[category];

  const saveGroup = async () => {
    setError("");
    try {
      const body = { category, name: groupEdit!.name ?? "", grade: groupEdit!.grade ?? "", isActive: groupEdit!.isActive ?? true };
      const saved = groupEdit!.id ? await api.put<LocationGroup>(`/api/groups/${groupEdit!.id}`, body) : await api.post<LocationGroup>("/api/groups", body);
      setGroupEdit(null);
      await loadGroups();
      setGroupId(saved.id);
      onChanged();
    } catch (e) { setError((e as Error).message); }
  };

  const saveLocation = async () => {
    setError("");
    try {
      const l = locEdit!;
      const body = {
        category, groupId, name: l.name ?? "", description: l.description ?? "", grade: l.grade ?? "", kind: l.kind || "Room",
        parentId: l.kind === "LAF" ? l.parentId ?? null : null, subType: l.subType ?? "", positions: l.positions ?? "", isActive: l.isActive ?? true,
      };
      if (l.id) await api.put(`/api/locations/${l.id}`, body); else await api.post("/api/locations", body);
      setLocEdit(null);
      onChanged();
    } catch (e) { setError((e as Error).message); }
  };

  return (
    <Box sx={{ borderTop: "1px solid #e5e7eb" }}>
      <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ p: 2, alignItems: { md: "center" } }}>
        <ToggleButtonGroup exclusive size="small" color="primary" value={category} onChange={(_, v) => { if (v) { setCategory(v); setGroupId(null); } }}>
          {AREAS.map((a) => <ToggleButton key={a.value} value={a.value}>{a.label}</ToggleButton>)}
        </ToggleButtonGroup>
        <Box sx={{ flex: 1 }} />
        {category !== "AfterCleaning" && <Button startIcon={<AddIcon />} onClick={() => setGroupEdit({ isActive: true })}>Add {gl.one.toLowerCase()}</Button>}
      </Stack>
      {error && <Alert severity="error" sx={{ mx: 2, mb: 2 }}>{error}</Alert>}
      {category === "AfterCleaning" ? <MachinesSetup onChanged={onChanged} /> : <Grid container sx={{ borderTop: "1px solid #e5e7eb" }}>
        <Grid size={{ xs: 12, md: 3 }} sx={{ borderRight: { md: "1px solid #e5e7eb" }, maxHeight: { md: "calc(100vh - 340px)" }, overflowY: "auto" }}>
          <List dense disablePadding>
            {shownGroups.map((g) => (
              <ListItemButton key={g.id} selected={g.id === groupId} onClick={() => setGroupId(g.id)} divider>
                <ListItemText primary={g.name} secondary={`${locations.filter((l) => l.groupId === g.id).length} ${labels.plural.toLowerCase()}${g.grade ? ` · class ${g.grade}` : ""}`}
                  sx={{ opacity: g.isActive ? 1 : 0.5 }} />
              </ListItemButton>
            ))}
            {shownGroups.length === 0 && <Typography color="text.secondary" sx={{ p: 2 }}>No {gl.many.toLowerCase()} yet.</Typography>}
          </List>
        </Grid>
        <Grid size={{ xs: 12, md: 9 }}>
          {group && (
            <Box sx={{ p: 2 }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 2 }}>
                <Typography variant="h6">{group.name}</Typography>
                {group.grade && <Chip size="small" label={`Class ${group.grade}`} />}
                {!group.isActive && <Chip size="small" label="Inactive" />}
                <IconButton size="small" onClick={() => setGroupEdit({ ...group })}><EditIcon fontSize="small" /></IconButton>
                <Box sx={{ flex: 1 }} />
                <Button variant="contained" size="small" startIcon={<AddIcon />} onClick={() => setLocEdit({ isActive: true, kind: "Room" })}>Add {labels.name.toLowerCase()}</Button>
              </Stack>
              {groupLocations.length === 0 && <Alert severity="info">No {labels.plural.toLowerCase()} in {group.name} yet.</Alert>}
              <Stack spacing={1.5}>
                {groupLocations.map((l) => {
                  const tests = limits.filter((x) => x.locationId === l.id);
                  const parent = l.parentId ? locations.find((x) => x.id === l.parentId)?.name : null;
                  return (
                    <Paper key={l.id} sx={{ p: 1.5, opacity: l.isActive ? 1 : 0.6 }}>
                      <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1 }}>
                        <Typography variant="subtitle1">{l.name}</Typography>
                        {l.kind === "LAF" && <Chip size="small" label={`LAF${parent ? ` in ${parent}` : ""}`} />}
                        {l.grade && <Chip size="small" variant="outlined" label={`Grade ${l.grade}`} />}
                        {l.description && <Typography variant="caption" color="text.secondary">{l.description}</Typography>}
                        {!l.isActive && <Chip size="small" label="Inactive" />}
                        <Box sx={{ flex: 1 }} />
                        <Tooltip title="Edit"><IconButton size="small" onClick={() => setLocEdit({ ...l })}><EditIcon fontSize="small" /></IconButton></Tooltip>
                        <Button size="small" startIcon={<AddIcon />} onClick={() => onAddLimit(l)}>Add test</Button>
                      </Stack>
                      {tests.length === 0 ? (
                        <Typography variant="caption" color="warning.main">No tests — this {labels.name.toLowerCase()} cannot be chosen when preparing a sample.</Typography>
                      ) : (
                        <Box sx={{ overflowX: "auto" }}>
                          <Table size="small">
                            <TableHead><TableRow><TableCell>Test</TableCell><TableCell>{category === "EnvironmentalMonitoring" ? "Sample type" : ""}</TableCell>{category === "EnvironmentalMonitoring" && <TableCell>Sampling locations</TableCell>}<TableCell>Alert</TableCell><TableCell>Action</TableCell><TableCell>Spec</TableCell><TableCell>Unit</TableCell><TableCell /></TableRow></TableHead>
                            <TableBody>
                              {tests.map((t) => (
                                <TableRow key={t.id}>
                                  <TableCell><b>{t.testCode}</b></TableCell>
                                  <TableCell>{sampleTypeLabel(t.sampleType)}</TableCell>
                                  {category === "EnvironmentalMonitoring" && <TableCell>{t.samplingPoints ?? "–"}</TableCell>}
                                  <TableCell>{t.alert || "–"}</TableCell>
                                  <TableCell>{t.action || "–"}</TableCell>
                                  <TableCell>{t.spec || "–"}</TableCell>
                                  <TableCell>{t.unit || <Typography variant="caption" color="text.secondary">default</Typography>}</TableCell>
                                  <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                                    <IconButton size="small" onClick={() => onEditLimit(t)}><EditIcon fontSize="small" /></IconButton>
                                    <IconButton size="small" onClick={() => onDeleteLimit(t)}><DeleteIcon fontSize="small" /></IconButton>
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </Box>
                      )}
                    </Paper>
                  );
                })}
              </Stack>
            </Box>
          )}
        </Grid>
      </Grid>}

      <Dialog open={!!groupEdit} onClose={() => setGroupEdit(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{groupEdit?.id ? "Edit" : "Add"} {gl.one.toLowerCase()}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField required label="Name" value={groupEdit?.name ?? ""} onChange={(e) => setGroupEdit({ ...groupEdit, name: e.target.value })} />
            {category === "EnvironmentalMonitoring" && (
              <TextField label="Class (e.g. D)" value={groupEdit?.grade ?? ""} onChange={(e) => setGroupEdit({ ...groupEdit, grade: e.target.value })} />
            )}
            <FormControlLabel control={<Checkbox checked={groupEdit?.isActive ?? true} onChange={(e) => setGroupEdit({ ...groupEdit, isActive: e.target.checked })} />} label="Active" />
          </Stack>
        </DialogContent>
        <DialogActions><Button onClick={() => setGroupEdit(null)}>Cancel</Button><Button variant="contained" onClick={saveGroup}>Save</Button></DialogActions>
      </Dialog>

      <Dialog open={!!locEdit} onClose={() => setLocEdit(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{locEdit?.id ? "Edit" : "Add"} {labels.name.toLowerCase()} · {group?.name}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField required label={category === "Water" ? "Point code" : "Name"} value={locEdit?.name ?? ""} onChange={(e) => setLocEdit({ ...locEdit, name: e.target.value })} />
            {category === "Water" && (
              <TextField label="Location (where the point is)" value={locEdit?.description ?? ""} onChange={(e) => setLocEdit({ ...locEdit, description: e.target.value })} />
            )}
            {category === "EnvironmentalMonitoring" && (
              <>
                <TextField select label="Kind" value={locEdit?.kind || "Room"} onChange={(e) => setLocEdit({ ...locEdit, kind: e.target.value })}>
                  <MenuItem value="Room">Room</MenuItem><MenuItem value="LAF">LAF (laminar air flow unit)</MenuItem>
                </TextField>
                {locEdit?.kind === "LAF" && (
                  <TextField select label="In room" value={locEdit?.parentId ?? ""} onChange={(e) => setLocEdit({ ...locEdit, parentId: Number(e.target.value) })}>
                    {groupLocations.filter((r) => r.kind !== "LAF" && r.id !== locEdit?.id).map((r) => <MenuItem key={r.id} value={r.id}>{r.name}</MenuItem>)}
                  </TextField>
                )}
                <TextField label="Grade (A / B / C / D)" value={locEdit?.grade ?? ""} onChange={(e) => setLocEdit({ ...locEdit, grade: e.target.value })} />
              </>
            )}
            {category === "AfterCleaning" && (
              <TextField select label="Usual sampling (swab / rinse)" value={locEdit?.subType ?? ""} onChange={(e) => setLocEdit({ ...locEdit, subType: e.target.value })}>
                <MenuItem value="">–</MenuItem><MenuItem value="Swab">Swab</MenuItem><MenuItem value="Rinse">Rinse</MenuItem>
              </TextField>
            )}
            <FormControlLabel control={<Checkbox checked={locEdit?.isActive ?? true} onChange={(e) => setLocEdit({ ...locEdit, isActive: e.target.checked })} />} label="Active" />
          </Stack>
        </DialogContent>
        <DialogActions><Button onClick={() => setLocEdit(null)}>Cancel</Button><Button variant="contained" onClick={saveLocation}>Save</Button></DialogActions>
      </Dialog>
    </Box>
  );
}
