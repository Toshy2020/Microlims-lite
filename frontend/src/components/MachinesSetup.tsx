import { useCallback, useEffect, useState } from "react";
import {
  Alert, Box, Button, Chip, IconButton, InputAdornment, Menu, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead,
  TablePagination, TableRow, TextField, Tooltip, Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import EditIcon from "@mui/icons-material/EditOutlined";
import SearchIcon from "@mui/icons-material/Search";
import UploadIcon from "@mui/icons-material/UploadFileOutlined";
import MoreIcon from "@mui/icons-material/MoreVert";
import CheckIcon from "@mui/icons-material/CheckCircleOutlined";
import WarningIcon from "@mui/icons-material/WarningAmberOutlined";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import type { LocationGroup, MachineList, MachineRow } from "../lib/types";
import { methodChips } from "../lib/machines";
import { ActiveDot, CodeChip, MethodChip } from "./machineBits";
import MachineDialog from "./MachineDialog";
import ImportPartsDialog from "./ImportPartsDialog";

const PAGE_SIZE = 25;

function Tile({ label, value, note, color }: { label: string; value: number; note: string; color?: string }) {
  return (
    <Paper sx={{ p: 2, flex: 1, minWidth: 180 }}>
      <Typography variant="body2" color="text.secondary">{label}</Typography>
      <Stack direction="row" spacing={1} sx={{ alignItems: "baseline" }}>
        <Typography sx={{ fontSize: "1.75rem", fontWeight: 700, lineHeight: 1.2, color }}>{value}</Typography>
        <Typography variant="body2" color="text.secondary">{note}</Typography>
      </Stack>
    </Paper>
  );
}

/** After Cleaning in Setup → Locations: the machine list (parts, methods and test rows per machine). */
export default function MachinesSetup({ onChanged }: { onChanged: () => void }) {
  const navigate = useNavigate();
  const [data, setData] = useState<MachineList | null>(null);
  const [departments, setDepartments] = useState<LocationGroup[]>([]);
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [departmentId, setDepartmentId] = useState<number | "">("");
  const [method, setMethod] = useState("");
  const [status, setStatus] = useState("active");
  const [page, setPage] = useState(0);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<MachineRow | null>(null);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [menu, setMenu] = useState<{ el: HTMLElement; machine: MachineRow } | null>(null);

  useEffect(() => { const t = setTimeout(() => { setSearch(q); setPage(0); }, 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => { void api.get<LocationGroup[]>("/api/groups?category=EnvironmentalMonitoring").then(setDepartments); }, []);

  const load = useCallback(() => {
    const p = new URLSearchParams({ status, page: String(page + 1), pageSize: String(PAGE_SIZE) });
    if (search) p.set("q", search);
    if (departmentId !== "") p.set("departmentId", String(departmentId));
    if (method) p.set("method", method);
    api.get<MachineList>(`/api/machines?${p}`).then(setData).catch((e) => setError(e.message));
  }, [search, departmentId, method, status, page]);
  useEffect(load, [load]);

  const refresh = () => { load(); onChanged(); };
  const toggleActive = async (m: MachineRow) => {
    try {
      await api.put(`/api/machines/${m.id}`, { name: m.name, code: m.code, departmentId: m.departmentId, isActive: !m.isActive });
      refresh();
    } catch (e) { setError((e as Error).message); }
  };

  const s = data?.summary;
  const from = data && data.total > 0 ? page * PAGE_SIZE + 1 : 0;
  const to = data ? Math.min(data.total, (page + 1) * PAGE_SIZE) : 0;

  return (
    <Box sx={{ p: 2, borderTop: "1px solid #e5e7eb" }}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ mb: 2, justifyContent: "space-between", alignItems: { sm: "flex-start" } }}>
        <Box>
          <Typography variant="h5">After Cleaning</Typography>
          <Typography variant="body2" color="text.secondary">Machines, parts and cleaning tests for swab and rinse sampling.</Typography>
        </Box>
        <Stack direction="row" spacing={1}>
          <Button variant="outlined" startIcon={<UploadIcon />} onClick={() => setImporting(true)}>Import from Excel</Button>
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>New machine</Button>
        </Stack>
      </Stack>
      {error && <Alert severity="error" onClose={() => setError("")} sx={{ mb: 2 }}>{error}</Alert>}

      {s && (
        <Stack direction="row" spacing={1.5} useFlexGap sx={{ mb: 2, flexWrap: "wrap" }}>
          <Tile label="Machines" value={s.machines} note={`${s.activeMachines} active`} />
          <Tile label="Parts" value={s.parts} note={`${s.activeParts} active`} />
          <Tile label="Swab & Rinse parts" value={s.swabRinseParts} note="2 test rows each" />
          <Tile label="Parts with no test" value={s.partsWithoutTest} note={s.partsWithoutTest === 0 ? "all can be received" : "cannot be received yet"}
            color={s.partsWithoutTest === 0 ? "#15803d" : "#b45309"} />
        </Stack>
      )}

      <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} useFlexGap sx={{ mb: 2, alignItems: { md: "center" }, flexWrap: "wrap" }}>
        <TextField placeholder="Search machine, part or code…" value={q} onChange={(e) => setQ(e.target.value)} sx={{ minWidth: 280, flex: 1, maxWidth: 420 }}
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }} />
        <TextField select label="Department" value={departmentId} sx={{ minWidth: 170 }} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
          onChange={(e) => { setDepartmentId(e.target.value === "" ? "" : Number(e.target.value)); setPage(0); }}>
          <MenuItem value="">All</MenuItem>
          {departments.map((d) => <MenuItem key={d.id} value={d.id}>{d.name}</MenuItem>)}
        </TextField>
        <TextField select label="Method" value={method} sx={{ minWidth: 150 }} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }} onChange={(e) => { setMethod(e.target.value); setPage(0); }}>
          <MenuItem value="">All</MenuItem><MenuItem value="Swab">Swab</MenuItem><MenuItem value="Rinse">Rinse</MenuItem><MenuItem value="Swab+Rinse">Swab + Rinse</MenuItem>
        </TextField>
        <TextField select label="Status" value={status} sx={{ minWidth: 130 }} onChange={(e) => { setStatus(e.target.value); setPage(0); }}>
          <MenuItem value="active">Active</MenuItem><MenuItem value="inactive">Inactive</MenuItem><MenuItem value="all">All</MenuItem>
        </TextField>
        <Box sx={{ flex: 1 }} />
        {data && <Typography variant="body2" color="text.secondary">{data.total} machines · {data.partsTotal} parts</Typography>}
      </Stack>

      {s && (s.partsWithoutTest === 0
        ? <Alert icon={<CheckIcon />} severity="success" sx={{ mb: 2 }}>
            Every active part has a test row, so every part can be picked when receiving.
            {s.swabRinseParts > 0 && ` ${s.swabRinseParts} Swab & Rinse ${s.swabRinseParts === 1 ? "part carries" : "parts carry"} a Swab row and a Rinse row.`}
          </Alert>
        : <Alert icon={<WarningIcon />} severity="warning" sx={{ mb: 2 }}>
            {s.partsWithoutTest} active {s.partsWithoutTest === 1 ? "part has" : "parts have"} no test row and cannot be picked when receiving. Open the machine and edit the part to add one.
          </Alert>)}

      <Paper>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Machine</TableCell><TableCell>Department</TableCell><TableCell align="right">Parts</TableCell><TableCell>Methods</TableCell>
                <TableCell align="right">Tests</TableCell><TableCell>Status</TableCell><TableCell>Flags</TableCell><TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {data?.items.map((m) => (
                <TableRow key={m.id} hover sx={{ cursor: "pointer", opacity: m.isActive ? 1 : 0.6 }} onClick={() => navigate(`/setup/machines/${m.id}`)}>
                  <TableCell>
                    <Typography variant="subtitle2">{m.name}</Typography>
                    <CodeChip code={m.code} emptyLabel="no code" />
                  </TableCell>
                  <TableCell>{m.departmentName || <Typography variant="caption" color="text.secondary">–</Typography>}</TableCell>
                  <TableCell align="right">{m.partCount}</TableCell>
                  <TableCell>
                    <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: "wrap" }}>
                      {methodChips(m).map((c) => <MethodChip key={c.method} method={c.method} label={c.label} count={c.count} />)}
                      {m.partCount === 0 && <Typography variant="caption" color="text.secondary">no parts</Typography>}
                    </Stack>
                  </TableCell>
                  <TableCell align="right">{m.testRows}</TableCell>
                  <TableCell><ActiveDot active={m.isActive} /></TableCell>
                  <TableCell>
                    <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: "wrap" }}>
                      {m.samePartsAs && <Chip size="small" label={`Same parts as ${m.samePartsAs}`} sx={{ height: 22 }} />}
                      {m.partsWithoutTest > 0 && <Chip size="small" color="warning" variant="outlined" label={`${m.partsWithoutTest} without test`} sx={{ height: 22 }} />}
                      {!m.samePartsAs && m.partsWithoutTest === 0 && <Typography variant="caption" color="text.disabled">—</Typography>}
                    </Stack>
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: "nowrap" }} onClick={(e) => e.stopPropagation()}>
                    <Tooltip title="Edit machine"><IconButton size="small" aria-label={`Edit ${m.name}`} onClick={() => setEditing(m)}><EditIcon fontSize="small" /></IconButton></Tooltip>
                    <IconButton size="small" aria-label={`More for ${m.name}`} onClick={(e) => setMenu({ el: e.currentTarget, machine: m })}><MoreIcon fontSize="small" /></IconButton>
                  </TableCell>
                </TableRow>
              ))}
              {data && data.items.length === 0 && (
                <TableRow><TableCell colSpan={8}><Typography color="text.secondary" sx={{ p: 2, textAlign: "center" }}>No machines match these filters.</Typography></TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
        <TablePagination component="div" count={data?.total ?? 0} page={page} rowsPerPage={PAGE_SIZE} rowsPerPageOptions={[PAGE_SIZE]}
          onPageChange={(_, p) => setPage(p)} labelDisplayedRows={() => `Showing ${from}–${to} of ${data?.total ?? 0} machines`} />
      </Paper>

      <Menu anchorEl={menu?.el} open={!!menu} onClose={() => setMenu(null)}>
        <MenuItem onClick={() => { navigate(`/setup/machines/${menu!.machine.id}`); setMenu(null); }}>Open parts</MenuItem>
        <MenuItem onClick={() => { setEditing(menu!.machine); setMenu(null); }}>Edit machine</MenuItem>
        <MenuItem onClick={() => { void toggleActive(menu!.machine); setMenu(null); }}>{menu?.machine.isActive ? "Deactivate" : "Activate"}</MenuItem>
      </Menu>
      <MachineDialog open={creating || !!editing} machine={editing} onClose={() => { setCreating(false); setEditing(null); }}
        onSaved={(m) => { const wasNew = creating; setCreating(false); setEditing(null); refresh(); if (wasNew) navigate(`/setup/machines/${m.id}`); }} />
      <ImportPartsDialog open={importing} onClose={() => setImporting(false)} onImported={refresh} />
    </Box>
  );
}
