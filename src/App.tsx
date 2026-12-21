import { useEffect, useState } from "react";
import * as vault from "./lib/vault.ts";
import type { Phase } from "./lib/vault.ts";
import { Library } from "./screens/Library.tsx";
import { Setup } from "./screens/Setup.tsx";
import { Unlock } from "./screens/Unlock.tsx";

export default function App() {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [busy, setBusy] = useState(false);

  const run = (next: () => Promise<Phase>) => {
    setBusy(true);
    next()
      .then(setPhase, (e: Error) => setPhase({ kind: "error", message: e.message }))
      .finally(() => setBusy(false));
  };

  useEffect(() => run(vault.start), []);

  switch (phase.kind) {
    case "loading":
      return <main className="gate muted">Opening…</main>;
    case "setup":
      return <Setup busy={busy} error={phase.error} onConnect={(o, r, t) => run(() => vault.connect(o, r, t))} />;
    case "unlock":
      return (
        <Unlock
          busy={busy}
          error={phase.error}
          notice={phase.notice}
          onUnlock={(p, remember) => run(() => vault.unlock(p, remember))}
          onForget={() => confirm("Remove the saved notes and access from this device?") && run(vault.forgetDevice)}
        />
      );
    case "ready":
      return <Library {...phase} onLock={() => run(vault.lock)} />;
    case "error":
      return (
        <main className="gate">
          <div className="card">
            <h1>Something went wrong</h1>
            <p className="error">{phase.message}</p>
            <button className="primary" onClick={() => run(vault.start)}>
              Try again
            </button>
          </div>
        </main>
      );
  }
}
