import { useCallback, useEffect, useState } from "react";
import {
  Alert, Button, Checkbox, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow, TableSortLabel,
} from "@mui/material";
import DownloadIcon from "@mui/icons-material/FileDownloadOutlined";
import PictureAsPdfIcon from "@mui/icons-material/PictureAsPdfOutlined";
import { api, download } from "../lib/api";
import type { Page, ResultFilter, ResultRow } from "../lib/types";
import { categoryShort, cleanFilter, describeFilter, fmtDateTime, periodRange, statusInfo } from "../lib/format";
import { buildCsv, downloadCsv } from "../lib/exportCsv";
import { exportPdf } from "../lib/exportPdf";
import { useAuth } from "../auth";
import { PageCard, PageHeader, StatusChip, useMasterData } from "../components/common";
import FilterPanel from "../components/FilterPanel";
import SampleDialog from "../components/SampleDialog";

const COLS: { key: string; header: string; sort?: string; get: (r: ResultRow) => string }[] = [
  { key: "sampleNo", header: "Sample ID", sort: "sampleNo", get: (r) => r.sampleNo },
  { key: "sampledAt", header: "Sampled", sort: "sampledAt", get: (r) => fmtDateTime(r.sampledAt) },
  { key: "category", header: "Category", sort: "category", get: (r) => categoryShort(r.category) },
  { key: "subject", header: "Item / Location", sort: "subject", get: (r) => (r.itemId ? r.subject : `${r.group} / ${r.subject}`) },
  { key: "batchLot", header: "Batch / Position", get: (r) => r.batchLot || r.samplingPosition },
  { key: "testCode", header: "Test", sort: "testCode", get: (r) => r.testCode },
  { key: "result", header: "Result", get: (r) => `${r.result} ${r.unit}`.trim() },
  { key: "limits", header: "Alert / Action / Spec", get: (r) => [r.alertLimit, r.actionLimit, r.specLimit].map((x) => x || "–").join(" / ") },
  { key: "status", header: "Flag", sort: "status", get: (r) => statusInfo(r.status).label },
  { key: "organismText", header: "Organism", get: (r) => r.organismText },
  { key: "analyst", header: "Analyst", sort: "analyst", get: (r) => r.analyst },
  { key: "reviewState", header: "Review", get: (r) => (r.reviewState === "Reviewed" ? `Reviewed (${r.reviewedBy})` : "Pending") },
];

