import { useEffect, useRef, useState } from "react";
import { Box, Alert, Button, Table, TableBody, TableCell, TableHead, TableRow } from "@mui/material";
import ImageIcon from "@mui/icons-material/ImageOutlined";
import DownloadIcon from "@mui/icons-material/FileDownloadOutlined";
import PictureAsPdfIcon from "@mui/icons-material/PictureAsPdfOutlined";
import { api, download } from "../lib/api";
import type { ResultFilter, TrendSeries } from "../lib/types";
import { cleanFilter, describeFilter, fmtDateTime, periodRange, statusInfo } from "../lib/format";
import { captureChartsAsPng } from "../lib/chartExport";
import { exportPdf } from "../lib/exportPdf";
import { useAuth } from "../auth";
import { PageCard, PageHeader, useMasterData } from "../components/common";
import FilterPanel from "../components/FilterPanel";
import TrendChart from "../components/TrendChart";

const fmt = (v: number | null) => (v == null ? "–" : String(v));

export default function TrendsPage() {
  const md = useMasterData();
  const { me } = useAuth();
  const [period, setPeriod] = useState("year");
  const [filter, setFilter] = useState<ResultFilter>(() => ({ category: "EnvironmentalMonitoring", ...periodRange("year") }));
  const [series, setSeries] = useState<TrendSeries[] | null>(null);
  const [error, setError] = useState("");
  const chartRef = useRef<HTMLDivElement>(null);

  // Default to the first count test once tests load.
  useEffect(() => {
    if (!filter.testDefId && md.tests.length) {
      const preferred = filter.category === "Water" ? "TAMC-Water" : filter.category === "AfterCleaning" ? "After cleaning TAMC" : filter.category === "EnvironmentalMonitoring" ? "TAMC Passive air sample" : "TAMC";
      const t = md.tests.find((x) => x.code === preferred) ?? md.tests.find((x) => x.kind === "Count");
      if (t) setFilter((f) => ({ ...f, testDefId: t.id }));
    }
  }, [md.tests, filter.testDefId, filter.category]);

  useEffect(() => {
    if (!filter.testDefId) return setSeries(null);
    api.post<TrendSeries[]>("/api/trends", cleanFilter(filter)).then((s) => { setSeries(s); setError(""); }).catch((e) => setError(e.message));
  }, [filter]);

  const testName = md.tests.find((t) => t.id === filter.testDefId)?.code;
  const title = `Trend · ${testName ?? ""}`;

  const png = async () => {
    try {
      const url = await captureChartsAsPng(chartRef.current!);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${title}.png`;
      a.click();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const dataRows = (series ?? []).flatMap((s) => s.points.map((p) => ({
    series: s.label, sampleNo: p.sampleNo, date: p.date, position: p.position, result: p.raw, value: p.value,
    alert: s.alert, action: s.action, spec: s.spec, flag: statusInfo(p.status).label,
  })));

  const excel = () => download("/api/export/xlsx", {
    title, subtitle: describeFilter(filter, { test: testName }),
    columns: [
      { key: "series", header: "Item / Location" }, { key: "sampleNo", header: "Sample ID" }, { key: "date", header: "Sampled" },
      { key: "position", header: "Position" }, { key: "result", header: "Result" }, { key: "value", header: "Plotted value" },
      { key: "alert", header: "Alert" }, { key: "action", header: "Action" }, { key: "spec", header: "Spec" }, { key: "flag", header: "Flag" },
    ],
    rows: dataRows,
  }).catch((e) => setError(e.message));

  const pdf = async () => {
    let chartPng: string | undefined;
    try { chartPng = await captureChartsAsPng(chartRef.current!); } catch { /* no chart */ }
    exportPdf({
      title, criteria: describeFilter(filter, { test: testName }), generatedBy: me.displayName, chartPng,
      columns: [
        { key: "label", header: "Item / Location" }, { key: "n", header: "Results" }, { key: "mean", header: "Mean" }, { key: "max", header: "Max" },
        { key: "alert", header: "Alert / Action / Spec" }, { key: "exc", header: "Excursions" }, { key: "pa", header: "% over alert" }, { key: "pac", header: "% over action" },
      ],
      rows: (series ?? []).map((s) => ({
        label: s.label, n: s.stats.n, mean: fmt(s.stats.mean), max: fmt(s.stats.max),
        alert: [s.alert, s.action, s.spec].map((x) => x || "–").join(" / "), exc: s.stats.excursions,
        pa: `${s.stats.pctOverAlert}%`, pac: `${s.stats.pctOverAction}%`,
      })),
    });
  };

  return (
    <>
      <PageHeader title="Trends" subtitle="Results over time with alert / action / spec lines. Leave locations empty to show every one."
        actions={<>
          <Button startIcon={<ImageIcon />} onClick={png} disabled={!series?.length}>PNG</Button>
          <Button startIcon={<DownloadIcon />} onClick={excel} disabled={!series?.length}>Excel</Button>
          <Button startIcon={<PictureAsPdfIcon />} onClick={pdf} disabled={!series?.length}>PDF</Button>
        </>} />
      <PageCard>
        <FilterPanel mode="trend" value={filter} md={md} period={period} onPeriodChange={setPeriod}
          onChange={(f) => setFilter(f.category !== filter.category ? { ...f, testDefId: undefined } : f)} />
      </PageCard>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {series && series.length > 12 && (
        <Alert severity="info" sx={{ mb: 2 }}>{series.length} locations match. Choose a few to make the chart easier to read.</Alert>
      )}
      <PageCard title={title}>
        <div ref={chartRef}>{series && <TrendChart series={series} />}</div>
      </PageCard>
      {series && series.length > 0 && (
        <PageCard title="Summary">
          <Box sx={{ overflowX: "auto" }}><Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Item / Location</TableCell><TableCell align="right">Results</TableCell><TableCell align="right">Mean</TableCell>
                <TableCell align="right">Max</TableCell><TableCell>Alert / Action / Spec</TableCell><TableCell align="right">Excursions</TableCell>
                <TableCell align="right">% over alert</TableCell><TableCell align="right">% over action</TableCell><TableCell>Last result</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {series.map((s) => {
                const last = s.points[s.points.length - 1];
                return (
                  <TableRow key={s.key}>
                    <TableCell><b>{s.label}</b></TableCell>
                    <TableCell align="right">{s.stats.n}</TableCell>
                    <TableCell align="right">{fmt(s.stats.mean)}</TableCell>
                    <TableCell align="right">{fmt(s.stats.max)}</TableCell>
                    <TableCell>{[s.alert, s.action, s.spec].map((x) => x || "–").join(" / ")}</TableCell>
                    <TableCell align="right" sx={{ color: s.stats.excursions ? "error.main" : undefined, fontWeight: s.stats.excursions ? 700 : undefined }}>{s.stats.excursions}</TableCell>
                    <TableCell align="right">{s.stats.pctOverAlert}%</TableCell>
                    <TableCell align="right">{s.stats.pctOverAction}%</TableCell>
                    <TableCell>{last ? `${last.raw} (${fmtDateTime(last.date)})` : ""}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table></Box>
        </PageCard>
      )}
    </>
  );
}
