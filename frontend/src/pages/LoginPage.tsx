import { FormEvent, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";

import { ApiError } from "../api/client";
import { homeFor } from "../auth/RequireRole";
import { useAuth } from "../auth/AuthContext";
import CentreDay from "../components/CentreDay";
import { errorText } from "../components/ErrorMessage";
import { Key, useI18n } from "../i18n";
import { sgtHour } from "../utils/time";

type Mode = "email" | "senior";

/** How long the server locks an account after too many wrong tries. */
const LOCK_MINUTES = 15;

/** "8000 0001", "+65 8000 0001" or "6580000001" → "+6580000001". The server checks the result. */
function normalisePhone(raw: string): string {
  const compact = raw.replace(/[\s-]/g, "");
  if (compact.startsWith("+")) return compact;
  if (/^65\d{8}$/.test(compact)) return `+${compact}`;
  return `+65${compact}`;
}

type I18n = ReturnType<typeof useI18n>;

function signInErrorText(err: unknown, mode: Mode, { t, tn }: I18n): string {
  const minutes = tn("common.minutes", LOCK_MINUTES);
  if (err instanceof ApiError && err.status === 401) return t(mode === "senior" ? "auth.wrong_pin" : "auth.wrong_password");
  if (err instanceof ApiError && err.status === 423) {
    return t(mode === "senior" ? "auth.locked_senior" : "auth.locked_email", { minutes });
  }
  return errorText(err, t);
}

function greeting(): Key {
  const hour = sgtHour(new Date().toISOString());
  if (hour < 12) return "auth.greeting.morning";
  if (hour < 18) return "auth.greeting.afternoon";
  return "auth.greeting.evening";
}

export default function LoginPage() {
  const { user, login, loginSenior } = useAuth();
  const i18n = useI18n();
  const { t } = i18n;
  const [params, setParams] = useSearchParams();
  const mode: Mode = params.get("mode") === "senior" ? "senior" : "email";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  // What went wrong, written out when shown, so a switch of language rewrites it too.
  const [error, setError] = useState<((i18n: I18n) => string) | null>(null);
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
      setError(() => (now: I18n) => signInErrorText(err, mode, now));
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
      setError(() => (now: I18n) => now.t("auth.enter_phone"));
    } else if (!/^\d{6}$/.test(pin)) {
      setError(() => (now: I18n) => now.t("auth.enter_pin"));
    } else {
      signIn(() => loginSenior(number, pin));
    }
  }

  const alert = error && (
    <p className="alert" role="alert">
      {error(i18n)}
    </p>
  );

  return (
    <div className={`auth ${mode === "senior" ? "senior" : ""}`}>
      <header className="greeting">
        <h1 className="hello">{t(greeting())}</h1>
        <p className="sub">{t("auth.tagline")}</p>
      </header>

      <div className="auth-grid">
        <section className="card auth-panel" aria-label={t("auth.panel")}>
          <div className="pill-tabs mode-switch" role="group" aria-label={t("auth.who")}>
            <button
              type="button"
              data-mode="email"
              aria-label={t("auth.mode.email")}
              aria-pressed={mode === "email"}
              onClick={() => choose("email")}
            >
              <span className="label-full">{t("auth.mode.email")}</span>
              <span className="label-short" aria-hidden="true">
                {t("auth.mode.email_short")}
              </span>
            </button>
            <button type="button" data-mode="senior" aria-pressed={mode === "senior"} onClick={() => choose("senior")}>
              {t("auth.mode.senior")}
            </button>
          </div>

          {mode === "email" ? (
            <form key="email" className="form" onSubmit={onEmail}>
              <h2>{t("auth.email.title")}</h2>
              {alert}
              <div className="field">
                <label htmlFor="email">{t("auth.email")}</label>
                <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="password">{t("auth.password")}</label>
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
                {t(busy ? "auth.signing_in" : "auth.sign_in")}
              </button>
              <p className="auth-foot">
                {t("auth.donor_prompt")} <Link to="/register">{t("auth.donor_link")}</Link>
              </p>
            </form>
          ) : (
            <form key="senior" className="form" onSubmit={onSenior} noValidate>
              <h2>{t("auth.phone.title")}</h2>
              {alert}
              <div className="field">
                <label htmlFor="phone">{t("auth.phone")}</label>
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
                  {t("auth.phone_hint")}
                </span>
              </div>
              <div className="field">
                <label htmlFor="pin">{t("auth.pin")}</label>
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
                  {t("auth.pin_hint")}
                </span>
              </div>
              <button className="btn btn-primary" type="submit" disabled={busy}>
                {t(busy ? "auth.signing_in" : "auth.sign_in")}
              </button>
            </form>
          )}
        </section>
        <CentreDay />
      </div>
    </div>
  );
}
