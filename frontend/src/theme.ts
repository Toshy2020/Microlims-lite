import { createTheme } from "@mui/material/styles";

// Typography and shape follow Toshy2020/MicroLIMS frontend/src/theme/palette.ts (light mode), simplified.
export const theme = createTheme({
  palette: {
    mode: "light",
    primary: { main: "#5c1477" },
    secondary: { main: "#2a78d6" },
    background: { default: "#f4f6f8", paper: "#ffffff" },
  },
  shape: { borderRadius: 8 },
  typography: {
    fontFamily: "'Inter', 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
    h5: { fontSize: "1.375rem", fontWeight: 700, lineHeight: 1.28, letterSpacing: "-0.015em" },
    h6: { fontSize: "1.0625rem", fontWeight: 600, lineHeight: 1.35, letterSpacing: "-0.01em" },
    subtitle1: { fontSize: "0.9375rem", fontWeight: 600 },
    subtitle2: { fontSize: "0.8125rem", fontWeight: 600 },
    body2: { fontSize: "0.875rem", lineHeight: 1.55 },
    caption: { fontSize: "0.75rem", lineHeight: 1.45, letterSpacing: "0.01em" },
    overline: { fontSize: "0.75rem", fontWeight: 600, letterSpacing: "0.08em", lineHeight: 1.6 },
    button: { textTransform: "none", fontWeight: 600 },
  },
  components: {
    MuiPaper: { defaultProps: { elevation: 0 }, styleOverrides: { root: { border: "1px solid #e5e7eb" } } },
    MuiAppBar: { styleOverrides: { root: { border: "none" } } },
    MuiTextField: { defaultProps: { size: "small" } },
    MuiSelect: { defaultProps: { size: "small" } },
    MuiFormControl: { defaultProps: { size: "small" } },
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiTableCell: { styleOverrides: { head: { fontWeight: 600, background: "#f9fafb", whiteSpace: "nowrap" } } },
    MuiDialog: { styleOverrides: { paper: { backgroundColor: "#ffffff", opacity: 1 } } },
    MuiTabs: { defaultProps: { slotProps: { indicator: { sx: { display: "none" } } } } },
    MuiTab: { styleOverrides: { root: { "&.Mui-selected": { borderBottom: "2px solid #5b21b6" } } } },
  },
});
