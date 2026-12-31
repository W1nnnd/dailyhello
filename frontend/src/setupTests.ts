import "@testing-library/jest-dom/vitest";
import { configure } from "@testing-library/react";

import { LANG_KEY } from "./i18n";
import { resetRenderLanguage } from "./test/app";

// Give async DOM queries room for the first render on a busy Docker runner.
// They still return on the first match, well before the 15 s per-test limit.
configure({ asyncUtilTimeout: 3_000 });

// A language chosen in one test never leaks into the next: each starts with no stored choice, in English.
afterEach(() => {
  localStorage.removeItem(LANG_KEY);
  document.documentElement.lang = "en";
  resetRenderLanguage();
});
