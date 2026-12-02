import { useState } from "react";
import { Alert, Box, Button, Paper, Stack, TextField, Typography } from "@mui/material";
import { api } from "../lib/api";
import type { Me } from "../lib/types";

export default function LoginPage({ firstRun, setupKeyRequired, onLoggedIn }: { firstRun: boolean; setupKeyRequired?: boolean; onLoggedIn: (me: Me) => void }) {
  const [setupKey, setSetupKey] = useState("");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (firstRun && password !== confirm) return setError("Passwords do not match.");
    setBusy(true);
    try {
      const me = firstRun
        ? await api.post<Me>("/api/setup/first-user", { username, displayName, password, setupKey })
        : await api.post<Me>("/api/auth/login", { username, password });
      onLoggedIn(me);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box sx={{ minHeight: "100vh", display: "grid", placeItems: "center", bgcolor: "background.default", p: 2 }}>
      <Paper component="form" onSubmit={submit} sx={{ p: { xs: 3, sm: 4 }, width: "100%", maxWidth: 380 }}>
        <Stack spacing={2}>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
            <Box component="img" src="/favicon.svg" alt="" sx={{ width: 36, height: 36 }} />
            <Box>
              <Typography variant="h5" color="primary">MicroLIMS Lite</Typography>
              <Typography variant="caption" color="text.secondary">Microbiology results tracking</Typography>
            </Box>
          </Stack>
          {firstRun && (
            <Alert severity="info">
              Welcome! Create the first <b>supervisor</b> account. Supervisors can then add the other users in Setup.
            </Alert>
          )}
          {error && <Alert severity="error">{error}</Alert>}
          <TextField label="Username" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus required autoComplete="username" />
          {firstRun && setupKeyRequired && (
            <TextField label="Setup key" value={setupKey} onChange={(e) => setSetupKey(e.target.value)} required
              helperText="Shown in your hosting dashboard (environment variable SetupKey)." />
          )}
          {firstRun && <TextField label="Full name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />}
          <TextField label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required
            autoComplete={firstRun ? "new-password" : "current-password"} helperText={firstRun ? "At least 8 characters" : undefined} />
          {firstRun && <TextField label="Confirm password" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required autoComplete="new-password" />}
          <Button type="submit" variant="contained" size="large" disabled={busy}>
            {firstRun ? "Create supervisor account" : "Log in"}
          </Button>
        </Stack>
      </Paper>
    </Box>
  );
}
