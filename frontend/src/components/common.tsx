import { useCallback, useEffect, useState } from "react";
import { Box, Chip, Paper, Stack, Typography } from "@mui/material";
import { api } from "../lib/api";
import type { Item, Location, Organism, ResultStatus, TestDef } from "../lib/types";
import { sampleStatusInfo, statusInfo } from "../lib/format";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ mb: 2, justifyContent: "space-between", alignItems: { sm: "center" } }}>
      <Box>
        <Typography variant="h5">{title}</Typography>
        {subtitle && <Typography variant="body2" color="text.secondary">{subtitle}</Typography>}
      </Box>
      {actions && <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>{actions}</Stack>}
    </Stack>
  );
}

export function PageCard({ title, actions, children, sx }: { title?: string; actions?: React.ReactNode; children: React.ReactNode; sx?: object }) {
  return (
    <Paper sx={{ p: 2, mb: 2, ...sx }}>
      {(title || actions) && (
        <Stack direction="row" sx={{ mb: 1.5, justifyContent: "space-between", alignItems: "center" }}>
          {title && <Typography variant="h6">{title}</Typography>}
          {actions}
        </Stack>
      )}
      {children}
    </Paper>
  );
}

export function StatusChip({ status }: { status: ResultStatus }) {
  const s = statusInfo(status);
  return <Chip size="small" label={s.label} sx={{ bgcolor: s.bg, color: s.color, fontWeight: 700, height: 22 }} />;
}

export interface MasterData {
  tests: TestDef[];
  items: Item[];
  locations: Location[];
  organisms: Organism[];
  reload: () => void;
  loaded: boolean;
}

/** Loads tests, items, locations and organisms once per page. */
export function useMasterData(): MasterData {
  const [data, setData] = useState({ tests: [] as TestDef[], items: [] as Item[], locations: [] as Location[], organisms: [] as Organism[], loaded: false });
  const reload = useCallback(() => {
    Promise.all([
      api.get<TestDef[]>("/api/tests"),
      api.get<Item[]>("/api/items"),
      api.get<Location[]>("/api/locations"),
      api.get<Organism[]>("/api/organisms"),
    ]).then(([tests, items, locations, organisms]) => setData({ tests, items, locations, organisms, loaded: true }));
  }, []);
  useEffect(reload, [reload]);
  return { ...data, reload };
}

export const locationLabel = (l: Location) => (l.group && l.group !== l.name ? `${l.group} / ${l.name}` : l.name);

/** Active entries of supervisor-managed dropdown lists, by list key. */
export function useLookups(): Record<string, string[]> {
  const [lists, setLists] = useState<Record<string, string[]>>({});
  useEffect(() => {
    api.get<{ listKey: string; name: string }[]>("/api/lookups?activeOnly=true").then((items) => {
      const out: Record<string, string[]> = {};
      for (const i of items) (out[i.listKey] ??= []).push(i.name);
      setLists(out);
    });
  }, []);
  return lists;
}

export function SampleStatusChip({ status }: { status: import("../lib/types").SampleStatus }) {
  const s = sampleStatusInfo(status);
  return <Chip size="small" label={s.label} sx={{ bgcolor: s.bg, color: s.color, fontWeight: 700, height: 22 }} />;
}
