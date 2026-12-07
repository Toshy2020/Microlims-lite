import { useEffect, useState } from "react";
import { Box, Button, IconButton, InputAdornment, Popover, Stack, TextField, Typography } from "@mui/material";
import CalendarIcon from "@mui/icons-material/CalendarMonthOutlined";
import ChevronLeft from "@mui/icons-material/ChevronLeft";
import ChevronRight from "@mui/icons-material/ChevronRight";
import { formatMonth, parseMonth } from "../lib/receiveCards";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Month picker: type MM/yyyy or pick from the calendar. The value is "yyyy-MM" ("" when empty, the typed text when it cannot be read). */
export default function MonthField({ value, onChange, onBlur, error, helperText, ariaLabel }: {
  value: string; onChange: (v: string) => void; onBlur?: () => void; error?: boolean; helperText?: string; ariaLabel: string;
}) {
  const [text, setText] = useState(formatMonth(value));
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [year, setYear] = useState(new Date().getFullYear());
  // Follow changes made elsewhere (paste, duplicate).
  useEffect(() => { setText((t) => (parseMonth(t) === value ? t : formatMonth(value))); }, [value]);

  const selected = /^(\d{4})-(\d{2})$/.exec(value);
  return (
    <>
      <TextField fullWidth value={text} placeholder="MM/yyyy" error={error} helperText={helperText}
        onChange={(e) => { setText(e.target.value); onChange(parseMonth(e.target.value)); }}
        onBlur={() => { setText(formatMonth(parseMonth(text))); onBlur?.(); }}
        slotProps={{
          htmlInput: { "aria-label": ariaLabel },
          input: {
            endAdornment: (
              <InputAdornment position="end">
                <IconButton size="small" edge="end" aria-label={`Pick ${ariaLabel.toLowerCase()} from calendar`}
                  onClick={(e) => { setYear(selected ? Number(selected[1]) : new Date().getFullYear()); setAnchor(e.currentTarget); }}>
                  <CalendarIcon fontSize="small" />
                </IconButton>
              </InputAdornment>
            ),
          },
        }} />
      <Popover open={!!anchor} anchorEl={anchor} onClose={() => { setAnchor(null); onBlur?.(); }} anchorOrigin={{ vertical: "bottom", horizontal: "right" }} transformOrigin={{ vertical: "top", horizontal: "right" }}>
        <Box sx={{ p: 1.5, width: 244 }}>
          <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", mb: 1 }}>
            <IconButton size="small" aria-label="Previous year" onClick={() => setYear((y) => y - 1)}><ChevronLeft /></IconButton>
            <Typography sx={{ fontWeight: 600 }}>{year}</Typography>
            <IconButton size="small" aria-label="Next year" onClick={() => setYear((y) => y + 1)}><ChevronRight /></IconButton>
          </Stack>
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 0.5 }}>
            {MONTHS.map((m, i) => {
              const v = `${year}-${String(i + 1).padStart(2, "0")}`;
              return (
                <Button key={m} size="small" sx={{ minWidth: 0 }} variant={v === value ? "contained" : "text"}
                  onClick={() => { onChange(v); setText(formatMonth(v)); setAnchor(null); onBlur?.(); }}>{m}</Button>
              );
            })}
          </Box>
        </Box>
      </Popover>
    </>
  );
}
