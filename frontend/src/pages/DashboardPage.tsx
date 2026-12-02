import { useEffect, useState } from "react";
import { Box, Button, Grid, Paper, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";
import { Link as RouterLink } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../lib/api";
import type { ResultRow } from "../lib/types";
import { CATEGORIES, CHART_COLORS, fmtDateTime } from "../lib/format";
import { useAuth } from "../auth";
import { PageCard, PageHeader, StatusChip } from "../components/common";
import SampleDialog from "../components/SampleDialog";

interface Dashboard {
  resultsThisWeek: number;
  excursions30d: number;
  pendingReview: number;
  noLimits30d: number;
  awaitingResults: number;
  pendingTests: number;
  byMonth: { month: string; total: number; categories: Record<string, number> }[];
  latestExcursions: ResultRow[];
}

function Tile({ label, value, color, to }: { label: string; value: number; color?: string; to?: string }) {
  return (
    <Paper sx={{ p: 2, height: "100%" }}>
      <Typography variant="overline" color="text.secondary">{label}</Typography>
      <Typography sx={{ fontSize: 32, fontWeight: 700, color }}>{value}</Typography>
      {to && <Button size="small" component={RouterLink} to={to} sx={{ px: 0 }}>View</Button>}
    </Paper>
  );
}

export default function DashboardPage() {
  const { me } = useAuth();
  const [d, setD] = useState<Dashboard | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const load = () => { api.get<Dashboard>("/api/dashboard").then(setD); };
  useEffect(load, []);

  const chart = (d?.byMonth ?? []).map((m) => ({
    month: m.month, ...Object.fromEntries(CATEGORIES.map((c) => [c.short, m.categories[c.value] ?? 0])),
  }));

  return (
    <>
      <PageHeader title={`Hello, ${me.displayName}`} subtitle="Overview of the lab's microbiology results"
        actions={<Button variant="contained" component={RouterLink} to="/workspace">Open workspace</Button>} />
      {d && (
        <>
          <Grid container spacing={2} sx={{ mb: 2 }}>
            <Grid size={{ xs: 6, md: 3 }}><Tile label={`Samples waiting for results (${d.pendingTests} tests)`} value={d.awaitingResults} color={d.awaitingResults ? "#1e40af" : undefined} to="/workspace" /></Grid>
            <Grid size={{ xs: 6, md: 3 }}><Tile label="Results this week" value={d.resultsThisWeek} /></Grid>
            <Grid size={{ xs: 6, md: 3 }}><Tile label="Excursions (30 days)" value={d.excursions30d} color={d.excursions30d ? "#b91c1c" : undefined} to="/search" /></Grid>
            <Grid size={{ xs: 6, md: 3 }}><Tile label="Waiting for review" value={d.pendingReview} color={d.pendingReview ? "#9a3412" : undefined} to="/search" /></Grid>

          </Grid>
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, md: 6 }}>
              <PageCard title="Excursions per month">
                <Box sx={{ height: 280 }}>
                  <ResponsiveContainer>
                    <BarChart data={chart}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                      <XAxis dataKey="month" fontSize={12} />
                      <YAxis allowDecimals={false} fontSize={12} />
                      <Tooltip />
                      <Legend />
                      {CATEGORIES.map((c, i) => <Bar key={c.value} dataKey={c.short} stackId="a" fill={CHART_COLORS[i]} isAnimationActive={false} />)}
                    </BarChart>
                  </ResponsiveContainer>
                </Box>
              </PageCard>
            </Grid>
            <Grid size={{ xs: 12, md: 6 }}>
              <PageCard title="Latest excursions">
                {d.latestExcursions.length === 0 ? (
                  <Typography color="text.secondary" sx={{ py: 4, textAlign: "center" }}>No excursions in the last six months.</Typography>
                ) : (
                  <Box sx={{ overflowX: "auto" }}><Table size="small">
                    <TableHead><TableRow><TableCell>Sampled</TableCell><TableCell>Where</TableCell><TableCell>Test</TableCell><TableCell>Result</TableCell><TableCell>Flag</TableCell></TableRow></TableHead>
                    <TableBody>
                      {d.latestExcursions.map((r) => (
                        <TableRow key={r.id} hover sx={{ cursor: "pointer" }} onClick={() => setOpen(r.sampleId)}>
                          <TableCell>{fmtDateTime(r.sampledAt)}</TableCell>
                          <TableCell>{r.itemId ? r.subject : `${r.group} / ${r.subject}`}</TableCell>
                          <TableCell>{r.testCode}</TableCell>
                          <TableCell><b>{r.result}</b></TableCell>
                          <TableCell><StatusChip status={r.status} /></TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table></Box>
                )}
              </PageCard>
            </Grid>
          </Grid>
        </>
      )}
      <SampleDialog sampleId={open} onClose={() => setOpen(null)} onChanged={load} />
    </>
  );
}
