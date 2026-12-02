import { useEffect, useMemo, useState } from "react";
import {
  Box, Button, Chip, Grid, IconButton, List, ListItemButton, ListItemText, Paper, Stack, Tab, Table, TableBody, TableCell,
  TableHead, TableRow, Tabs, Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import EditIcon from "@mui/icons-material/EditOutlined";
import DeleteIcon from "@mui/icons-material/DeleteOutlined";
import type { Item, Limit } from "../lib/types";
import { categoryLabel } from "../lib/format";

/**
 * Items configuration (after the MicroLIMS Items page and item workspace):
 * list on the left, the selected item's workspace on the right with Overview and Tests & specifications.
 */
export default function ItemsSetup({ items, limits, filter, onEditItem, onAddLimit, onEditLimit, onDeleteLimit }: {
  items: Item[]; limits: Limit[]; filter: string;
  onEditItem: (item: Item) => void;
  onAddLimit: (item: Item) => void;
  onEditLimit: (limit: Limit) => void;
  onDeleteLimit: (limit: Limit) => void;
}) {
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return items.filter((i) => !f || [i.name, i.code, i.sopNumber, i.supplier].some((x) => x.toLowerCase().includes(f)));
  }, [items, filter]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [tab, setTab] = useState<"overview" | "tests">("overview");
  useEffect(() => {
    if (!shown.some((i) => i.id === selectedId)) setSelectedId(shown[0]?.id ?? null);
  }, [shown, selectedId]);

  const item = items.find((i) => i.id === selectedId) ?? null;
  const itemLimits = limits.filter((l) => l.itemId === selectedId);
  const testCount = (id: number) => limits.filter((l) => l.itemId === id).length;

  return (
    <Grid container sx={{ borderTop: "1px solid #e5e7eb" }}>
      <Grid size={{ xs: 12, md: 4 }} sx={{ borderRight: { md: "1px solid #e5e7eb" }, maxHeight: { md: "calc(100vh - 320px)" }, overflowY: "auto" }}>
        <List dense disablePadding>
          {shown.map((i) => (
            <ListItemButton key={i.id} selected={i.id === selectedId} onClick={() => setSelectedId(i.id)} divider>
              <ListItemText primary={i.name} secondary={`${i.code || "no code"}${i.sopNumber ? ` · ${i.sopNumber}` : ""}`} sx={{ opacity: i.isActive ? 1 : 0.5 }} />
              <Chip size="small" label={`${testCount(i.id)} tests`} color={testCount(i.id) ? "default" : "warning"} variant="outlined" />
            </ListItemButton>
          ))}
          {shown.length === 0 && <Typography color="text.secondary" sx={{ p: 2 }}>No items.</Typography>}
        </List>
      </Grid>
      <Grid size={{ xs: 12, md: 8 }}>
        {item && (
          <Box sx={{ p: 2 }}>
            <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "flex-start", mb: 1 }}>
              <Box>
                <Typography variant="h6">{item.name}</Typography>
                <Typography variant="caption" color="text.secondary">{categoryLabel(item.category)} · {item.code}</Typography>
              </Box>
              <Chip size="small" label={item.isActive ? "Active" : "Inactive"} color={item.isActive ? "success" : "default"} />
            </Stack>
            <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2, borderBottom: "1px solid #e5e7eb" }}>
              <Tab value="overview" label="Overview" />
              <Tab value="tests" label={`Tests & specifications (${itemLimits.length})`} />
            </Tabs>
            {tab === "overview" ? (
              <Paper sx={{ p: 2 }}>
                <Grid container spacing={2}>
                  <Field label="Item code" value={item.code} />
                  <Field label="Category" value={categoryLabel(item.category)} />
                  <Field label="SOP / STM number" value={item.sopNumber} />
                  {item.category !== "FinishedProduct" && <Field label="Default supplier" value={item.supplier} />}
                  <Field label="Minimum sample quantity" value={item.minSampleQuantity != null ? `${item.minSampleQuantity} ${item.minSampleQuantityUnit}` : ""} />
                  <Field label="Assigned tests" value={`${itemLimits.length}`} />
                </Grid>
                <Button sx={{ mt: 2 }} startIcon={<EditIcon />} onClick={() => onEditItem(item)}>Edit item</Button>
              </Paper>
            ) : (
              <>
                <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center", mb: 1 }}>
                  <Typography variant="body2" color="text.secondary">
                    Every received sample of this item gets these tests. Limits: e.g. <b>100</b>, <b>NMT 1000</b>; <b>Absent</b> in Spec for pathogens.
                  </Typography>
                  <Button variant="contained" size="small" startIcon={<AddIcon />} onClick={() => onAddLimit(item)}>Add test</Button>
                </Stack>
                <Box sx={{ overflowX: "auto" }}>
                  <Table size="small">
                    <TableHead><TableRow><TableCell>Test</TableCell><TableCell>Alert</TableCell><TableCell>Action</TableCell><TableCell>Spec</TableCell><TableCell>Unit</TableCell><TableCell /></TableRow></TableHead>
                    <TableBody>
                      {itemLimits.map((l) => (
                        <TableRow key={l.id} hover>
                          <TableCell><b>{l.testCode}</b></TableCell>
                          <TableCell>{l.alert || "–"}</TableCell>
                          <TableCell>{l.action || "–"}</TableCell>
                          <TableCell>{l.spec || "–"}</TableCell>
                          <TableCell>{l.unit}</TableCell>
                          <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                            <IconButton size="small" onClick={() => onEditLimit(l)}><EditIcon fontSize="small" /></IconButton>
                            <IconButton size="small" onClick={() => onDeleteLimit(l)}><DeleteIcon fontSize="small" /></IconButton>
                          </TableCell>
                        </TableRow>
                      ))}
                      {itemLimits.length === 0 && (
                        <TableRow><TableCell colSpan={6} sx={{ color: "warning.main", py: 3, textAlign: "center" }}>
                          No tests yet — samples of this item cannot be received until a test is added.
                        </TableCell></TableRow>
                      )}
                    </TableBody>
                  </Table>
                </Box>
              </>
            )}
          </Box>
        )}
      </Grid>
    </Grid>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <Grid size={{ xs: 12, sm: 6 }}>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>{value || "–"}</Typography>
    </Grid>
  );
}
