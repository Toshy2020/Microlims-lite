import { useMemo } from "react";
import { Box, Typography } from "@mui/material";
import {
  CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis,
} from "recharts";
import type { TrendSeries } from "../lib/types";
import { CHART_COLORS, fmtDateTime, isExcursion, statusInfo } from "../lib/format";

interface Pt { t: number; v: number; raw: string; status: TrendSeries["points"][number]["status"]; sampleNo: string; position: string; tntc: boolean; label: string }

/**
 * Run chart: one line per item/location, alert / action / spec reference lines, excursions marked.
 * TNTC results have no number; they are drawn as a red triangle along the top of the chart.
 */
export default function TrendChart({ series, height = 380 }: { series: TrendSeries[]; height?: number }) {
  const { lines, top, limits } = useMemo(() => {
    const values = series.flatMap((s) => s.points.map((p) => p.value ?? 0));
    const limitValues = series.flatMap((s) => [s.alertValue, s.actionValue, s.specValue]).filter((x): x is number => x != null);
    const top = Math.max(1, ...values, ...limitValues) * 1.15;
    const lines = series.map((s) => ({
      s,
      pts: s.points.map<Pt>((p) => ({
        t: new Date(p.date).getTime(), v: p.value ?? top, raw: p.raw, status: p.status, sampleNo: p.sampleNo,
        position: p.position, tntc: p.value == null, label: s.label,
      })),
    }));
    // Draw limit lines only when every series shares them (otherwise they would be misleading).
    const same = (k: "alertValue" | "actionValue" | "specValue") =>
      series.length > 0 && series.every((s) => s[k] === series[0][k]) ? series[0][k] : null;
    return { lines, top, limits: { alert: same("alertValue"), action: same("actionValue"), spec: same("specValue") } };
  }, [series]);

  if (series.length === 0)
    return <Box sx={{ height, display: "grid", placeItems: "center", color: "text.secondary" }}>No results for these filters.</Box>;

  const unit = series[0].unit;
  return (
    <Box sx={{ width: "100%", height }}>
      <ResponsiveContainer>
        <ComposedChart margin={{ top: 10, right: 80, bottom: 10, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
          <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} padding={{ left: 20, right: 20 }}
            tickFormatter={(t) => new Date(t).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit" })} fontSize={12} />
          <YAxis dataKey="v" domain={[0, Math.ceil(top)]} fontSize={12} allowDecimals={false}
            label={unit ? { value: unit, angle: -90, position: "insideLeft", fontSize: 12 } : undefined} />
          <Tooltip content={<TrendTooltip />} />
          <Legend />
          {limits.alert != null && <ReferenceLine y={limits.alert} stroke="#d4a106" strokeDasharray="6 4" label={{ value: `Alert ${limits.alert}`, position: "right", fontSize: 11, fill: "#854d0e" }} />}
          {limits.action != null && <ReferenceLine y={limits.action} stroke="#ea580c" strokeDasharray="6 4" label={{ value: `Action ${limits.action}`, position: "right", fontSize: 11, fill: "#9a3412" }} />}
          {limits.spec != null && <ReferenceLine y={limits.spec} stroke="#dc2626" label={{ value: `Spec ${limits.spec}`, position: "right", fontSize: 11, fill: "#991b1b" }} />}
          {lines.map(({ s, pts }, i) => {
            const color = CHART_COLORS[i % CHART_COLORS.length];
            return [
              <Line key={s.key} data={pts.filter((p) => !p.tntc)} dataKey="v" name={s.label} stroke={color} strokeWidth={2} isAnimationActive={false}
                dot={(props: { cx?: number; cy?: number; payload?: Pt; index?: number }) => {
                  const { cx = 0, cy = 0, payload } = props;
                  const ex = payload && isExcursion(payload.status);
                  return <circle key={`${s.key}-${props.index}`} cx={cx} cy={cy} r={ex ? 5.5 : 3.5} fill={ex ? statusInfo(payload!.status).color : color} stroke="#fff" strokeWidth={1.5} />;
                }} />,
              pts.some((p) => p.tntc) && (
                <Scatter key={`${s.key}-tntc`} data={pts.filter((p) => p.tntc)} dataKey="v" name={`${s.label} (TNTC)`} fill="#dc2626" shape="triangle" legendType="none" isAnimationActive={false} />
              ),
            ];
          })}
        </ComposedChart>
      </ResponsiveContainer>
    </Box>
  );
}

function TrendTooltip({ active, payload }: { active?: boolean; payload?: { payload: Pt }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  const s = statusInfo(p.status);
  return (
    <Box sx={{ bgcolor: "#fff", border: "1px solid #e5e7eb", borderRadius: 1, p: 1, fontSize: 12, boxShadow: 2 }}>
      <Typography variant="caption" sx={{ display: "block", fontWeight: 700 }}>{p.label}</Typography>
      <Typography variant="caption" sx={{ display: "block" }}>{p.sampleNo} · {fmtDateTime(new Date(p.t).toISOString())}</Typography>
      {p.position && <Typography variant="caption" sx={{ display: "block" }}>Position: {p.position}</Typography>}
      <Typography variant="caption" sx={{ display: "block" }}>Result: <b>{p.raw}</b> · <span style={{ color: s.color, fontWeight: 700 }}>{s.label}</span></Typography>
    </Box>
  );
}
