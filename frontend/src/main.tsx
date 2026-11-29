import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { TOKEN_KEY } from "./api/client";
import App from "./App";
import { LANG_KEY } from "./i18n";
// Inter, served by the app itself (the variable font, weights 100 to 900): no request goes to a font service.
import "@fontsource-variable/inter";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/shell.css";
import "./styles/pictures.css"; // before the pages' own styles, which size their pictures over its defaults
import "./styles/auth.css";
import "./styles/senior.css";
import "./styles/diet.css";
import "./styles/member.css";
import "./styles/donor.css";
import "./styles/staff.css";
import "./styles/staff-records.css";
import "./styles/senior-record.css"; // after the form pieces it uses
import "./styles/callback.css";

// Development only (dropped from production builds): `?devtoken=<token>` signs this tab in, so the design
// inspector can open screens behind the login. The token is removed from the address bar at once.
// `?lang=zh` or `?lang=en` stores that language before the app starts, so a signed-out page can be shot in it.
if (import.meta.env.DEV) {
  const url = new URL(window.location.href);
  const token = url.searchParams.get("devtoken");
  if (token) {
    sessionStorage.setItem(TOKEN_KEY, token);
    url.searchParams.delete("devtoken");
  }
  const lang = url.searchParams.get("lang");
  if (lang === "zh" || lang === "en") {
    localStorage.setItem(LANG_KEY, lang);
    url.searchParams.delete("lang");
  }
  if (token || lang) window.history.replaceState(null, "", url);
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
