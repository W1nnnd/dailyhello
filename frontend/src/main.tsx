import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { TOKEN_KEY } from "./api/client";
import App from "./App";
// Inter, served by the app itself (the variable font, weights 100 to 900): no request goes to a font service.
import "@fontsource-variable/inter";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/shell.css";
import "./styles/auth.css";
import "./styles/senior.css";
import "./styles/diet.css";
import "./styles/member.css";
import "./styles/staff.css";
import "./styles/staff-records.css";
import "./styles/callback.css";

// Development only (dropped from production builds): `?devtoken=<token>` signs this tab in, so the design
// inspector can open screens behind the login. The token is removed from the address bar at once.
if (import.meta.env.DEV) {
  const url = new URL(window.location.href);
  const token = url.searchParams.get("devtoken");
  if (token) {
    sessionStorage.setItem(TOKEN_KEY, token);
    url.searchParams.delete("devtoken");
    window.history.replaceState(null, "", url);
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
