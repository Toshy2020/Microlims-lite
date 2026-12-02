import { useState } from "react";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField } from "@mui/material";
import { api } from "../lib/api";

export default function ChangePasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const close = () => { setCurrent(""); setNext(""); setError(""); setDone(false); onClose(); };
  const save = async () => {
    setError("");
    try {
      await api.post("/api/auth/change-password", { currentPassword: current, newPassword: next });
      setDone(true);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Dialog open={open} onClose={close} maxWidth="xs" fullWidth>
      <DialogTitle>Change password</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          {done ? <Alert severity="success">Password changed.</Alert> : (
            <>
              <TextField label="Current password" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} />
              <TextField label="New password" type="password" value={next} onChange={(e) => setNext(e.target.value)} helperText="At least 8 characters" />
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close}>{done ? "Close" : "Cancel"}</Button>
        {!done && <Button variant="contained" onClick={save}>Save</Button>}
      </DialogActions>
    </Dialog>
  );
}
