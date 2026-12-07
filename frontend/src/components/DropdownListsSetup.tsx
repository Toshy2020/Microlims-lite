import { useEffect, useState } from "react";
import {
  Alert, Box, Button, Chip, Grid, IconButton, List, ListItem, ListItemText, Paper, Stack, Switch, TextField, Tooltip, Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import EditIcon from "@mui/icons-material/EditOutlined";
import DeleteIcon from "@mui/icons-material/DeleteOutlined";
import UpIcon from "@mui/icons-material/ArrowUpward";
import { api } from "../lib/api";
import type { LookupItem } from "../lib/types";
import { LOOKUP_LISTS } from "../lib/format";

/**
 * Supervisor-managed dropdown lists (after the MicroLIMS "Receiving Configuration" page:
 * Samplers / Cause of Testing / Production Stages, plus Cleaning Techniques, Sampling methods and Units).
 * Samples keep the text they were received with, so renaming or deleting never changes existing samples.
 */
export default function DropdownListsSetup() {
  const [items, setItems] = useState<LookupItem[]>([]);
  const [error, setError] = useState("");
  const load = () => api.get<LookupItem[]>("/api/lookups").then(setItems).catch((e) => setError(e.message));
  useEffect(() => { void load(); }, []);

  const run = async (fn: () => Promise<unknown>) => {
    setError("");
    try { await fn(); await load(); } catch (e) { setError((e as Error).message); }
  };

  return (
    <Box sx={{ p: 2, pt: 0 }}>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        These lists fill the dropdowns when receiving samples. Samples keep the text they were received with, so renaming or deleting an entry never changes existing samples.
        Switch an entry off to hide it from new samples.
      </Typography>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <Grid container spacing={2}>
        {LOOKUP_LISTS.map((list) => (
          <Grid key={list.key} size={{ xs: 12, md: 6, lg: 4 }}>
            <ListCard title={list.label} usedFor={list.usedFor}
              items={items.filter((i) => i.listKey === list.key).sort((a, b) => a.sortOrder - b.sortOrder)}
              onAdd={(name) => run(() => api.post("/api/lookups", { listKey: list.key, name }))}
              onSave={(i, patch) => run(() => api.put(`/api/lookups/${i.id}`, { listKey: i.listKey, name: i.name, isActive: i.isActive, ...patch }))}
              onDelete={(i) => run(() => api.del(`/api/lookups/${i.id}`))} />
          </Grid>
        ))}
      </Grid>
    </Box>
  );
}

function ListCard({ title, usedFor, items, onAdd, onSave, onDelete }: {
  title: string; usedFor: string; items: LookupItem[];
  onAdd: (name: string) => Promise<void>;
  onSave: (item: LookupItem, patch: Partial<LookupItem>) => Promise<void>;
  onDelete: (item: LookupItem) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);

  const add = async () => {
    if (!name.trim()) return;
    await onAdd(name.trim());
    setName("");
  };

  return (
    <Paper sx={{ p: 2, height: "100%" }}>
      <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center" }}>
        <Typography variant="h6">{title}</Typography>
        <Chip size="small" label={items.filter((i) => i.isActive).length} />
      </Stack>
      <Typography variant="caption" color="text.secondary">{usedFor}</Typography>
      <Stack direction="row" spacing={1} sx={{ my: 1.5 }}>
        <TextField fullWidth placeholder="Add an entry" value={name} onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void add(); }} />
        <Button variant="contained" onClick={add} disabled={!name.trim()} startIcon={<AddIcon />}>Add</Button>
      </Stack>
      {items.length === 0 && <Typography variant="body2" color="text.secondary">No entries yet.</Typography>}
      <List dense disablePadding>
        {items.map((i, idx) => (
          <ListItem key={i.id} disableGutters divider
            secondaryAction={
              <Stack direction="row" sx={{ alignItems: "center" }}>
                <Tooltip title={i.isActive ? "Shown in dropdowns" : "Hidden from dropdowns"}>
                  <Switch size="small" checked={i.isActive} onChange={(e) => onSave(i, { isActive: e.target.checked })} />
                </Tooltip>
                <Tooltip title="Move up"><span><IconButton size="small" disabled={idx === 0}
                  onClick={async () => { const prev = items[idx - 1]; await onSave(i, { sortOrder: prev.sortOrder }); await onSave(prev, { sortOrder: i.sortOrder }); }}>
                  <UpIcon fontSize="small" /></IconButton></span></Tooltip>
                <Tooltip title="Rename"><IconButton size="small" onClick={() => setEditing({ id: i.id, name: i.name })}><EditIcon fontSize="small" /></IconButton></Tooltip>
                <Tooltip title="Delete"><IconButton size="small" onClick={() => { if (confirm(`Delete “${i.name}”?`)) void onDelete(i); }}><DeleteIcon fontSize="small" /></IconButton></Tooltip>
              </Stack>
            }>
            {editing?.id === i.id ? (
              <TextField autoFocus value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} sx={{ mr: 18 }}
                onKeyDown={async (e) => {
                  if (e.key === "Enter" && editing.name.trim()) { await onSave(i, { name: editing.name.trim() }); setEditing(null); }
                  if (e.key === "Escape") setEditing(null);
                }}
                onBlur={() => setEditing(null)} helperText="Enter to save, Esc to cancel" />
            ) : (
              <ListItemText primary={i.name} sx={{ opacity: i.isActive ? 1 : 0.5, mr: 18 }} />
            )}
          </ListItem>
        ))}
      </List>
    </Paper>
  );
}
