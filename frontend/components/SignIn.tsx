"use client";

import { useEffect, useState, type FormEvent } from "react";
import { signIn, type AuthConfig, type User } from "@/lib/auth";

export function SignIn({ config, onSignedIn }: { config: AuthConfig; onSignedIn: (user: User) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [callbackError] = useState(() => {
    const code = new URLSearchParams(window.location.search).get("auth_error");
    if (!code) return "";
    const errors: Record<string, string> = {
      cancelled: "Google sign-in was cancelled. You can try again.",
      invalid: "This sign-in attempt expired or was already used. Please start again.",
      unavailable: "Google sign-in is unavailable. Please try again later.",
      failed: "Google sign-in could not be verified. Please try again.",
    };
    return errors[code] ?? errors.failed;
  });
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has("auth_error")) {
      url.searchParams.delete("auth_error");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      onSignedIn(await signIn(username, password));
    } catch (error) {
      setError(error instanceof Error ? error.message : "Couldn't sign in. Please try again.");
      setPassword("");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="sign-in-layout">
      <section className="sign-in-introduction" aria-labelledby="welcome-heading">
        <div className="welcome-copy">
          <h2 id="welcome-heading">Big plans.<br />Small next steps.</h2>
          <p>A place for the ideas, the in-between,<br className="welcome-line-break" /> and the things you get done together.</p>
        </div>
        <div className="working-notes" aria-hidden="true">
          <div className="working-note note-idea"><span>To start</span><p>Sketch the<br />first idea</p><svg width="84" height="25" viewBox="0 0 84 25" fill="none"><path d="M3 16C20 4 42 5 69 11M61 3l10 9-13 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg></div>
          <div className="working-note note-progress"><span>In the making</span><p>Talk it through.<br />Try something.</p><div className="note-people"><i>M</i><i>J</i><span>Better together</span></div></div>
          <div className="working-note note-done"><svg width="28" height="28" viewBox="0 0 28 28" fill="none"><path d="m5 14 6 6L24 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg><div><span>Done feels good</span><p>First step taken.</p></div></div>
        </div>
        <p className="welcome-footnote">A shared board. A clearer day.</p>
      </section>
      <div className="sign-in-entry">
      <section className="sign-in-card" aria-labelledby="sign-in-heading">
        <h1 id="sign-in-heading">Sign in to Kanban</h1>
        <p>Pick up where you left off.<br />Your boards and your people are here.</p>
        {callbackError && <p className="auth-error" role="alert">{callbackError}</p>}
        {config.google && <a className="google-sign-in" href="/api/auth/google/start"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M21 12.2c0-.7-.1-1.4-.2-2.1H12v3.8h5a4.3 4.3 0 0 1-1.9 2.8v2.4h3.1c1.8-1.7 2.8-4 2.8-6.9Z" fill="#4285F4"/><path d="M12 21.4c2.5 0 4.6-.8 6.2-2.3l-3.1-2.4c-.9.6-1.9.9-3.1.9-2.4 0-4.5-1.7-5.2-3.9H3.6v2.5A9.4 9.4 0 0 0 12 21.4Z" fill="#34A853"/><path d="M6.8 13.7a5.7 5.7 0 0 1 0-3.4V7.8H3.6a9.4 9.4 0 0 0 0 8.4l3.2-2.5Z" fill="#FBBC05"/><path d="M12 6.4c1.4 0 2.6.5 3.5 1.4l2.7-2.7A9 9 0 0 0 12 2.6a9.4 9.4 0 0 0-8.4 5.2l3.2 2.5C7.5 8.1 9.6 6.4 12 6.4Z" fill="#EA4335"/></svg>Continue with Google</a>}
        {!config.google && !config.demo && <p role="status">Sign-in is temporarily unavailable. Please try again later.</p>}
        {config.demo && <><form onSubmit={handleSubmit} aria-label="Sign in">
          <label htmlFor="username">Username</label>
          <input id="username" name="username" autoComplete="username" required value={username} onChange={(event) => setUsername(event.target.value)} disabled={pending} spellCheck={false} autoCapitalize="none" aria-describedby={error ? "sign-in-error" : undefined} />
          <label htmlFor="password">Password</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} disabled={pending} aria-describedby={error ? "sign-in-error" : undefined} />
          {error && <p className="auth-error" id="sign-in-error" role="alert">{error}</p>}
          <button className="primary-button" type="submit" disabled={pending}>{pending ? "Signing in..." : "Sign in"}</button>
        </form>
        <p className="demo-credentials">Local demo access: <code>user</code> / <code>password</code></p></>}
        <p className="sign-in-reassurance">Your boards stay private.<br />Share them when you’re ready.</p>
      </section>
      </div>
    </div>
  );
}
