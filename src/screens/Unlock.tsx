import { useState, type FormEvent } from "react";

interface Props {
  busy: boolean;
  error?: string;
  notice?: string;
  onUnlock: (passphrase: string, remember: boolean) => void;
  onForget: () => void;
}

export function Unlock({ busy, error, notice, onUnlock, onForget }: Props) {
  const [passphrase, setPassphrase] = useState("");
  const [remember, setRemember] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (passphrase) onUnlock(passphrase, remember);
  };
  return (
    <main className="gate">
      <form className="card" onSubmit={submit}>
        <h1>Learning Hub</h1>
        {notice && <p className="notice">{notice}</p>}
        {/* Lets the iOS / macOS password manager save the passphrase for this app. */}
        <input type="text" name="username" autoComplete="username" value="vault" readOnly hidden />
        <label>
          Passphrase
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            autoFocus
            required
          />
        </label>
        <label className="check">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          Keep unlocked on this device
        </label>
        <p className="hint">
          Only tick this on your own devices. You can lock again at any time from the menu.
        </p>
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? "Unlocking…" : "Unlock"}
        </button>
        <button type="button" className="link" onClick={onForget} disabled={busy}>
          Remove from this device
        </button>
      </form>
    </main>
  );
}
