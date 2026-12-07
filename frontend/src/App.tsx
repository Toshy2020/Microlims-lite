import { useCallback, useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import {
  AppBar, Box, Button, CircularProgress, Divider, Drawer, IconButton, List, ListItemButton, ListItemIcon, ListItemText,
  Menu, MenuItem, Toolbar, Typography, useMediaQuery, useTheme,
} from "@mui/material";
import MenuIcon from "@mui/icons-material/Menu";
import DashboardIcon from "@mui/icons-material/SpaceDashboardOutlined";
import EditNoteIcon from "@mui/icons-material/EditNoteOutlined";
import SearchIcon from "@mui/icons-material/ManageSearchOutlined";
import TimelineIcon from "@mui/icons-material/TimelineOutlined";
import AssessmentIcon from "@mui/icons-material/AssessmentOutlined";
import SettingsIcon from "@mui/icons-material/SettingsOutlined";
import AccountCircle from "@mui/icons-material/AccountCircleOutlined";
import { api } from "./lib/api";
import type { Me } from "./lib/types";
import { AuthContext } from "./auth";
import LoginPage from "./pages/LoginPage";
import DashboardPage from "./pages/DashboardPage";
import WorkspacePage from "./pages/WorkspacePage";
import ReceivePage from "./pages/ReceivePage";
import SearchPage from "./pages/SearchPage";
import TrendsPage from "./pages/TrendsPage";
import ReportsPage from "./pages/ReportsPage";
import SetupPage from "./pages/SetupPage";
import MachineDetailPage from "./pages/MachineDetailPage";
import ChangePasswordDialog from "./components/ChangePasswordDialog";

const DRAWER = 220;

export default function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [needsFirstUser, setNeedsFirstUser] = useState(false);
  const [setupKeyRequired, setSetupKeyRequired] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const status = await api.get<{ needsFirstUser: boolean; setupKeyRequired: boolean }>("/api/setup/status");
      setNeedsFirstUser(status.needsFirstUser);
      setSetupKeyRequired(status.setupKeyRequired);
      if (status.needsFirstUser) return setMe(null);
      setMe(await api.get<Me>("/api/auth/me"));
    } catch {
      setMe(null);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onUnauthorized = () => setMe(null);
    window.addEventListener("mll:unauthorized", onUnauthorized);
    return () => window.removeEventListener("mll:unauthorized", onUnauthorized);
  }, [refresh]);

  if (me === undefined)
    return <Box sx={{ display: "grid", placeItems: "center", height: "100vh" }}><CircularProgress /></Box>;
  if (me === null) return <LoginPage firstRun={needsFirstUser} setupKeyRequired={setupKeyRequired} onLoggedIn={(m) => { setNeedsFirstUser(false); setMe(m); }} />;

  const logout = async () => {
    await api.post("/api/auth/logout");
    setMe(null);
  };

  return (
    <AuthContext.Provider value={{ me, logout }}>
      <Shell me={me} logout={logout}>
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/workspace" element={<Navigate to="/workspace/products" replace />} />
          <Route path="/workspace/receive" element={<ReceivePage />} />
          <Route path="/workspace/:area" element={<WorkspacePage />} />
          <Route path="/enter" element={<Navigate to="/workspace/products" replace />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/trends" element={<TrendsPage />} />
          <Route path="/reports" element={<ReportsPage />} />
          {me.role === "Supervisor" && <Route path="/setup" element={<SetupPage />} />}
          {me.role === "Supervisor" && <Route path="/setup/machines/:id" element={<MachineDetailPage />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Shell>
    </AuthContext.Provider>
  );
}

function Shell({ me, logout, children }: { me: Me; logout: () => void; children: React.ReactNode }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [pwOpen, setPwOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const isPhone = useMediaQuery(useTheme().breakpoints.down("md"));
  const nav = [
    { to: "/", label: "Dashboard", icon: <DashboardIcon /> },
    { to: "/workspace", label: "Workspace", icon: <EditNoteIcon /> },
    { to: "/search", label: "Search", icon: <SearchIcon /> },
    { to: "/trends", label: "Trends", icon: <TimelineIcon /> },
    { to: "/reports", label: "Reports & Export", icon: <AssessmentIcon /> },
    ...(me.role === "Supervisor" ? [{ to: "/setup", label: "Setup", icon: <SettingsIcon /> }] : []),
  ];
  return (
    <Box sx={{ display: "flex", minHeight: "100vh" }}>
      <AppBar position="fixed" sx={{ zIndex: (t) => t.zIndex.drawer + 1 }}>
        <Toolbar variant="dense">
          {isPhone && (
            <IconButton color="inherit" edge="start" aria-label="Open menu" onClick={() => setMobileOpen(true)} sx={{ mr: 1 }}>
              <MenuIcon />
            </IconButton>
          )}
          <Box component="img" src="/favicon.svg" alt="" sx={{ width: 26, height: 26, mr: 1.5, borderRadius: 1, outline: "1px solid rgba(255,255,255,.4)" }} />
          <Typography variant="h6" sx={{ flexGrow: 1, color: "inherit" }}>MicroLIMS Lite</Typography>
          {isPhone ? (
            <IconButton color="inherit" aria-label="Account" onClick={(e) => setAnchor(e.currentTarget)}><AccountCircle /></IconButton>
          ) : (
            <Button color="inherit" startIcon={<AccountCircle />} onClick={(e) => setAnchor(e.currentTarget)}>
              {me.displayName} · {me.role}
            </Button>
          )}
          <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
            {isPhone && <MenuItem disabled>{me.displayName} · {me.role}</MenuItem>}
            <MenuItem onClick={() => { setAnchor(null); setPwOpen(true); }}>Change password</MenuItem>
            <MenuItem onClick={() => { setAnchor(null); logout(); }}>Log out</MenuItem>
          </Menu>
        </Toolbar>
      </AppBar>
      <Drawer variant={isPhone ? "temporary" : "permanent"} open={isPhone ? mobileOpen : true} onClose={() => setMobileOpen(false)}
        sx={{ width: isPhone ? 0 : DRAWER, flexShrink: 0, "& .MuiDrawer-paper": { width: DRAWER, boxSizing: "border-box", borderRight: "1px solid #e5e7eb" } }}>
        <Toolbar variant="dense" />
        <List sx={{ px: 1 }}>
          {nav.map((n) => (
            <ListItemButton key={n.to} component={NavLink} to={n.to} end={n.to === "/"} onClick={() => setMobileOpen(false)}
              sx={{ borderRadius: 1, mb: 0.5, "&.active": { bgcolor: "rgba(92,20,119,.08)", color: "primary.main", "& .MuiListItemIcon-root": { color: "primary.main" } } }}>
              <ListItemIcon sx={{ minWidth: 36 }}>{n.icon}</ListItemIcon>
              <ListItemText primary={n.label} slotProps={{ primary: { variant: "body2", sx: { fontWeight: 600 } } }} />
            </ListItemButton>
          ))}
        </List>
        <Divider />
        <Typography variant="caption" color="text.secondary" sx={{ p: 2 }}>Internal tracking tool · not a GMP record</Typography>
      </Drawer>
      <Box component="main" sx={{ flexGrow: 1, p: { xs: 1.5, md: 3 }, minWidth: 0 }}>
        <Toolbar variant="dense" />
        {children}
      </Box>
      <ChangePasswordDialog open={pwOpen} onClose={() => setPwOpen(false)} />
    </Box>
  );
}
