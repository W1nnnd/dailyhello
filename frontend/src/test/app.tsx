// Test helpers for whole pages: sign a user in and render the app at a path.
import { render } from "@testing-library/react";
import { StrictMode } from "react";

import { TOKEN_KEY } from "../api/client";
import type { UserOut } from "../api/types";
import App from "../App";
import type { Lang } from "../i18n";
import { mockApi } from "./mockApi";
import { renderingIn } from "./users";

/** Signs `user` in and answers the shell's call; `routes` add the page's own. */
export function signedInAs(user: UserOut, routes: Record<string, unknown> = {}) {
  sessionStorage.setItem(TOKEN_KEY, "token");
  return mockApi({ "GET /api/auth/me": user, ...routes });
}

/** In English (the test browser is en-US) unless `lang` says otherwise; a signed-in user's own `language` then
 *  wins, as in the app. */
export function renderAt(path: string, { lang }: { lang?: Lang } = {}) {
  window.history.pushState({}, "", path);
  renderingIn(lang ?? "en");
  return render(<App lang={lang} />);
}

/** As the app runs in development (main.tsx): StrictMode mounts each component's effects twice. */
export function renderStrictAt(path: string, { lang }: { lang?: Lang } = {}) {
  window.history.pushState({}, "", path);
  renderingIn(lang ?? "en");
  return render(
    <StrictMode>
      <App lang={lang} />
    </StrictMode>,
  );
}
