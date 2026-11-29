import { FormEvent, useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";

import { apiFetch, postJson } from "../api/client";
import type { CentreOut, RegisterDonorIn, UserOut } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { homeFor } from "../auth/RequireRole";
import ErrorMessage from "../components/ErrorMessage";
import { SignedOutPage } from "../components/Layout";
import { Key, useI18n } from "../i18n";
import { sgtTimeOfDay } from "../utils/time";

/** What a donor's page shows, as the side panel explains it. */
const DONOR_VIEW: [Key, Key][] = [
  ["donor.register.pledged", "donor.register.pledged_text"],
  ["donor.register.received", "donor.register.received_text"],
  ["donor.register.given_out", "donor.register.given_out_text"],
  ["donor.register.in_stock", "donor.register.in_stock_text"],
  ["donor.register.written_off", "donor.register.written_off_text"],
];

export default function RegisterDonorPage() {
  const { user, login } = useAuth();
  const { lang, t } = useI18n();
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

  const time = sgtTimeOfDay(new Date().toISOString()); // the scene's sky

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // The account starts in the language the form was filled in, so the donor's first page reads the same.
      const body: RegisterDonorIn = {
        name: name.trim(),
        email: email.trim(),
        password,
        centre_id: Number(centreId),
        language: lang,
      };
      await postJson<UserOut>("/api/auth/register-donor", body);
      await login(body.email, password);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <SignedOutPage time={time} title={t("donor.register.title")} lead={t("donor.register.sub")}>
      <section className="card auth-panel" aria-label={t("donor.register.panel")}>
        <form className="form" onSubmit={onSubmit}>
          <ErrorMessage error={error} />
          <div className="field">
            <label htmlFor="name">{t("donor.register.name")}</label>
            <input id="name" autoComplete="name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="email">{t("auth.email")}</label>
            <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="password">{t("auth.password")}</label>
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
              {t("donor.register.password_hint")}
            </span>
          </div>
          <div className="field">
            <label htmlFor="centre">{t("donor.register.centre")}</label>
            <select
              id="centre"
              required
              aria-describedby="centre-hint"
              value={centreId}
              onChange={(e) => setCentreId(e.target.value)}
              disabled={!centres}
            >
              <option value="" disabled>
                {t(centres ? "donor.register.choose_centre" : "donor.register.loading_centres")}
              </option>
              {centres?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <span id="centre-hint" className="hint">
              {t("donor.register.centre_hint")}
            </span>
          </div>
          <button className="btn btn-primary" type="submit" disabled={busy || !centres}>
            {t(busy ? "donor.register.creating" : "donor.register.submit")}
          </button>
          <p className="auth-foot">
            <Link to="/login">{t("donor.register.have_account")}</Link>
          </p>
        </form>
      </section>

      <section className="side-panel" aria-labelledby="donor-view">
        <h2 id="donor-view">{t("donor.register.view_title")}</h2>
        <dl className="schedule">
          {DONOR_VIEW.map(([term, text]) => (
            <div key={term} className="schedule-row">
              <dt>{t(term)}</dt>
              <dd>{t(text)}</dd>
            </div>
          ))}
        </dl>
        <p className="side-note">{t("donor.register.private")}</p>
        <p className="side-note">{t("donor.register.rules")}</p>
      </section>
    </SignedOutPage>
  );
}
