import { useEffect, useMemo, useState } from "react";
import {
  Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Stack, Table, TableBody,
  TableCell, TableHead, TableRow, TextField, Typography,
} from "@mui/material";
import type { Category } from "../lib/types";
import {
  type FieldKey, type PasteContext, type ReceiveCard, cardFields, cardsFromPaste, detectHeader, formatMonth, guessMapping, parsePasteText, validateCard,
} from "../lib/receiveCards";

const MAX_PREVIEW = 8;

/**
 * Paste rows from Excel: paste tab-separated rows, map each column once to a field of the current sample type, check the preview,
 * then add one card per row.
 */
export default function PasteRowsDialog({ open, category, ctx, room, onClose, onAdd }: {
  open: boolean; category: Category; ctx: PasteContext; room: number; onClose: () => void; onAdd: (cards: ReceiveCard[]) => void;
}) {
  const fields = useMemo(() => cardFields(category), [category]);
  const [text, setText] = useState("");
  const [step, setStep] = useState<"paste" | "map">("paste");
  const [hasHeader, setHasHeader] = useState(false);
  const [mapping, setMapping] = useState<(FieldKey | null)[]>([]);

  useEffect(() => { if (open) { setText(""); setStep("paste"); setHasHeader(false); setMapping([]); } }, [open]);

  const rows = useMemo(() => parsePasteText(text), [text]);
  const columns = rows.reduce((n, r) => Math.max(n, r.length), 0);
  const header = hasHeader ? rows[0] : null;
  const dataRows = hasHeader ? rows.slice(1) : rows;
  const tooMany = dataRows.length > room;
  const rowsToAdd = dataRows.slice(0, room);

  const next = () => {
    const h = detectHeader(rows, fields);
    setHasHeader(h);
    setMapping(guessMapping(columns, h ? rows[0] : null, fields));
    setStep("map");
  };
  const toggleHeader = (on: boolean) => {
    setHasHeader(on);
    setMapping(guessMapping(columns, on ? rows[0] : null, fields));
  };

  const cards = useMemo(() => (step === "map" ? cardsFromPaste(rowsToAdd, mapping, ctx) : []), [step, rowsToAdd, mapping, ctx]);
  const problems = useMemo(() => cards.filter((c) => Object.keys(validateCard(c)).length > 0).length, [cards]);
  const shownFields = fields.filter((f) => mapping.includes(f.key));
  const unmatched = [...new Set(cards.filter((c) => c.subjectId == null && c.subjectText).map((c) => c.subjectText))];

  return (
    <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth>
      <DialogTitle>Paste rows from Excel</DialogTitle>
      <DialogContent dividers>
        {step === "paste" ? (
          <Stack spacing={1.5}>
            <Typography variant="body2" color="text.secondary">
              Copy the rows in Excel (with or without the header row) and paste them here. One row becomes one sample card.
            </Typography>
            <TextField multiline minRows={8} maxRows={16} fullWidth autoFocus value={text} onChange={(e) => setText(e.target.value)}
              placeholder={fields.slice(0, 4).map((f) => f.label).join("\t")} slotProps={{ htmlInput: { "aria-label": "Pasted rows", style: { fontFamily: "monospace", fontSize: 13 } } }} />
            <Typography variant="caption" color="text.secondary">
              {rows.length > 0 ? `${rows.length} row(s), ${columns} column(s) found.` : "Nothing pasted yet."}
            </Typography>
          </Stack>
        ) : (
          <Stack spacing={1.5}>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ justifyContent: "space-between", alignItems: { sm: "center" } }}>
              <Typography variant="body2" color="text.secondary">
                Choose what each pasted column is. Columns set to “Not imported” are ignored.
              </Typography>
              <FormControlLabel control={<Checkbox checked={hasHeader} onChange={(e) => toggleHeader(e.target.checked)} />} label="First row is a header" />
            </Stack>
            <Box sx={{ overflowX: "auto" }}>
              <Table size="small" sx={{ "& td, & th": { verticalAlign: "top", minWidth: 150 } }}>
                <TableHead>
                  <TableRow>
                    {Array.from({ length: columns }, (_, i) => (
                      <TableCell key={i}>
                        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 0.5, fontWeight: 400 }}>
                          Column {i + 1}{header?.[i] ? ` · ${header[i]}` : ""}
                        </Typography>
                        <TextField select fullWidth value={mapping[i] ?? ""} aria-label={`Column ${i + 1} maps to`}
                          onChange={(e) => setMapping((m) => m.map((x, j) => (j === i ? ((e.target.value || null) as FieldKey | null) : x === e.target.value ? null : x)))}
                          slotProps={{ select: { displayEmpty: true } }}>
                          <MenuItem value=""><em>Not imported</em></MenuItem>
                          {fields.map((f) => <MenuItem key={f.key} value={f.key}>{f.label}{f.required ? " *" : ""}</MenuItem>)}
                        </TextField>
                      </TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {dataRows.slice(0, 3).map((r, i) => (
                    <TableRow key={i}>
                      {Array.from({ length: columns }, (_, j) => <TableCell key={j} sx={{ color: mapping[j] ? undefined : "text.disabled" }}>{r[j]}</TableCell>)}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>

            <Typography variant="subtitle2">Preview ({cards.length} sample{cards.length === 1 ? "" : "s"})</Typography>
            {tooMany && <Alert severity="warning">Only {room} more sample(s) fit on this page; the rest of the rows are left out.</Alert>}
            {unmatched.length > 0 && (
              <Alert severity="warning">
                Not found in the lists: {unmatched.slice(0, 6).join(", ")}{unmatched.length > 6 ? ` and ${unmatched.length - 6} more` : ""}. These cards are flagged: choose the right one on the card.
              </Alert>
            )}
            {shownFields.length === 0 ? (
              <Alert severity="info">No column is mapped yet.</Alert>
            ) : (
              <Box sx={{ overflowX: "auto" }}>
                <Table size="small">
                  <TableHead>
                    <TableRow><TableCell>#</TableCell>{shownFields.map((f) => <TableCell key={f.key}>{f.label}</TableCell>)}</TableRow>
                  </TableHead>
                  <TableBody>
                    {cards.slice(0, MAX_PREVIEW).map((c, i) => {
                      const errors = validateCard(c);
                      return (
                        <TableRow key={c.key}>
                          <TableCell>{i + 1}</TableCell>
                          {shownFields.map((f) => {
                            const bad = errors[f.key];
                            const shown = f.key === "subject" ? (c.subjectId != null ? ctx.nameOf(c.subjectId, c.category) : c.subjectText) : f.kind === "month" ? formatMonth(c.values[f.key]) : c.values[f.key];
                            return (
                              <TableCell key={f.key} title={bad} sx={{ color: bad ? "error.main" : undefined, fontWeight: bad ? 600 : undefined }}>
                                {shown || (bad ? "missing" : "")}
                              </TableCell>
                            );
                          })}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </Box>
            )}
            {cards.length > MAX_PREVIEW && <Typography variant="caption" color="text.secondary">… and {cards.length - MAX_PREVIEW} more.</Typography>}
            {problems > 0 && <Typography variant="caption" color="error">{problems} sample(s) have missing or unreadable values; they are marked on their cards.</Typography>}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        {step === "map" && <Button onClick={() => setStep("paste")} sx={{ mr: "auto" }}>Back</Button>}
        <Button onClick={onClose}>Cancel</Button>
        {step === "paste"
          ? <Button variant="contained" disabled={rows.length === 0} onClick={next}>Map columns</Button>
          : <Button variant="contained" disabled={cards.length === 0 || shownFields.length === 0} onClick={() => onAdd(cards)}>Add {cards.length} sample{cards.length === 1 ? "" : "s"}</Button>}
      </DialogActions>
    </Dialog>
  );
}
