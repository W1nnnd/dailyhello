import "@testing-library/jest-dom/vitest";

import { LANG_KEY } from "./i18n";
import { resetRenderLanguage } from "./test/app";

// A language chosen in one test never leaks into the next: each starts with no stored choice, in English.
afterEach(() => {
  localStorage.removeItem(LANG_KEY);
  document.documentElement.lang = "en";
  resetRenderLanguage();
});
