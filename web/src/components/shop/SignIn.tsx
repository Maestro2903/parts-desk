import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { signIn } from "@/lib/api";

export function SignIn(props: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={props.open} onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent className="bg-card">
        <DialogHeader>
          <DialogTitle className="text-xl">Staff sign in</DialogTitle>
          <DialogDescription className="text-base">
            Staff see every order. Without signing in you only see your own.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await signIn(password);
              setPassword("");
              props.onDone();
            } catch (problem) {
              setError(problem instanceof Error ? problem.message : "Couldn't sign in.");
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="grid gap-1.5 font-semibold">
            Staff password
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="h-11 rounded-md border border-input px-3 font-normal outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
            />
          </label>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" disabled={busy} className="h-11 text-base font-semibold">
            {busy ? "Signing in" : "Sign in"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
