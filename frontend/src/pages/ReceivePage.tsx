import { useEffect, useMemo, useState } from "react";
import { Link as RouterLink, useNavigate, useSearchParams } from "react-router-dom";
import {
  Alert, Autocomplete, Box, Breadcrumbs, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle,
  FormControlLabel, IconButton, InputAdornment, Link, Paper, Stack, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/DeleteOutlined";
import CopyIcon from "@mui/icons-material/ContentCopyOutlined";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import SearchIcon from "@mui/icons-material/Search";
import ContentPasteIcon from "@mui/icons-material/ContentPasteOutlined";
import { api } from "../lib/api";
import type { ApplicableTest, Category, Checklist, LocationGroup } from "../lib/types";
import { WORK_AREAS, isoDateTime, usesItem } from "../lib/format";
import {
  type CardErrors, type FieldDef, type ReceiveCard, type ValueKey, cardDetail, cardFields, cardSummary, chosenLocationNames, duplicateCard,
  isCardPristine, nextCard, parseServerError, storageText, subjectNoun, toReceiveRow, validateCard, visibleErrors,
} from "../lib/receiveCards";
import { type MasterData, useLookups, useMasterData } from "../components/common";
import MonthField from "../components/MonthField";
import PasteRowsDialog from "../components/PasteRowsDialog";
import { PrepareDialog } from "../components/PrepareChecklist";

interface Created { id: number; sampleNo: string; subject: string; tests: string[]; status: string; locations: string[] }
interface Option { id: number; name: string; code: string; category: Category; supplier?: string; unit?: string }

const TYPE_TABS: { key: string; label: string }[] = [
  { key: "products", label: "Finished products" },
  { key: "materials", label: "Raw & packaging" },
  { key: "water", label: "Water" },
  { key: "em", label: "Environmental" },
  { key: "ac", label: "After cleaning" },
];

const LOCATION_WORDS: Partial<Record<Category, { label: string; choose: string; noun: string }>> = {
  Water: { label: "Points", choose: "Choose points", noun: "points" },
  EnvironmentalMonitoring: { label: "Rooms", choose: "Choose rooms", noun: "rooms" },
  AfterCleaning: { label: "Parts", choose: "Choose parts", noun: "parts" },
};

const MAX_CARDS = 200;
const nowText = () => isoDateTime(new Date());

/** Full-page "Receive samples": one card per sample, fields following the sample type. */
export default function ReceivePage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const area = WORK_AREAS.find((a) => a.key === params.get("type")) ?? WORK_AREAS[0];
  const md = useMasterData();
  const lookups = useLookups();
  const [cards, setCards] = useState<ReceiveCard[]>(() => [nextCard(undefined, area.categories[0], nowText())]);
  const [groups, setGroups] = useState<LocationGroup[]>([]);
  const [testsByItem, setTestsByItem] = useState<Record<number, ApplicableTest[]>>({});
  const [checklists, setChecklists] = useState<Record<number, Checklist>>({});
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [prepFor, setPrepFor] = useState<string | null>(null);
  const [testsFor, setTestsFor] = useState<string | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ title: string; body: string; label: string; run: () => void } | null>(null);

  const isItemArea = usesItem(area.categories[0]);

  // Cards always follow the type in the address (also after the back button).
  useEffect(() => {
    setCards((cs) => (cs.every((c) => area.categories.includes(c.category)) ? cs : [nextCard(undefined, area.categories[0], nowText())]));
    setSubmitted(false); setError(""); setWarning("");
  }, [area]);

  useEffect(() => {
    if (isItemArea) return;
    setGroups([]);
    api.get<LocationGroup[]>(`/api/groups?category=${area.categories[0]}`).then(setGroups);
  }, [area, isItemArea]);

  // Tests configured for each chosen item.
  useEffect(() => {
    const missing = [...new Set(cards.filter((c) => usesItem(c.category)).map((c) => c.subjectId).filter((id): id is number => id != null && !(id in testsByItem)))];
    missing.forEach((id) => api.get<ApplicableTest[]>(`/api/entry-template?itemId=${id}`).then((t) => setTestsByItem((x) => ({ ...x, [id]: t }))));
  }, [cards, testsByItem]);

  // Names of the chosen points / rooms / parts.
  useEffect(() => {
    const missing = [...new Set(cards.filter((c) => !usesItem(c.category) && c.prep && c.subjectId != null).map((c) => c.subjectId!).filter((id) => !(id in checklists)))];
    missing.forEach((id) => api.get<Checklist>(`/api/groups/${id}/checklist`).then((cl) => setChecklists((x) => ({ ...x, [id]: cl }))));
  }, [cards, checklists]);

  const optionsFor = useMemo(() => (category: Category): Option[] =>
    usesItem(category)
      ? md.items.filter((i) => i.category === category && i.isActive).map((i) => ({ id: i.id, name: i.name, code: i.code, category, supplier: i.supplier, unit: i.minSampleQuantityUnit }))
      : groups.filter((g) => g.isActive).map((g) => ({ id: g.id, name: g.name, code: g.code ?? "", category })),
  [md.items, groups]);

  const matchSubject = useMemo(() => (text: string) => {
    const t = text.trim().toLowerCase();
    for (const cat of area.categories)
      for (const o of optionsFor(cat))
        if ([o.name, o.code, `${o.name} (${o.code})`, `${o.code} / ${o.name}`, `${o.code} · ${o.name}`].some((x) => x && x.toLowerCase() === t)) return { id: o.id, category: cat };
    return null;
  }, [area, optionsFor]);

  const nameOf = (id: number | null, category: Category) => optionsFor(category).find((o) => o.id === id)?.name ?? "";

  const patch = (key: string, p: Partial<ReceiveCard> | ((c: ReceiveCard) => Partial<ReceiveCard>)) =>
    setCards((cs) => cs.map((c) => (c.key === key ? { ...c, serverError: "", ...(typeof p === "function" ? p(c) : p) } : c)));
  const setValue = (key: string, field: ValueKey, value: string) => patch(key, (c) => ({ values: { ...c.values, [field]: value } }));
  const touch = (key: string, field: string) => patch(key, (c) => (c.touched[field] ? {} : { touched: { ...c.touched, [field]: true } }));

  const allErrors = cards.map((c) => {
    const e = validateCard(c);
    // An item without configured tests cannot be received unless tests are chosen on the card.
    const list = c.subjectId != null && !c.testDefIds ? testsByItem[c.subjectId] : undefined;
    if (usesItem(c.category) && !e.subject && list && list.length === 0) e.subject = "No tests are set up for this item. Add them in Setup, or choose tests with Edit tests.";
    return e;
  });
  const ready = allErrors.filter((e) => Object.keys(e).length === 0).length;
  const dirty = cards.length > 1 || cards.some((c) => !isCardPristine(c));

  const cardTests = (c: ReceiveCard): { tests: { id: number; code: string }[]; custom: boolean } | null => {
    if (c.testDefIds) return { tests: md.tests.filter((t) => c.testDefIds!.includes(t.id)).map((t) => ({ id: t.id, code: t.code })), custom: true };
    const list = c.subjectId != null ? testsByItem[c.subjectId] : undefined;
    if (!list) return null;
    const seen = new Map<number, string>();
    list.forEach((t) => seen.set(t.testDefId, t.code));
    return { tests: [...seen].map(([id, code]) => ({ id, code })), custom: false };
  };
  const locationNames = (c: ReceiveCard): string[] => {
    const cl = c.subjectId != null ? checklists[c.subjectId] : undefined;
    return c.prep && cl ? chosenLocationNames(cl, c.prep.limitConfigIds) : [];
  };

  const addCard = () => setCards((cs) => (cs.length >= MAX_CARDS ? cs : [...cs.map((c) => ({ ...c, expanded: false })), nextCard(cs[cs.length - 1], area.categories[0], nowText())]));
  const scrollTo = (key: string) => setTimeout(() => document.getElementById(`card-${key}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);

  const switchType = (key: string) => {
    if (key === area.key) return;
    const go = () => { setParams({ type: key }, { replace: true }); };
    if (dirty) setConfirm({ title: "Switch sample type?", body: "Switching the type changes the fields on every card. The cards you have filled in will be cleared.", label: "Switch and clear", run: go });
    else go();
  };

  const cancel = () => {
    const leave = () => navigate(`/workspace/${area.key}`);
    if (dirty) setConfirm({ title: "Discard these samples?", body: "Nothing has been received yet. The cards you filled in will be lost.", label: "Discard", run: leave });
    else leave();
  };

  const submit = async () => {
    setError(""); setWarning(""); setSubmitted(true);
    const invalid = cards.filter((_, i) => Object.keys(allErrors[i]).length > 0);
    if (invalid.length > 0) {
      setCards((cs) => cs.map((c, i) => (Object.keys(allErrors[i]).length > 0 ? { ...c, expanded: true } : c)));
      setError(`${invalid.length} sample(s) need attention before they can be received. Check the cards marked in red.`);
      scrollTo(invalid[0].key);
      return;
    }
    setBusy(true);
    const received: Created[] = [];
    const done = new Set<string>();
    let failure: { key?: string; message: string } | null = null;
    for (const category of area.categories) {
      const group = cards.filter((c) => c.category === category);
      if (group.length === 0) continue;
      try {
        const created = await api.post<Created[]>("/api/samples/receive", { category, rows: group.map(toReceiveRow) });
        received.push(...created);
        group.forEach((c) => done.add(c.key));
      } catch (e) {
        const { row, text } = parseServerError((e as Error).message);
        const target = row != null ? group[row - 1] : group.length === 1 ? group[0] : undefined;
        failure = { key: target?.key, message: text };
        break;
      }
    }
    setBusy(false);
    if (!failure) {
      const toPrepare = received.filter((c) => c.status === "NeedsPreparation").length;
      const notice = `Received ${received.length} sample(s): ${received.map((c) => c.sampleNo).join(", ")}. ` +
        (toPrepare === 0 ? "Their tests are waiting for results."
          : toPrepare === received.length ? "Choose their tests with Prepare in the Sample register."
          : `${toPrepare} still need preparation in the Sample register; the rest are waiting for results.`);
      navigate(`/workspace/${area.key}`, { state: { notice } });
      return;
    }
    const remaining = cards.filter((c) => !done.has(c.key));
    const failedIndex = remaining.findIndex((c) => c.key === failure!.key);
    setCards(remaining.map((c) => (c.key === failure!.key ? { ...c, expanded: true, serverError: failure!.message } : c)));
    if (failedIndex >= 0) scrollTo(failure.key!);
    setError(failedIndex >= 0 ? `Sample ${failedIndex + 1}: ${failure.message}` : failure.message);
    if (received.length > 0)
      setWarning(`${received.length} sample(s) were already received and removed from this page: ${received.map((c) => c.sampleNo).join(", ")}. Fix the cards below and receive the rest.`);
  };

  const pasteCtx = useMemo(() => ({ category: area.categories[0], matchSubject, nameOf: (id: number, c: Category) => nameOf(id, c), now: nowText() }), [area, matchSubject, optionsFor]); // eslint-disable-line react-hooks/exhaustive-deps

  const addPasted = (pasted: ReceiveCard[]) => {
    setCards((cs) => {
      const base = cs.length === 1 && isCardPristine(cs[0]) ? [] : cs.map((c) => ({ ...c, expanded: false }));
      return [...base, ...pasted].slice(0, MAX_CARDS);
    });
    setSubmitted(false);
    setPasteOpen(false);
  };

  const openPaste = () => setPasteOpen(true);
  const prepCard = cards.find((c) => c.key === prepFor);
  const testsCard = cards.find((c) => c.key === testsFor);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", minHeight: { xs: "calc(100vh - 48px - 24px)", md: "calc(100vh - 48px - 48px)" } }}>
      <Box sx={{ flex: 1 }}>
      <Breadcrumbs sx={{ mb: 1, fontSize: 13 }}>
        <Link component={RouterLink} to={`/workspace/${area.key}`} underline="hover" color="text.secondary">Workspace</Link>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>Receive samples</Typography>
      </Breadcrumbs>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ mb: 2, justifyContent: "space-between", alignItems: { sm: "flex-start" } }}>
        <Box>
          <Typography variant="h5" component="h1">Receive samples</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 640 }}>
            One card per sample. Fields follow the sample type, and each sample gets the tests set up for its item, ready for results.
          </Typography>
        </Box>
        <Button variant="outlined" color="inherit" startIcon={<ContentPasteIcon />} onClick={openPaste} sx={{ borderColor: "divider", flexShrink: 0 }}>Paste rows from Excel</Button>
      </Stack>

      <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ mb: 2, alignItems: { md: "center" } }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", minWidth: 0 }}>
          <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0 }}>Sample type</Typography>
          <Paper sx={{ p: 0.5, overflowX: "auto" }}>
            <ToggleButtonGroup exclusive size="small" value={area.key} onChange={(_, v) => v && switchType(v)} aria-label="Sample type"
              sx={{ "& .MuiToggleButton-root": { border: 0, borderRadius: "6px !important", px: 1.75, whiteSpace: "nowrap", color: "text.secondary", fontWeight: 600 },
                "& .MuiToggleButton-root.Mui-selected, & .MuiToggleButton-root.Mui-selected:hover": { bgcolor: "primary.main", color: "#fff" } }}>
              {TYPE_TABS.map((t) => <ToggleButton key={t.key} value={t.key}>{t.label}</ToggleButton>)}
            </ToggleButtonGroup>
          </Paper>
        </Stack>
        <Typography variant="caption" color="text.secondary" sx={{ flex: 1, textAlign: { md: "right" } }}>Switching the type changes the fields on every card</Typography>
      </Stack>

      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError("")}>{error}</Alert>}
      {warning && <Alert severity="warning" sx={{ mb: 2 }} onClose={() => setWarning("")}>{warning}</Alert>}

      <Stack spacing={1.5}>
        {cards.map((c, i) => (
          <SampleCard key={c.key} card={c} index={i} count={cards.length} fields={cardFields(c.category)} options={optionsFor(c.category)}
            multiCategory={area.categories.length > 1} lookups={lookups} md={md}
            errors={visibleErrors(c, allErrors[i], submitted)} errorCount={Object.keys(visibleErrors(c, allErrors[i], submitted)).length}
            subjectName={nameOf(c.subjectId, c.category)} tests={usesItem(c.category) ? cardTests(c) : null}
            locationNames={locationNames(c)}
            onChange={(f, v) => setValue(c.key, f, v)} onTouch={(f) => touch(c.key, f)}
            onSubject={(o) => patch(c.key, (cur) => ({
              subjectId: o?.id ?? null, subjectText: "", testDefIds: null, touched: { ...cur.touched, subject: true },
              prep: o?.id === cur.subjectId ? cur.prep : null,
              values: o?.supplier && !cur.values.supplier ? { ...cur.values, supplier: o.supplier } : cur.values,
            }))}
            onCategory={(cat) => patch(c.key, (cur) => ({ category: cat, subjectId: null, subjectText: "", testDefIds: null, touched: { ...cur.touched, subject: false } }))}
            onToggle={() => patch(c.key, (cur) => ({ expanded: !cur.expanded }))}
            onDuplicate={() => {
              const copy = duplicateCard(c);
              setCards((cs) => [...cs.slice(0, i).map((x) => ({ ...x, expanded: false })), { ...cs[i], expanded: false }, copy, ...cs.slice(i + 1).map((x) => ({ ...x, expanded: false }))].slice(0, MAX_CARDS));
              scrollTo(copy.key);
            }}
            onDelete={() => setCards((cs) => (cs.length > 1 ? cs.filter((x) => x.key !== c.key) : cs))}
            onEditTests={() => setTestsFor(c.key)} onChoosePoints={() => setPrepFor(c.key)} />
        ))}
      </Stack>

      <Button fullWidth onClick={addCard} startIcon={<AddIcon />} disabled={cards.length >= MAX_CARDS}
        sx={{ mt: 1.5, py: 1.75, border: "1.5px dashed", borderColor: "divider", color: "primary.main", bgcolor: "rgba(255,255,255,.6)" }}>
        Add sample
      </Button>
      <Typography variant="body2" color="text.secondary" sx={{ textAlign: "center", mt: 1.5, mb: 3 }}>
        or <Link component="button" type="button" underline="hover" onClick={openPaste} sx={{ verticalAlign: "baseline", fontWeight: 600 }}>paste a block of rows from Excel</Link> and map the columns once
      </Typography>

      </Box>

      <Paper square sx={{ position: "sticky", bottom: 0, zIndex: 5, mx: { xs: -1.5, md: -3 }, mb: { xs: -1.5, md: -3 }, px: { xs: 1.5, md: 3 }, py: 1.5, borderWidth: "1px 0 0" }}>
        <Stack direction={{ xs: "column", md: "row" }} spacing={{ xs: 1, md: 2 }} sx={{ alignItems: { md: "center" } }}>
          <Typography sx={{ fontWeight: 700 }}>{ready} {ready === 1 ? "sample" : "samples"} ready</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ flex: 1, display: { xs: "none", md: "block" } }}>
            Required fields are checked when you leave a field, not while you type
          </Typography>
          <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
            <Button onClick={cancel} disabled={busy}>Cancel</Button>
            <Button variant="contained" size="large" onClick={submit} disabled={busy || cards.length === 0}>
              {busy ? "Receiving…" : `Receive ${cards.length} ${cards.length === 1 ? "sample" : "samples"}`}
            </Button>
          </Stack>
        </Stack>
      </Paper>

      <PasteRowsDialog open={pasteOpen} category={area.categories[0]} ctx={pasteCtx} room={MAX_CARDS - cards.length} onClose={() => setPasteOpen(false)} onAdd={addPasted} />

      {prepCard && prepCard.subjectId != null && (
        <PrepareDialog open title={`${LOCATION_WORDS[prepCard.category]?.label} for sample ${cards.indexOf(prepCard) + 1} · ${nameOf(prepCard.subjectId, prepCard.category)}`}
          groupId={prepCard.subjectId} category={prepCard.category} initial={prepCard.prep ?? undefined} saveLabel={`Use these ${LOCATION_WORDS[prepCard.category]?.noun}`}
          onClose={() => setPrepFor(null)}
          onSave={(p) => { patch(prepCard.key, { prep: p.limitConfigIds.length > 0 ? p : null }); setPrepFor(null); }} />
      )}
      {testsCard && (
        <EditTestsDialog tests={md.tests.filter((t) => t.isActive)} configured={(testsByItem[testsCard.subjectId ?? -1] ?? []).map((t) => t.testDefId)}
          chosen={testsCard.testDefIds} title={`Tests for sample ${cards.indexOf(testsCard) + 1} · ${nameOf(testsCard.subjectId, testsCard.category)}`}
          onClose={() => setTestsFor(null)} onSave={(ids) => { patch(testsCard.key, { testDefIds: ids }); setTestsFor(null); }} />
      )}
      <Dialog open={!!confirm} onClose={() => setConfirm(null)}>
        <DialogTitle>{confirm?.title}</DialogTitle>
        <DialogContent><DialogContentText>{confirm?.body}</DialogContentText></DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm(null)}>Keep editing</Button>
          <Button variant="contained" color="primary" onClick={() => { const run = confirm?.run; setConfirm(null); run?.(); }}>{confirm?.label}</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

// ------------------------------------------------------------------ one card

function SampleCard({
  card, index, count, fields, options, multiCategory, lookups, errors, errorCount, subjectName, tests, locationNames,
  onChange, onTouch, onSubject, onCategory, onToggle, onDuplicate, onDelete, onEditTests, onChoosePoints,
}: {
  card: ReceiveCard; index: number; count: number; fields: FieldDef[]; options: Option[]; multiCategory: boolean; lookups: Record<string, string[]>; md: MasterData;
  errors: CardErrors; errorCount: number; subjectName: string; tests: { tests: { id: number; code: string }[]; custom: boolean } | null; locationNames: string[];
  onChange: (f: ValueKey, v: string) => void; onTouch: (f: string) => void; onSubject: (o: Option | null) => void; onCategory: (c: Category) => void;
  onToggle: () => void; onDuplicate: () => void; onDelete: () => void; onEditTests: () => void; onChoosePoints: () => void;
}) {
  const item = usesItem(card.category);
  const selected = options.find((o) => o.id === card.subjectId) ?? null;
  const summary = cardSummary(card, { subjectName, testCount: tests ? tests.tests.length : null, locationCount: locationNames.length });
  const name = subjectName || card.subjectText || `New ${subjectNoun(card.category)}`;

  const badge = (
    <Box sx={{ width: 26, height: 26, borderRadius: "50%", bgcolor: "rgba(92,20,119,.1)", color: "primary.main", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 700, flexShrink: 0 }}>
      {index + 1}
    </Box>
  );
  const errorChip = errorCount > 0 && <Chip size="small" color="error" label={`${errorCount} ${errorCount === 1 ? "error" : "errors"}`} sx={{ fontWeight: 600 }} />;
  const sx = { p: 2, borderColor: errorCount > 0 ? "error.main" : undefined };

  if (!card.expanded)
    return (
      <Paper id={`card-${card.key}`} sx={{ ...sx, py: 1.25, scrollMarginTop: 80 }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
          {badge}
          <Typography noWrap sx={{ flex: 1, minWidth: 0, fontWeight: 600, "& span": { fontWeight: 400, color: "text.secondary" } }} title={summary}>
            {summary.split(" · ")[0]}<span>{summary.includes(" · ") ? ` · ${summary.split(" · ").slice(1).join(" · ")}` : ""}</span>
          </Typography>
          {errorChip}
          <Button size="small" variant="outlined" color="inherit" onClick={onToggle} sx={{ borderColor: "divider" }}>Edit</Button>
          <Tooltip title="Delete sample"><span><IconButton size="small" aria-label={`Delete sample ${index + 1}`} disabled={count === 1} onClick={onDelete}><DeleteIcon fontSize="small" /></IconButton></span></Tooltip>
          <Tooltip title="Expand"><IconButton size="small" aria-label={`Expand sample ${index + 1}`} onClick={onToggle}><ExpandMoreIcon /></IconButton></Tooltip>
        </Stack>
      </Paper>
    );

  const renderField = (f: FieldDef) => {
    const err = f.key === "subject" ? errors.subject : errors[f.key];
    const label = f.key === "subject" && multiCategory ? (card.category === "RawMaterial" ? "Raw material" : "Packaging material") : f.label;
    const labelId = `${card.key}-${f.key}`;
    const shell = (control: React.ReactNode) => (
      <Box key={f.key} sx={{ gridColumn: { md: f.span && f.span > 1 ? `span ${f.span}` : undefined }, minWidth: 0 }}>
        <Typography component="label" htmlFor={labelId} variant="caption" sx={{ display: "block", fontWeight: 600, mb: 0.5, color: "text.secondary" }}>
          {label}{f.required && <Box component="span" sx={{ color: "error.main", ml: 0.5 }}>*</Box>}
        </Typography>
        {control}
      </Box>
    );
    const common = { id: labelId, fullWidth: true, error: !!err, helperText: err };
    const { id: _id, ...acCommon } = common; // Autocomplete passes its own id to the input (set on the Autocomplete itself)

    if (f.kind === "subject")
      return shell(
        <Autocomplete id={labelId} size="small" options={options} value={selected} getOptionLabel={(o) => o.name} isOptionEqualToValue={(a, b) => a.id === b.id}
          onChange={(_, v) => onSubject(v)} onBlur={() => onTouch("subject")} noOptionsText={`No ${subjectNoun(card.category)} found`}
          renderOption={({ key, ...p }, o) => (
            <li key={key} {...p}><Stack direction="row" spacing={1} sx={{ alignItems: "center", width: "100%" }}><span style={{ flex: 1 }}>{o.name}</span>{o.code && <Chip size="small" label={o.code} />}</Stack></li>
          )}
          renderInput={(p) => (
            <TextField {...p} {...acCommon} placeholder={card.subjectText && !selected ? card.subjectText : `Search ${subjectNoun(card.category)}…`}
              slotProps={{
                ...p.slotProps,
                htmlInput: { ...p.slotProps.htmlInput, "aria-label": label },
                input: {
                  ...p.slotProps.input,
                  startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment>,
                  endAdornment: <>{selected?.code && <Chip size="small" label={selected.code} sx={{ mr: 0.5 }} />}{p.slotProps.input.endAdornment}</>,
                },
              }} />
          )} />,
      );
    if (f.kind === "lookup")
      return shell(
        <Autocomplete id={labelId} freeSolo size="small" options={lookups[f.list ?? ""] ?? []} inputValue={card.values[f.key as ValueKey]}
          onInputChange={(_, v) => onChange(f.key as ValueKey, v)} onBlur={() => onTouch(f.key)}
          renderInput={(p) => <TextField {...p} {...acCommon} slotProps={{ ...p.slotProps, htmlInput: { ...p.slotProps.htmlInput, "aria-label": label } }} />} />,
      );
    if (f.kind === "month")
      return shell(<MonthField ariaLabel={label} value={card.values[f.key as ValueKey]} onChange={(v) => onChange(f.key as ValueKey, v)} onBlur={() => onTouch(f.key)} error={!!err} helperText={err} />);
    if (f.kind === "datetime")
      return shell(
        <TextField {...common} type="datetime-local" value={card.values.sampledAt} onChange={(e) => onChange("sampledAt", e.target.value)} onBlur={() => onTouch(f.key)}
          slotProps={{ htmlInput: { "aria-label": label }, input: { endAdornment: <InputAdornment position="end"><Button size="small" sx={{ minWidth: 0, py: 0, bgcolor: "rgba(92,20,119,.08)" }} onClick={() => { onChange("sampledAt", nowText()); onTouch(f.key); }}>Now</Button></InputAdornment> } }} />,
      );
    if (f.kind === "date")
      return shell(<TextField {...common} type="date" value={card.values[f.key as ValueKey]} onChange={(e) => onChange(f.key as ValueKey, e.target.value)} onBlur={() => onTouch(f.key)} slotProps={{ htmlInput: { "aria-label": label } }} />);
    if (f.kind === "volume")
      return shell(
        <TextField {...common} type="number" value={card.values.volume} onChange={(e) => onChange("volume", e.target.value)} onBlur={() => onTouch(f.key)}
          slotProps={{ htmlInput: { "aria-label": label, min: 0, step: "any" }, input: { endAdornment: <InputAdornment position="end">mL</InputAdornment> } }} />,
      );
    const unit = f.key === "quantity" ? selected?.unit : "";
    return shell(
      <TextField {...common} value={card.values[f.key as ValueKey]} onChange={(e) => onChange(f.key as ValueKey, e.target.value)} onBlur={() => onTouch(f.key)}
        slotProps={{ htmlInput: { "aria-label": label }, input: unit ? { endAdornment: <InputAdornment position="end">{unit}</InputAdornment> } : undefined }} />,
    );
  };

  const words = LOCATION_WORDS[card.category];
  return (
    <Paper id={`card-${card.key}`} sx={{ ...sx, scrollMarginTop: 80 }}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", mb: 2 }}>
        {badge}
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography component="span" sx={{ fontWeight: 700 }}>{name}</Typography>
          {cardDetail(card) && <Typography component="span" variant="body2" color="text.secondary" sx={{ ml: 1.5 }}>{cardDetail(card)}</Typography>}
        </Box>
        {errorChip}
        <Button size="small" variant="outlined" color="inherit" startIcon={<CopyIcon fontSize="small" />} onClick={onDuplicate} sx={{ borderColor: "divider" }}>Duplicate</Button>
        <Tooltip title="Delete sample"><span><IconButton size="small" aria-label={`Delete sample ${index + 1}`} disabled={count === 1} onClick={onDelete}><DeleteIcon fontSize="small" /></IconButton></span></Tooltip>
        <Tooltip title="Collapse"><IconButton size="small" aria-label={`Collapse sample ${index + 1}`} onClick={onToggle}><ExpandLessIcon /></IconButton></Tooltip>
      </Stack>

      {card.serverError && <Alert severity="error" sx={{ mb: 2 }}>{card.serverError}</Alert>}
      {multiCategory && (
        <ToggleButtonGroup exclusive size="small" color="primary" value={card.category} sx={{ mb: 2 }} aria-label="Material type"
          onChange={(_, v: Category | null) => v && v !== card.category && onCategory(v)}>
          <ToggleButton value="RawMaterial">Raw material</ToggleButton>
          <ToggleButton value="PackagingMaterial">Packaging material</ToggleButton>
        </ToggleButtonGroup>
      )}
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", md: "repeat(4, minmax(0, 1fr))" }, alignItems: "start" }}>
        {fields.map(renderField)}
      </Box>

      <Stack direction="row" spacing={1} useFlexGap sx={{ mt: 2, pt: 1.5, borderTop: "1px dashed", borderColor: "divider", alignItems: "center", flexWrap: "wrap" }}>
        {item ? (
          <>
            <Typography variant="body2" color="text.secondary">Tests</Typography>
            {!card.subjectId ? <Typography variant="body2" color="text.secondary">Choose a {subjectNoun(card.category)} to see its tests.</Typography>
              : !tests ? <Typography variant="body2" color="text.secondary">…</Typography>
              : tests.tests.length === 0 ? <Typography variant="body2" color="error">No tests set up. Add them in Setup or use Edit tests.</Typography>
              : <>
                  {tests.tests.map((t) => <Chip key={t.id} size="small" variant="outlined" label={t.code} />)}
                  <Typography variant="caption" color="text.secondary">{tests.custom ? "chosen for this sample" : `applied from item ${selected?.code || subjectName}`}</Typography>
                </>}
            <Box sx={{ flex: 1 }} />
            <Button size="small" disabled={!card.subjectId} onClick={onEditTests}>Edit tests</Button>
          </>
        ) : (
          <>
            {locationNames.length > 0 && <Typography variant="body2" color="text.secondary">{words?.label}</Typography>}
            {locationNames.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                {words?.label} not chosen yet — the sample will wait as Needs preparation
              </Typography>
            ) : (
              <>
                {locationNames.slice(0, 8).map((n) => <Chip key={n} size="small" variant="outlined" label={n} />)}
                {locationNames.length > 8 && <Chip size="small" label={`+${locationNames.length - 8} more`} />}
                {card.category === "Water" && storageText(card.prep) && <Typography variant="body2" color="text.secondary">· storage: {storageText(card.prep)}</Typography>}
              </>
            )}
            <Box sx={{ flex: 1 }} />
            <Tooltip title={card.subjectId ? "" : `Choose a ${subjectNoun(card.category)} first`}>
              <span><Button size="small" disabled={!card.subjectId} onClick={onChoosePoints}>{locationNames.length > 0 ? `Change ${words?.noun}` : words?.choose}</Button></span>
            </Tooltip>
          </>
        )}
      </Stack>
    </Paper>
  );
}

// ------------------------------------------------------------------ edit tests

function EditTestsDialog({ tests, configured, chosen, title, onClose, onSave }: {
  tests: { id: number; code: string; name: string }[]; configured: number[]; chosen: number[] | null; title: string;
  onClose: () => void; onSave: (ids: number[] | null) => void;
}) {
  const [ids, setIds] = useState<Set<number>>(new Set(chosen ?? configured));
  const toggle = (id: number) => setIds((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const same = ids.size === new Set(configured).size && configured.every((id) => ids.has(id));
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          The item’s configured tests are ticked. Change them for this sample only.
        </Typography>
        <Box sx={{ columnWidth: 240 }}>
          {tests.map((t) => (
            <FormControlLabel key={t.id} sx={{ display: "flex", breakInside: "avoid" }} control={<Checkbox size="small" checked={ids.has(t.id)} onChange={() => toggle(t.id)} />}
              label={<span>{t.code}{t.name !== t.code ? <Typography component="span" variant="caption" color="text.secondary"> · {t.name}</Typography> : null}</span>} />
          ))}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={() => setIds(new Set(configured))} sx={{ mr: "auto" }}>Reset to item tests</Button>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={ids.size === 0} onClick={() => onSave(same ? null : [...ids])}>Use these tests</Button>
      </DialogActions>
    </Dialog>
  );
}
