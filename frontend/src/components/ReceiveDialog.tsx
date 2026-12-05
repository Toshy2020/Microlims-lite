import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert, Autocomplete, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, Stack,
  Table, TableBody, TableCell, TableHead, TableRow, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/DeleteOutlined";
import CopyIcon from "@mui/icons-material/ContentCopyOutlined";
import { api } from "../lib/api";
import type { ApplicableTest, Category, LocationGroup } from "../lib/types";
import { CATEGORIES, EM_SAMPLE_TYPES, isoDateTime, usesItem } from "../lib/format";
import { type ReceiveDraft, emptyDraft, parsePaste, receiveColumns } from "../lib/receiving";
import { type MasterData, useLookups } from "./common";
import { type Preparation, PrepareDialog } from "./PrepareChecklist";

interface Created { id: number; sampleNo: string; subject: string; tests: string[]; status: string; locations: string[] }

/**
 * Receive samples (multi-row entry grid, after the MicroLIMS "New Sample" dialog).
 * Each row becomes a sample; its tests are created as Pending from the item / location configuration.
 */
export default function ReceiveDialog({ open, categories, md, onClose, onReceived }: {
  open: boolean; categories: Category[]; md: MasterData; onClose: () => void; onReceived: (created: Created[]) => void;
}) {
  const lookups = useLookups();
  const [category, setCategory] = useState<Category>(categories[0]);
  const defaults = useMemo(() => ({ sampledAt: isoDateTime(new Date()), causeOfTesting: "Routine" }), []);
  const [rows, setRows] = useState<ReceiveDraft[]>(() => [emptyDraft(defaults)]);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
const [submitted, setSubmitted] = useState(false);
  const [testsBySubject, setTestsBySubject] = useState<Record<number, ApplicableTest[]>>({});
  const [groups, setGroups] = useState<LocationGroup[]>([]);
  const [prep, setPrep] = useState<Record<string, Preparation>>({});
  const [prepFor, setPrepFor] = useState<string | null>(null);
  const focusCol = useRef(0);

  useEffect(() => {
    setSubmitted(false);
    if (open) {
      setCategory(categories[0]);
      setRows([emptyDraft(defaults)]);
      setPrep({});
      setError("");
      setInfo("");
    }
  }, [open, categories, defaults]);

  useEffect(() => {
    if (open && !usesItem(category)) api.get<LocationGroup[]>(`/api/groups?category=${category}`).then(setGroups);
  }, [open, category]);

  const columns = receiveColumns(category);
  const isItem = usesItem(category);
  const options = useMemo(
    () => isItem
      ? md.items.filter((i) => i.category === category && i.isActive).map((i) => ({ id: i.id, label: `${i.name} (${i.code})`, name: i.name, code: i.code }))
      : groups.filter((g) => g.isActive).map((g) => ({ id: g.id, label: g.name, name: g.name, code: g.grade })),
    [md.items, groups, category, isItem],
  );

  // Load the configured tests of each chosen item / location, to show what the sample will get.
  useEffect(() => {
    if (!isItem) return;
    const missing = [...new Set(rows.map((r) => r.subjectId).filter((id): id is number => id != null && !(id in testsBySubject)))];
    missing.forEach((id) =>
      api.get<ApplicableTest[]>(`/api/entry-template?${isItem ? "itemId" : "locationId"}=${id}`)
        .then((t) => setTestsBySubject((x) => ({ ...x, [id]: t }))));
  }, [rows, isItem, testsBySubject]);

  const set = (key: string, patch: Partial<ReceiveDraft>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const lookupOptions = (col: keyof ReceiveDraft): string[] => {
    switch (col) {
      case "causeOfTesting": return lookups.CauseOfTesting ?? [];
      case "sampledBy": return lookups.Sampler ?? [];
      case "productionStage": return lookups.ProductionStage ?? [];
      case "cleaningTechniques": return lookups.CleaningTechnique ?? [];
      default: return [];
    }
  };

  const matchSubject = (text: string) => {
    const t = text.trim().toLowerCase();
    const hit = options.find((o) => [o.label, o.name, o.code, `${o.code} / ${o.name}`].some((x) => x.toLowerCase() === t));
    return hit?.id ?? null;
  };

  const onPaste = (e: React.ClipboardEvent, rowIndex: number) => {
    const text = e.clipboardData.getData("text");
    if (!text.includes("\t") && !text.includes("\n")) return; // single value: normal paste
    e.preventDefault();
    const { rows: pasted, unmatched } = parsePaste(text, columns, focusCol.current, matchSubject, defaults);
    setRows((rs) => {
      const before = rs.slice(0, rowIndex);
      const after = rs.slice(rowIndex + 1).filter((r) => r.subjectId != null);
      // Pasting into later columns keeps the row's own subject.
      const merged = focusCol.current > 0 ? pasted.map((p, i) => ({ ...p, subjectId: (rs[rowIndex + i] ?? p).subjectId })) : pasted;
      return [...before, ...merged, ...after].slice(0, 200);
    });
    setInfo(`${pasted.length} row(s) pasted.` + (unmatched.length ? ` Not found: ${[...new Set(unmatched)].join(", ")}. Choose them in the list.` : ""));
  };

  const submit = async () => {
    setSubmitted(true);
    setError("");
    const filled = rows.filter((r) => r.subjectId != null);
    if (filled.length === 0) return setError("Choose at least one item or location.");
    setBusy(true);
    try {
      const created = await api.post<Created[]>("/api/samples/receive", {
        category,
        rows: filled.map((r) => ({
          [isItem ? "itemId" : "groupId"]: r.subjectId,
          limitConfigIds: prep[r.key]?.limitConfigIds ?? [],
          storageCondition: prep[r.key]?.storageCondition || null,
          storageHours: prep[r.key]?.storageHours ? Number(prep[r.key].storageHours) : null,
          sampledAt: r.sampledAt, batchLot: r.batchLot, controlNumber: r.controlNumber, causeOfTesting: r.causeOfTesting,
          productionStage: r.productionStage, sampledBy: r.sampledBy, quantity: r.quantity,
          mfgDate: r.mfgDate || null, expDate: r.expDate || null, supplier: r.supplier, samplingPosition: r.samplingPosition,
          sampleType: r.sampleType, cleaningDate: r.cleaningDate || null, previousProduct: r.previousProduct,
          previousBatch: r.previousBatch, cleaningTechniques: r.cleaningTechniques, comments: r.comments,
        })),
      });
      onReceived(created);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const cell = (r: ReceiveDraft, rowIndex: number, col: (typeof columns)[number], colIndex: number) => {
    const common = { onFocus: () => { focusCol.current = colIndex; }, onPaste: (e: React.ClipboardEvent) => onPaste(e, rowIndex) };
    const value = (r as unknown as Record<string, string>)[col.key] ?? "";
    if (col.kind === "subject")
      return (
        <Autocomplete size="small" options={options} value={options.find((o) => o.id === r.subjectId) ?? null}
          isOptionEqualToValue={(a, b) => a.id === b.id}
          onChange={(_, v) => {
            const item = isItem ? md.items.find((i) => i.id === v?.id) : undefined;
            if (!isItem && v?.id !== r.subjectId) setPrep((p) => { const next = { ...p }; delete next[r.key]; return next; });
            set(r.key, { subjectId: v?.id ?? null, ...(item?.supplier && !r.supplier ? { supplier: item.supplier } : {}) });
          }}
          renderInput={(p) => <TextField {...p} {...common} placeholder="Type to search" />} />
      );
    if (col.key === "sampleType" && category === "EnvironmentalMonitoring")
      return (
        <TextField select fullWidth value={value} onChange={(e) => set(r.key, { sampleType: e.target.value })} {...common}>
          <MenuItem value="">Any</MenuItem>
          {EM_SAMPLE_TYPES.map((t) => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}
        </TextField>
      );
    if (col.key === "sampleType")
      return (
        <TextField select fullWidth value={value} onChange={(e) => set(r.key, { sampleType: e.target.value })} {...common}>
          <MenuItem value="">–</MenuItem><MenuItem value="Swab">Swab</MenuItem><MenuItem value="Rinse">Rinse</MenuItem>
        </TextField>
      );
    if (col.key === "samplingPosition") {
      const loc = md.locations.find((l) => l.id === r.subjectId);
      const positions = loc?.positions ? loc.positions.split(",").map((p) => p.trim()) : [];
      return (
        <Autocomplete freeSolo size="small" options={positions} inputValue={value} onInputChange={(_, v) => set(r.key, { samplingPosition: v })}
          renderInput={(p) => <TextField {...p} {...common} />} />
      );
    }
    if (col.kind === "lookup")
      return (
        <Autocomplete freeSolo size="small" options={lookupOptions(col.key)} inputValue={value}
          onInputChange={(_, v) => set(r.key, { [col.key]: v } as Partial<ReceiveDraft>)}
          renderInput={(p) => <TextField {...p} {...common} error={submitted && col.required && !value} />} />
      );
    return (
      <TextField fullWidth type={col.kind === "date" ? "date" : col.kind === "datetime" ? "datetime-local" : "text"} value={value}
        error={submitted && col.required && !value} onChange={(e) => set(r.key, { [col.key]: e.target.value } as Partial<ReceiveDraft>)} {...common} />
    );
  };

  const filledCount = rows.filter((r) => r.subjectId != null).length;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xl" fullWidth>
      <DialogTitle>Receive samples</DialogTitle>
      <DialogContent dividers>
        {categories.length > 1 && (
          <ToggleButtonGroup exclusive size="small" color="primary" value={category} sx={{ mb: 2 }}
            onChange={(_, v) => { if (v) { setCategory(v); setRows([emptyDraft(defaults)]); setInfo(""); } }}>
            {categories.map((c) => <ToggleButton key={c} value={c}>{CATEGORIES.find((x) => x.value === c)?.label}</ToggleButton>)}
          </ToggleButtonGroup>
        )}
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          One row per sample. Each sample gets the tests set up for its item or location, ready for results in the workspace.
          Tip: copy rows from Excel and paste them into the first column.
        </Typography>
        {error && <Alert severity="error" sx={{ mb: 1.5 }}>{error}</Alert>}
        {info && <Alert severity="info" sx={{ mb: 1.5 }} onClose={() => setInfo("")}>{info}</Alert>}
        <Box sx={{ overflowX: "auto" }}>
          <Table size="small" sx={{ "& td": { px: 0.5, py: 0.5, verticalAlign: "top" } }}>
            <TableHead>
              <TableRow>
                <TableCell>#</TableCell>
                {columns.map((c) => <TableCell key={c.key} sx={{ minWidth: c.width }}>{c.header}{c.required ? " *" : ""}</TableCell>)}
                <TableCell sx={{ minWidth: 160 }}>{isItem ? "Tests" : "Locations (preparation)"}</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((r, i) => {
                const tests = r.subjectId != null ? testsBySubject[r.subjectId] : undefined;
                const shown = tests?.filter((t) => !r.sampleType || !t.sampleType || t.sampleType === r.sampleType);
                return (
                  <TableRow key={r.key}>
                    <TableCell sx={{ pt: "14px !important" }}>{i + 1}</TableCell>
                    {columns.map((c, ci) => <TableCell key={c.key}>{cell(r, i, c, ci)}</TableCell>)}
                    <TableCell sx={{ pt: "8px !important" }}>
                      {!isItem ? (
                        r.subjectId == null ? "" : (
                          <Button size="small" variant={prep[r.key]?.limitConfigIds.length ? "contained" : "outlined"} onClick={() => setPrepFor(r.key)}>
                            {prep[r.key]?.limitConfigIds.length ? `${prep[r.key].limitConfigIds.length} test(s) chosen` : "Choose locations"}
                          </Button>
                        )
                      ) : r.subjectId == null ? "" : shown == null ? "…" : shown.length === 0
                        ? <Typography variant="caption" color="error">No tests set up — add them in Setup</Typography>
                        : <Typography variant="caption">{shown.map((t) => t.code).join(", ")}</Typography>}
                    </TableCell>
                    <TableCell sx={{ whiteSpace: "nowrap" }}>
                      <Tooltip title="Copy row"><IconButton size="small" onClick={() => { const key = emptyDraft().key; if (prep[r.key]) setPrep((p) => ({ ...p, [key]: p[r.key] })); setRows((rs) => [...rs.slice(0, i + 1), { ...r, key }, ...rs.slice(i + 1)]); }}><CopyIcon fontSize="small" /></IconButton></Tooltip>
                      <Tooltip title="Remove row"><span><IconButton size="small" disabled={rows.length === 1} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}><DeleteIcon fontSize="small" /></IconButton></span></Tooltip>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Box>
        {!isItem && (
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
            Choose the locations now to receive and prepare in one step, or leave them for later: the sample then waits as “Needs preparation”.
          </Typography>
        )}
        <Button startIcon={<AddIcon />} sx={{ mt: 1 }} disabled={rows.length >= 200}
          onClick={() => setRows((rs) => {
            const last = rs[rs.length - 1];
            // Carry over the shared columns, like the MicroLIMS grid's "add another".
            return [...rs, emptyDraft({ ...defaults, causeOfTesting: last.causeOfTesting, sampledBy: last.sampledBy, sampledAt: last.sampledAt, sampleType: last.sampleType, cleaningDate: last.cleaningDate })];
          })}>
          Add row
        </Button>
      </DialogContent>
      <DialogActions>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <Typography variant="body2" color="text.secondary">{filledCount} sample(s)</Typography>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="contained" onClick={submit} disabled={busy || filledCount === 0}>Receive {filledCount} sample(s)</Button>
        </Stack>
      </DialogActions>
      {prepFor && (() => {
        const row = rows.find((r) => r.key === prepFor);
        if (!row?.subjectId) return null;
        return (
          <PrepareDialog open title={`Locations for row ${rows.indexOf(row) + 1} · ${options.find((o) => o.id === row.subjectId)?.label}`}
            groupId={row.subjectId} category={category} initial={prep[prepFor]} saveLabel="Use these locations"
            onClose={() => setPrepFor(null)} onSave={(p) => { setPrep((x) => ({ ...x, [prepFor]: p })); setPrepFor(null); }} />
        );
      })()}
    </Dialog>
  );
}
