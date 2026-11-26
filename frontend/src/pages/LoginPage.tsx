import { FormEvent, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";

import { ApiError } from "../api/client";
import { homeFor } from "../auth/RequireRole";
import { useAuth } from "../auth/AuthContext";
import CentreDay from "../components/CentreDay";
import { errorText } from "../components/ErrorMessage";
import { sgtHour } from "../utils/time";

type Mode = "email" | "senior";

const LOCKED_SENIOR = "Too many tries. Please wait 15 minutes, or ask the centre to reset your PIN";
const LOCKED_EMAIL = "Too many tries. Please wait 15 minutes and try again";

/** "8000 0001", "+65 8000 0001" or "6580000001" → "+6580000001". The server checks the result. */
function normalisePhone(raw: string): string {
  const compact = raw.replace(/[\s-]/g, "");
  if (compact.startsWith("+")) return compact;
  if (/^65\d{8}$/.test(compact)) return `+${compact}`;
  return `+65${compact}`;
}

function signInErrorText(err: unknown, mode: Mode): string {
  if (err instanceof ApiError && err.status === 401) {
    return mode === "senior" ? "Phone number or PIN is incorrect" : "Email or password is incorrect";
  }
  if (err instanceof ApiError && err.status === 423) return mode === "senior" ? LOCKED_SENIOR : LOCKED_EMAIL;
  return errorText(err);
}

function greeting(): string {
  const hour = sgtHour(new Date().toISOString());
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export default function LoginPage() {
  const { user, login, loginSenior } = useAuth();
  const [params, setParams] = useSearchParams();
  const mode: Mode = params.get("mode") === "senior" ? "senior" : "email";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={homeFor(user.role)} replace />;

  function choose(next: Mode) {
    setError(null);
    setParams(next === "senior" ? { mode: "senior" } : {}, { replace: true });
  }

  async function signIn(attempt: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await attempt(); // the signed-in user is sent home by the redirect above
    } catch (err) {
      setError(signInErrorText(err, mode));
      setBusy(false);
    }
  }

  function onEmail(e: FormEvent) {
    e.preventDefault();
    signIn(() => login(email.trim(), password));
  }

  function onSenior(e: FormEvent) {
    e.preventDefault();
    const number = normalisePhone(phone);
    if (!/^\+65\d{8}$/.test(number)) {
      setError("Enter the 8 digits of your phone number");
    } else if (!/^\d{6}$/.test(pin)) {
      setError("Enter your 6-digit PIN");
    } else {
      signIn(() => loginSenior(number, pin));
    }
  }

  const alert = error && (
    <p className="alert" role="alert">
      {error}
    </p>
  );

  return (
    <div className={`auth ${mode === "senior" ? "senior" : ""}`}>
      <header className="greeting">
        <h1 className="hello">{greeting()}</h1>
        <p className="sub">Daily check-ins, meals and donated goods for seniors who live alone</p>
      </header>

      <div className="auth-grid">
        <section className="card auth-panel" aria-label="Sign in">
          <div className="pill-tabs mode-switch" role="group" aria-label="Who is signing in">
            <button
              type="button"
              data-mode="email"
              aria-label="Staff, volunteers, family and donors"
              aria-pressed={mode === "email"}
              onClick={() => choose("email")}
            >
              <span className="label-full">Staff, volunteers, family and donors</span>
              <span className="label-short" aria-hidden="true">
                Staff and others
              </span>
            </button>
            <button type="button" data-mode="senior" aria-pressed={mode === "senior"} onClick={() => choose("senior")}>
              Seniors
            </button>
          </div>

          {mode === "email" ? (
            <form key="email" className="form" onSubmit={onEmail}>
              <h2>Sign in with your email</h2>
              {alert}
              <div className="field">
                <label htmlFor="email">Email</label>
                <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="password">Password</label>
                <input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <button className="btn btn-primary" type="submit" disabled={busy}>
                {busy ? "Signing in…" : "Sign in"}
              </button>
              <p className="auth-foot">
                Giving rice, oil or other goods? <Link to="/register">Create a donor account</Link>
              </p>
            </form>
          ) : (
            <form key="senior" className="form" onSubmit={onSenior} noValidate>
              <h2>Sign in with your phone</h2>
              {alert}
              <div className="field">
                <label htmlFor="phone">Phone number</label>
                <div className="phone-input">
                  <span className="phone-prefix" aria-hidden="true">
                    +65
                  </span>
                  <input
                    id="phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel-national"
                    aria-describedby="phone-hint"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </div>
                <span id="phone-hint" className="hint">
                  The 8 digits after +65
                </span>
              </div>
              <div className="field">
                <label htmlFor="pin">PIN</label>
                <input
                  id="pin"
                  className="pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  aria-describedby="pin-hint"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                />
                <span id="pin-hint" className="hint">
                  The 6 numbers the centre gave you
                </span>
              </div>
              <button className="btn btn-primary" type="submit" disabled={busy}>
                {busy ? "Signing in…" : "Sign in"}
              </button>
            </form>
          )}
        </section>
        <CentreDay />
      </div>
    </div>
  );
}
