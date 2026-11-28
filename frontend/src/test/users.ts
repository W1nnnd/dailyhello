// A signed-in person for a test. `language` is required on a real UserOut, but a test's user reads whatever language
// the test renders in (`renderAt(path, { lang })`): a user whose language differed would switch the screen to it.
// So `language` follows the screen. A test that wants a particular account language writes `{ ...USER, language }`.
import type { UserOut } from "../api/types";
import type { Lang } from "../i18n";

let onScreen: Lang = "en";

/** Called by `renderAt` and `renderStrictAt`, and reset to English after every test (setupTests.ts). */
export function renderingIn(lang: Lang): void {
  onScreen = lang;
}

export function testUser(fields: Omit<UserOut, "language">): UserOut {
  return Object.defineProperty({ ...fields } as UserOut, "language", { enumerable: true, get: () => onScreen });
}
