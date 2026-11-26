import { FormEvent, useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";

import { apiFetch, postJson } from "../api/client";
import type { CentreOut, RegisterDonorIn, UserOut } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { homeFor } from "../auth/RequireRole";
import ErrorMessage from "../components/ErrorMessage";

export default function RegisterDonorPage() {
  const { user, login } = useAuth();
  const [centres, setCentres] = useState<CentreOut[] | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [centreId, setCentreId] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch<CentreOut[]>("/api/centres")
      .then((list) => {
        setCentres(list);
        if (list.length === 1) setCentreId(String(list[0].id));
      })
      .catch(setError);
  }, []);

  // Once registered and signed in, the new donor goes to /donor.
  if (user) return <Navigate to={homeFor(user.role)} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body: RegisterDonorIn = { name: name.trim(), email: email.trim(), password, centre_id: Number(centreId) };
      await postJson<UserOut>("/api/auth/register-donor", body);
      await login(body.email, password);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <header className="greeting">
        <h1>Create a donor account</h1>
        <p className="sub">Pledge goods to a centre, then follow how many were received and given out</p>
      </header>

      <div className="auth-grid">
        <section className="card auth-panel" aria-label="Your details">
          <form className="form" onSubmit={onSubmit}>
            <ErrorMessage error={error} />
            <div className="field">
              <label htmlFor="name">Your name</label>
              <input id="name" autoComplete="name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                maxLength={128}
                aria-describedby="password-hint"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <span id="password-hint" className="hint">
                At least 8 characters
              </span>
            </div>
            <div className="field">
              <label htmlFor="centre">Centre</label>
              <select
                id="centre"
                required
                aria-describedby="centre-hint"
                value={centreId}
                onChange={(e) => setCentreId(e.target.value)}
                disabled={!centres}
              >
                <option value="" disabled>
                  {centres ? "Choose a centre" : "Loading centres…"}
                </option>
                {centres?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <span id="centre-hint" className="hint">
                Your pledges go to this centre
              </span>
            </div>
            <button className="btn btn-primary" type="submit" disabled={busy || !centres}>
              {busy ? "Creating account…" : "Create donor account"}
            </button>
            <p className="auth-foot">
              <Link to="/login">I already have an account</Link>
            </p>
          </form>
        </section>

        <section className="panel side-panel" aria-labelledby="donor-view">
          <h2 id="donor-view">What you will see</h2>
          <dl className="schedule">
            <div className="schedule-row">
              <dt>Pledged</dt>
              <dd>What you offer and the day you drop it off</dd>
            </div>
            <div className="schedule-row">
              <dt>Received</dt>
              <dd>How many the centre took into stock</dd>
            </div>
            <div className="schedule-row">
              <dt>Given out</dt>
              <dd>How many went to seniors</dd>
            </div>
            <div className="schedule-row">
              <dt>In stock</dt>
              <dd>How many are still waiting at the centre</dd>
            </div>
            <div className="schedule-row">
              <dt>Written off</dt>
              <dd>How many expired or could not be used</dd>
            </div>
          </dl>
          <p className="side-note">Who received your goods stays private</p>
          <p className="side-note">Food needs at least 30 days before it expires, and electrical items must be new</p>
        </section>
      </div>
    </div>
  );
}
