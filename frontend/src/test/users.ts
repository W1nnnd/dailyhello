// A signed-in person for a test: a plain object whose `language` is set when it is made ("en" unless a test says
// otherwise), like any other fixture. The screen's language is the render helper's business (`renderAt(path, { lang })`
// in test/app.tsx, which makes the account read what the test renders in).
import type { UserOut } from "../api/types";
import type { Lang } from "../i18n";

export function testUser(fields: Omit<UserOut, "language">, language: Lang = "en"): UserOut {
  return { ...fields, language };
}
