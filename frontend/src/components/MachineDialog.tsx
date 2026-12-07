import { useEffect, useState } from "react";
import { Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Stack, TextField } from "@mui/material";
import { api } from "../lib/api";
import type { LocationGroup, MachineRow } from "../lib/types";

/** New / edit machine: name, code, department, active. */
export default function MachineDialog({ open, machine, onClose, onSaved }: {
  open: boolean; machine: MachineRow | null; onClose: () => void; onSaved: (m: MachineRow) => void;
}) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [departmentId, setDepartmentId] = useState<number | "">("");
  const [isActive, setIsActive] = useState(true);
  const [departments, setDepartments] = useState<LocationGroup[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(machine?.name ?? ""); setCode(machine?.code ?? ""); setDepartmentId(machine?.departmentId ?? ""); setIsActive(machine?.isActive ?? true); setError("");
    void api.get<LocationGroup[]>("/api/groups?category=EnvironmentalMonitoring").then((d) => setDepartments(d.filter((x) => x.isActive || x.id === machine?.departmentId)));
  }, [open, machine]);

  const save = async () => {
    setBusy(true); setError("");
    try {
      const body = { name, code, departmentId: departmentId === "" ? null : departmentId, isActive };
      onSaved(machine ? await api.put<MachineRow>(`/api/machines/${machine.id}`, body) : await api.post<MachineRow>("/api/machines", body));
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{machine ? "Edit machine" : "New machine"}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField required autoFocus label="Machine name" value={name} onChange={(e) => setName(e.target.value)} />
          <TextField label="Machine code" placeholder="e.g. COM-F-OS-D-20-203" value={code} onChange={(e) => setCode(e.target.value)}
            helperText="Equipment code from the cleaning record. Used to match machines when importing." />
          <TextField select label="Department" value={departmentId} onChange={(e) => setDepartmentId(e.target.value === "" ? "" : Number(e.target.value))}>
            <MenuItem value="">None</MenuItem>
            {departments.map((d) => <MenuItem key={d.id} value={d.id}>{d.name}</MenuItem>)}
          </TextField>
          <FormControlLabel control={<Checkbox checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />} label="Active" />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={busy || !name.trim()} onClick={save}>Save</Button>
      </DialogActions>
    </Dialog>
  );
}