export default function SearchPage() {
  const md = useMasterData();
  const { me, isSupervisor } = useAuth();
  const [period, setPeriod] = useState("90d");
  const [filter, setFilter] = useState<ResultFilter>(() => periodRange("90d"));
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [sort, setSort] = useState<{ by: string; desc: boolean }>({ by: "sampledAt", desc: true });
  const [data, setData] = useState<Page<ResultRow> | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api.post<Page<ResultRow>>("/api/results/search", { filter: cleanFilter(filter), page: page + 1, pageSize, sort: sort.by, desc: sort.desc })
      .then((d) => { setData(d); setError(""); })
      .catch((e) => setError(e.message));
  }, [filter, page, pageSize, sort]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const setF = (f: ResultFilter) => { setFilter(f); setPage(0); setSelected([]); };

  /** Up to 5,000 rows for CSV / PDF (Excel export has no limit). */
  const allRows = async () => (await api.post<{ rows: ResultRow[] }>("/api/reports/run", { filter: cleanFilter(filter) })).rows;

  const exportExcel = () =>
    download("/api/reports/export", { title: "Search results", definition: { filter: cleanFilter(filter) } }).catch((e) => setError(e.message));

  const exportCsv = async () => {
    const rows = await allRows();
    downloadCsv("search-results.csv", buildCsv([["MicroLIMS Lite search"], [describeFilter(filter)]], COLS.map((c) => c.header), rows.map((r) => COLS.map((c) => c.get(r)))));
  };

  const pdf = async () => {
    const rows = await allRows();
    exportPdf({
      title: "Search results", criteria: describeFilter(filter), generatedBy: me.displayName, flagKey: "status",
      columns: COLS.map((c) => ({ key: c.key, header: c.header })),
      rows: rows.map((r) => Object.fromEntries(COLS.map((c) => [c.key, c.get(r)]))),
    });
  };

  const review = async () => {
    try {
      await api.post("/api/results/review", { ids: selected });
      setSelected([]);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const pageIds = data?.items.filter((r) => r.reviewState === "Entered").map((r) => r.id) ?? [];

  return (
    <>
      <PageHeader title="Search" subtitle="Find any result. Click a row to see the sample, change history, or edit."
        actions={<>
          {isSupervisor && selected.length > 0 && <Button variant="contained" color="success" onClick={review}>Mark {selected.length} reviewed</Button>}
          <Button startIcon={<DownloadIcon />} disabled={!data || data.items.length === 0}  onClick={exportExcel}>Excel</Button>
          <Button startIcon={<DownloadIcon />} disabled={!data || data.items.length === 0}  onClick={exportCsv}>CSV</Button>
          <Button startIcon={<PictureAsPdfIcon />} disabled={!data || data.items.length === 0} onClick={pdf}>PDF</Button>
        </>} />
      <PageCard>
        <FilterPanel value={filter} onChange={setF} md={md} period={period} onPeriodChange={setPeriod} />
      </PageCard>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <Paper>
        <TableContainer sx={{ maxHeight: "calc(100vh - 330px)", "& td": { whiteSpace: "nowrap" } }}>
          <Table size="small" stickyHeader>
            <TableHead>
              <TableRow>
                {isSupervisor && (
                  <TableCell padding="checkbox">
                    <Checkbox size="small" checked={pageIds.length > 0 && pageIds.every((id) => selected.includes(id))}
                      onChange={(e) => setSelected(e.target.checked ? [...new Set([...selected, ...pageIds])] : selected.filter((id) => !pageIds.includes(id)))} />
                  </TableCell>
                )}
                {COLS.map((c) => (
                  <TableCell key={c.key}>
                    {c.sort ? (
                      <TableSortLabel active={sort.by === c.sort} direction={sort.by === c.sort && !sort.desc ? "asc" : "desc"}
                        onClick={() => setSort({ by: c.sort!, desc: sort.by === c.sort ? !sort.desc : true })}>{c.header}</TableSortLabel>
                    ) : c.header}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {data?.items.map((r) => (
                <TableRow key={r.id} hover sx={{ cursor: "pointer" }} onClick={() => setOpen(r.sampleId)}>
                  {isSupervisor && (
                    <TableCell padding="checkbox" onClick={(e) => e.stopPropagation()}>
                      {r.reviewState === "Entered" && (
                        <Checkbox size="small" checked={selected.includes(r.id)}
                          onChange={(e) => setSelected(e.target.checked ? [...selected, r.id] : selected.filter((x) => x !== r.id))} />
                      )}
                    </TableCell>
                  )}
                  {COLS.map((c) => <TableCell key={c.key}>{c.key === "status" ? <StatusChip status={r.status} /> : c.get(r)}</TableCell>)}
                </TableRow>
              ))}
              {data && data.items.length === 0 && (
                <TableRow><TableCell colSpan={COLS.length + 1} align="center" sx={{ py: 4, color: "text.secondary" }}>No results match these filters.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
        <TablePagination component="div" count={data?.total ?? 0} page={page} rowsPerPage={pageSize}
          onPageChange={(_, p) => setPage(p)} onRowsPerPageChange={(e) => { setPageSize(Number(e.target.value)); setPage(0); }}
          rowsPerPageOptions={[25, 50, 100, 200]} />
      </Paper>
      <SampleDialog sampleId={open} onClose={() => setOpen(null)} onChanged={load} />
    </>
  );
}
