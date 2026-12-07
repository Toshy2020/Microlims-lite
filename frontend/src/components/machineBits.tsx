import { Box, Chip, Typography } from "@mui/material";
import { methodLabel } from "../lib/machines";

const METHOD_COLORS: Record<string, { bg: string; fg: string }> = {
  Swab: { bg: "#e0ecff", fg: "#1d4ed8" },
  Rinse: { bg: "#d8f5e6", fg: "#047857" },
  "Swab+Rinse": { bg: "#f3e4fb", fg: "#6b1d8f" },
};

export function MethodChip({ method, label, count }: { method: string; label?: string; count?: number }) {
  const c = METHOD_COLORS[method] ?? { bg: "#e5e7eb", fg: "#374151" };
  return (
    <Chip size="small" label={`${label ?? methodLabel(method)}${count !== undefined ? ` ${count}` : ""}`}
      sx={{ bgcolor: c.bg, color: c.fg, fontWeight: 600, height: 22, "& .MuiChip-label": { px: 1 } }} />
  );
}

export function CodeChip({ code, emptyLabel }: { code: string; emptyLabel?: string }) {
  if (!code && !emptyLabel) return null;
  return (
    <Box component="span" sx={{
      display: "inline-block", px: 0.75, py: 0.125, borderRadius: 0.75, fontFamily: "ui-monospace, Menlo, Consolas, monospace", fontSize: "0.75rem",
      bgcolor: code ? "#f1f3f5" : "#fef3c7", color: code ? "#374151" : "#92400e", border: "1px solid", borderColor: code ? "#e1e4e8" : "#fde68a",
    }}>
      {code || emptyLabel}
    </Box>
  );
}

export function ActiveDot({ active }: { active: boolean }) {
  return (
    <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.75, color: active ? "text.primary" : "text.disabled" }}>
      <Box component="span" sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: active ? "#16a34a" : "#9ca3af" }} />
      <Typography variant="body2" component="span">{active ? "Active" : "Inactive"}</Typography>
    </Box>
  );
}
