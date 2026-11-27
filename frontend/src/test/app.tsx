// Test helpers for whole pages: sign a user in and render the app at a path.
import { render } from "@testing-library/react";
import { StrictMode } from "react";

import { TOKEN_KEY } from "../api/client";
import type { UserOut } from "../api/types";
import App from "../App";
import { mockApi } from "./mockApi";

/** Signs `user` in and answers the shell's call; `routes` add the page's own. */
export function signedInAs(user: UserOut, routes: Record<string, unknown> = {}) {
  sessionStorage.setItem(TOKEN_KEY, "token");
  return mockApi({ "GET /api/auth/me": user, ...routes });
}

export function renderAt(path: string) {
  window.history.pushState({}, "", path);
  return render(<App />);
}

/** As the app runs in development (main.tsx): StrictMode mounts each component's effects twice. */
export function renderStrictAt(path: string) {
  window.history.pushState({}, "", path);
  return render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
