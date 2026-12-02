import { useEffect, useMemo, useState } from "react";
import {
  Alert, Autocomplete, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, MenuItem,
  Paper, Stack, Tab, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tabs, TextField, Typography,
} from "@mui/material";
import EditIcon from "@mui/icons-material/EditOutlined";
import DeleteIcon from "@mui/icons-material/DeleteOutlined";
import AddIcon from "@mui/icons-material/Add";
import BackupIcon from "@mui/icons-material/BackupOutlined";
import { api, download } from "../lib/api";
import type { Category, Limit, Location } from "../lib/types";
import { CATEGORIES, EM_SAMPLE_TYPES, LOCATION_LABELS, categoryLabel, sampleTypeLabel, usesItem } from "../lib/format";
import { PageHeader, locationLabel, useLookups, useMasterData } from "../components/common";
import ItemsSetup from "../components/ItemsSetup";
import DropdownListsSetup from "../components/DropdownListsSetup";

type FieldDef = { key: string; label: string; type?: "text" | "select" | "bool" | "password"; options?: { value: string; label: string }[]; required?: boolean };

/** Generic add/edit dialog for simple master-data records. */
function EditDialog({ title, fields, initial, onSave, onClose }: {
  title: string; fields: FieldDef[]; initial: Record<string, unknown> | null; onSave: (v: Record<string, unknown>) => Promise<void>; onClose: () => void;
}) {
  const [v, setV] = useState<Record<string, unknown>>({});
  const [error, setError] = useState("");
  useEffect(() => { setV(initial ?? {}); setError(""); }, [initial]);
  const save = async () => {
    try { await onSave(v); } catch (e) { setError((e as Error).message); }
  };
  return (
    <Dialog open={!!initial} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          {fields.map((f) =>
            f.type === "bool" ? (
              <FormControlLabel key={f.key} control={<Checkbox checked={!!v[f.key]} onChange={(e) => setV({ ...v, [f.key]: e.target.checked })} />} label={f.label} />
            ) : f.type === "select" ? (
              <TextField key={f.key} select label={f.label} value={(v[f.key] as string) ?? ""} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} required={f.required}>
                {f.options!.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
              </TextField>
            ) : (
              <TextField key={f.key} label={f.label} type={f.type === "password" ? "password" : "text"} value={(v[f.key] as string) ?? ""}
                onChange={(e) => setV({ ...v, [f.key]: e.target.value })} required={f.required} />
            ),
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" onClick={save}>Save</Button>
      </DialogActions>
    </Dialog>
  );
}

function SimpleTable<T extends { id: number }>({ rows, cols, onEdit, onDelete, filter }: {
  rows: T[]; cols: { key: string; header: string; get: (r: T) => React.ReactNode }[]; onEdit: (r: T) => void; onDelete?: (r: T) => void; filter?: string;
}) {
  const shown = filter ? rows.filter((r) => cols.some((c) => String(c.get(r) ?? "").toLowerCase().includes(filter.toLowerCase()))) : rows;
  return (
    <TableContainer sx={{ maxHeight: "calc(100vh - 300px)" }}>
      <Table size="small" stickyHeader>
        <TableHead><TableRow>{cols.map((c) => <TableCell key={c.key}>{c.header}</TableCell>)}<TableCell /></TableRow></TableHead>
        <TableBody>
          {shown.map((r) => (
            <TableRow key={r.id} hover>
              {cols.map((c) => <TableCell key={c.key}>{c.get(r)}</TableCell>)}
              <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                <IconButton size="small" onClick={() => onEdit(r)}><EditIcon fontSize="small" /></IconButton>
                {onDelete && <IconButton size="small" onClick={() => onDelete(r)}><DeleteIcon fontSize="small" /></IconButton>}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

const yes = (b: boolean) => (b ? "Yes" : "No");

export default function SetupPage() {
  const md = useMasterData();
  const [tab, setTab] = useState(0);
  const [filter, setFilter] = useState("");
  const [locCat, setLocCat] = useState<Category>("EnvironmentalMonitoring");
  const [itemCat, setItemCat] = useState<Category>("FinishedProduct");
  const [limitCat, setLimitCat] = useState<Category>("Water");
  const [limits, setLimits] = useState<Limit[]>([]);
  const [users, setUsers] = useState<{ id: number; username: string; displayName: string; role: string; isActive: boolean }[]>([]);
  const [edit, setEdit] = useState<{ title: string; fields: FieldDef[]; initial: Record<string, unknown>; save: (v: Record<string, unknown>) => Promise<unknown> } | null>(null);
  const [limitEdit, setLimitEdit] = useState<Partial<Limit> | null>(null);
  const [error, setError] = useState("");

  const loadLimits = () => api.get<Limit[]>("/api/limits").then(setLimits);
  const loadUsers = () => api.get<typeof users>("/api/users").then(setUsers);
  useEffect(() => { void loadLimits(); void loadUsers(); }, []);

  const openEdit = (title: string, fields: FieldDef[], initial: Record<string, unknown>, save: (v: Record<string, unknown>) => Promise<unknown>) =>
    setEdit({ title, fields, initial, save });
  const done = async (p: Promise<unknown>) => { await p; setEdit(null); md.reload(); void loadLimits(); void loadUsers(); };

  const testFields: FieldDef[] = [
    { key: "code", label: "Code", required: true }, { key: "name", label: "Name", required: true },
    { key: "kind", label: "Result type", type: "select", options: [{ value: "Count", label: "Count (number)" }, { value: "PresenceAbsence", label: "Presence / Absence" }] },
    { key: "unit", label: "Default unit (e.g. CFU/g, CFU/plate)" }, { key: "isActive", label: "Active", type: "bool" },
  ];
  const itemFields: FieldDef[] = [
    { key: "name", label: "Name", required: true }, { key: "code", label: "Code" }, { key: "sopNumber", label: "SOP / STM number" },
    ...(itemCat !== "FinishedProduct" ? [{ key: "supplier", label: "Default supplier" }] : []),
    { key: "minSampleQuantity", label: "Minimum sample quantity" }, { key: "minSampleQuantityUnit", label: "Quantity unit (e.g. g, mL, units)" },
    { key: "isActive", label: "Active", type: "bool" as const },
  ];
  const locFields: FieldDef[] = [
    { key: "group", label: LOCATION_LABELS[locCat].group }, { key: "name", label: LOCATION_LABELS[locCat].name, required: true },
    ...(locCat === "EnvironmentalMonitoring" ? [{ key: "grade", label: "Grade (A/B/C/D)" }, { key: "positions", label: "Sampling positions (comma separated)" }] : []),
    ...(locCat === "AfterCleaning" ? [{ key: "subType", label: "Swab / Rinse", type: "select" as const, options: [{ value: "Swab", label: "Swab" }, { value: "Rinse", label: "Rinse" }] }] : []),
    { key: "isActive", label: "Active", type: "bool" },
  ];
  const userFields = (isNew: boolean): FieldDef[] => [
    ...(isNew ? [{ key: "username", label: "Username", required: true }] : []),
    { key: "displayName", label: "Full name" },
    { key: "role", label: "Role", type: "select", options: [{ value: "Analyst", label: "Analyst" }, { value: "Supervisor", label: "Supervisor" }] },
    { key: "password", label: isNew ? "Password (min 8 characters)" : "New password (leave blank to keep)", type: "password", required: isNew },
    { key: "isActive", label: "Active", type: "bool" },
  ];

  const filteredLimits = useMemo(() => limits.filter((l) => l.category === limitCat), [limits, limitCat]);
  const limitsCategory = limitCat;

  return (
    <>
      <PageHeader title="Setup" subtitle="Tests, products, materials, locations, limits and users. Imported from MicroLIMS on first start."
        actions={<>
          <Button startIcon={<BackupIcon />} onClick={() => download("/api/backup").catch((e) => setError(e.message))}>Download backup</Button>
        </>} />
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <Paper>
        <Tabs value={tab} onChange={(_, v) => { setTab(v); setFilter(""); }} variant="scrollable" sx={{ borderBottom: "1px solid #e5e7eb" }}>
          <Tab label="Tests" /><Tab label="Items" /><Tab label="Locations" /><Tab label="All limits" /><Tab label="Organisms" /><Tab label="Users" /><Tab label="Dropdown lists" />
        </Tabs>
        <Stack direction="row" spacing={1.5} useFlexGap sx={{ p: 2, alignItems: "center", flexWrap: "wrap" }}>
          {tab !== 6 && <TextField label="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} />}
          {tab === 1 && (
            <TextField select label="Type" value={itemCat} onChange={(e) => setItemCat(e.target.value as Category)}>
              <MenuItem value="FinishedProduct">Finished products</MenuItem><MenuItem value="RawMaterial">Raw materials</MenuItem><MenuItem value="PackagingMaterial">Packaging materials</MenuItem>
            </TextField>
          )}
          {(tab === 2 || tab === 3) && (
            <TextField select label="Category" value={tab === 3 ? limitsCategory : locCat}
              onChange={(e) => (tab === 3 ? setLimitCat : setLocCat)(e.target.value as Category)}>
              {CATEGORIES.filter((c) => tab === 3 || !usesItem(c.value)).map((c) => <MenuItem key={c.value} value={c.value}>{c.label}</MenuItem>)}
            </TextField>
          )}
          {tab !== 6 && <Button variant="contained" startIcon={<AddIcon />} onClick={() => {
            if (tab === 0) openEdit("Add test", testFields, { kind: "Count", isActive: true }, (v) => api.post("/api/tests", v));
            if (tab === 1) openEdit(`Add ${categoryLabel(itemCat).toLowerCase()}`, itemFields, { isActive: true }, (v) => api.post("/api/items", { ...v, category: itemCat, minSampleQuantity: v.minSampleQuantity ? Number(v.minSampleQuantity) : null }));
            if (tab === 2) openEdit(`Add ${LOCATION_LABELS[locCat].name.toLowerCase()}`, locFields, { isActive: true }, (v) => api.post("/api/locations", { ...v, category: locCat }));
            if (tab === 3) setLimitEdit({ isActive: true, category: limitsCategory });
            if (tab === 4) openEdit("Add organism", [{ key: "scientificName", label: "Scientific name", required: true }, { key: "atccNumber", label: "ATCC number" }, { key: "commonName", label: "Common name" }], {}, (v) => api.post("/api/organisms", v));
            if (tab === 5) openEdit("Add user", userFields(true), { role: "Analyst", isActive: true }, (v) => api.post("/api/users", v));
          }}>Add</Button>}
        </Stack>

        {tab === 0 && (
          <SimpleTable rows={md.tests} filter={filter}
            cols={[{ key: "code", header: "Code", get: (t) => <b>{t.code}</b> }, { key: "name", header: "Name", get: (t) => t.name },
              { key: "kind", header: "Type", get: (t) => (t.kind === "Count" ? "Count" : "Presence / Absence") }, { key: "unit", header: "Unit", get: (t) => t.unit },
              { key: "active", header: "Active", get: (t) => yes(t.isActive) }]}
            onEdit={(t) => openEdit("Edit test", testFields, { ...t }, (v) => api.put(`/api/tests/${t.id}`, v))} />
        )}
        {tab === 1 && (
          <ItemsSetup items={md.items.filter((i) => i.category === itemCat)} limits={limits} filter={filter}
            onEditItem={(i) => openEdit(`Edit ${i.name}`, itemFields, { ...i, minSampleQuantity: i.minSampleQuantity ?? "" },
              (v) => api.put(`/api/items/${i.id}`, { ...v, category: i.category, minSampleQuantity: v.minSampleQuantity === "" || v.minSampleQuantity == null ? null : Number(v.minSampleQuantity) }))}
            onAddLimit={(i) => setLimitEdit({ isActive: true, category: i.category, itemId: i.id })}
            onEditLimit={(l) => setLimitEdit({ ...l })}
            onDeleteLimit={async (l) => { if (confirm(`Remove ${l.testCode} from ${l.subject}?`)) { await api.del(`/api/limits/${l.id}`); void loadLimits(); } }} />
        )}
        {tab === 6 && <DropdownListsSetup />}
        {tab === 2 && (
          <SimpleTable rows={md.locations.filter((l) => l.category === locCat)} filter={filter}
            cols={[{ key: "group", header: LOCATION_LABELS[locCat].group, get: (l: Location) => l.group }, { key: "name", header: LOCATION_LABELS[locCat].name, get: (l) => <b>{l.name}</b> },
              ...(locCat === "EnvironmentalMonitoring" ? [{ key: "grade", header: "Grade", get: (l: Location) => l.grade }, { key: "pos", header: "Positions", get: (l: Location) => l.positions }] : []),
              ...(locCat === "AfterCleaning" ? [{ key: "sub", header: "Swab / Rinse", get: (l: Location) => l.subType }] : []),
              { key: "active", header: "Active", get: (l) => yes(l.isActive) }]}
            onEdit={(l) => openEdit("Edit", locFields, { ...l }, (v) => api.put(`/api/locations/${l.id}`, { ...v, category: l.category }))} />
        )}
        {tab === 3 && (
          <>
            <Typography variant="body2" color="text.secondary" sx={{ px: 2, pb: 1 }}>
              Limits accept e.g. <b>50</b>, <b>NMT 50</b> or <b>10-50</b>. A result above Alert is flagged Alert, above Action is Action, above Spec is Out of spec.
              For presence/absence tests put <b>Absent</b> in Spec. A test listed here with blank limits is still offered at entry but flagged “No limits”.
            </Typography>
            <SimpleTable rows={filteredLimits} filter={filter}
              cols={[{ key: "subject", header: "Item / Location", get: (l: Limit) => <b>{l.subject}</b> }, { key: "test", header: "Test", get: (l) => l.testCode },
                { key: "type", header: "Sample type", get: (l) => sampleTypeLabel(l.sampleType) }, { key: "alert", header: "Alert", get: (l) => l.alert },
                { key: "action", header: "Action", get: (l) => l.action }, { key: "spec", header: "Spec", get: (l) => l.spec }, { key: "unit", header: "Unit", get: (l) => l.unit }]}
              onEdit={(l) => setLimitEdit({ ...l })}
              onDelete={async (l) => { if (confirm(`Remove ${l.testCode} from ${l.subject}?`)) { await api.del(`/api/limits/${l.id}`); void loadLimits(); } }} />
          </>
        )}
        {tab === 4 && (
          <SimpleTable rows={md.organisms} filter={filter}
            cols={[{ key: "sn", header: "Scientific name", get: (o) => <i>{o.scientificName}</i> }, { key: "atcc", header: "ATCC", get: (o) => o.atccNumber }, { key: "cn", header: "Common name", get: (o) => o.commonName }]}
            onEdit={(o) => openEdit("Edit organism", [{ key: "scientificName", label: "Scientific name", required: true }, { key: "atccNumber", label: "ATCC number" }, { key: "commonName", label: "Common name" }], { ...o }, (v) => api.put(`/api/organisms/${o.id}`, v))}
            onDelete={async (o) => { if (confirm(`Delete ${o.scientificName}?`)) { await api.del(`/api/organisms/${o.id}`); md.reload(); } }} />
        )}
        {tab === 5 && (
          <SimpleTable rows={users} filter={filter}
            cols={[{ key: "u", header: "Username", get: (u) => <b>{u.username}</b> }, { key: "n", header: "Name", get: (u) => u.displayName },
              { key: "r", header: "Role", get: (u) => u.role }, { key: "a", header: "Active", get: (u) => yes(u.isActive) }]}
            onEdit={(u) => openEdit(`Edit ${u.username}`, userFields(false), { ...u, password: "" }, (v) => api.put(`/api/users/${u.id}`, { ...v, username: u.username }))} />
        )}
      </Paper>

      {edit && <EditDialog title={edit.title} fields={edit.fields} initial={edit.initial} onClose={() => setEdit(null)} onSave={(v) => done(edit.save(v))} />}
      <LimitDialog value={limitEdit} md={md} onClose={() => setLimitEdit(null)} onSaved={() => { setLimitEdit(null); void loadLimits(); }} />
    </>
  );

}

function LimitDialog({ value, md, onClose, onSaved }: { value: Partial<Limit> | null; md: ReturnType<typeof useMasterData>; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState<Partial<Limit>>({});
  const units = useLookups().Unit ?? [];
  const [error, setError] = useState("");
  useEffect(() => { setV(value ?? {}); setError(""); }, [value]);
  if (!value) return null;
  const cat = v.category as Category;
  const isItem = usesItem(cat);
  const subjects = isItem
    ? md.items.filter((i) => i.category === cat).map((i) => ({ id: i.id, label: `${i.name} (${i.code})` }))
    : md.locations.filter((l) => l.category === cat).map((l) => ({ id: l.id, label: locationLabel(l) }));
  const subjectId = isItem ? v.itemId : v.locationId;

  const save = async () => {
    try {
      const body = { testDefId: v.testDefId, itemId: isItem ? v.itemId : null, locationId: isItem ? null : v.locationId, sampleType: v.sampleType ?? "", alert: v.alert ?? "", action: v.action ?? "", spec: v.spec ?? "", unit: v.unit ?? "", isActive: true };
      if (v.id) await api.put(`/api/limits/${v.id}`, body); else await api.post("/api/limits", body);
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{v.id ? "Edit limits" : "Add test & limits"} · {categoryLabel(cat)}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <Autocomplete options={subjects} value={subjects.find((s) => s.id === subjectId) ?? null} isOptionEqualToValue={(a, b) => a.id === b.id}
            onChange={(_, s) => setV({ ...v, ...(isItem ? { itemId: s?.id } : { locationId: s?.id }) })} size="small"
            renderInput={(p) => <TextField {...p} label={isItem ? "Product / material" : LOCATION_LABELS[cat].name} required />} />
          <TextField select label="Test" value={v.testDefId ?? ""} onChange={(e) => setV({ ...v, testDefId: Number(e.target.value) })} required>
            {md.tests.map((t) => <MenuItem key={t.id} value={t.id}>{t.code} — {t.name}</MenuItem>)}
          </TextField>
          {cat === "EnvironmentalMonitoring" && (
            <TextField select label="Sample type" value={v.sampleType ?? ""} onChange={(e) => setV({ ...v, sampleType: e.target.value })}>
              <MenuItem value="">Any</MenuItem>
              {EM_SAMPLE_TYPES.map((t) => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}
            </TextField>
          )}
          {cat === "AfterCleaning" && (
            <TextField select label="Swab / rinse" value={v.sampleType ?? ""} onChange={(e) => setV({ ...v, sampleType: e.target.value })}>
              <MenuItem value="">Any</MenuItem><MenuItem value="Swab">Swab</MenuItem><MenuItem value="Rinse">Rinse</MenuItem>
            </TextField>
          )}
          <Stack direction="row" spacing={1.5}>
            <TextField label="Alert" value={v.alert ?? ""} onChange={(e) => setV({ ...v, alert: e.target.value })} />
            <TextField label="Action" value={v.action ?? ""} onChange={(e) => setV({ ...v, action: e.target.value })} />
            <TextField label="Spec" value={v.spec ?? ""} onChange={(e) => setV({ ...v, spec: e.target.value })} />
          </Stack>
          <Autocomplete freeSolo size="small" options={units} inputValue={v.unit ?? ""} onInputChange={(_, x) => setV({ ...v, unit: x })}
            renderInput={(p) => <TextField {...p} label="Unit (e.g. CFU/plate, CFU/mL)" />} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" onClick={save}>Save</Button>
      </DialogActions>
    </Dialog>
  );
}
