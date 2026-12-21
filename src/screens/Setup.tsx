import { useState, type FormEvent } from "react";

interface Props {
  busy: boolean;
  error?: string;
  onConnect: (owner: string, repo: string, token: string) => void;
}

export function Setup({ busy, error, onConnect }: Props) {
  const [repo, setRepo] = useState("");
  const [token, setToken] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const [owner, name] = repo.trim().replace(/^https:\/\/github\.com\//, "").split("/");
    if (owner && name) onConnect(owner, name, token.trim());
  };
  return (
    <main className="gate">
      <form className="card" onSubmit={submit}>
        <h1>Connect this device</h1>
        <p className="muted">
          One-time setup. Your notes are stored encrypted in a private GitHub repository; this device needs read
          access to it.
        </p>
        <label>
          Private repository
          <input
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
            placeholder="owner/learning-hub-data"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
          />
        </label>
        <label>
          Access token
          <input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="github_pat_…"
            autoComplete="off"
            required
          />
        </label>
        <p className="hint">
          A fine-grained token limited to that one repository. It is stored on this device encrypted with your
          vault key.
        </p>
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? "Checking…" : "Connect"}
        </button>
      </form>
    </main>
  );
}
