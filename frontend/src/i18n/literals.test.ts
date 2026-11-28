// The guard against words written straight into the page code: every sentence a person reads comes from the
// dictionaries (en.ts, zh.ts), so a Chinese reader never meets an English one by accident.
//
// It parses every non-test .ts and .tsx under src/ (not src/i18n/, src/api/types.ts or src/test/) with the
// TypeScript compiler and fails on:
//   - JSX text containing a letter;
//   - a string literal or template shown as a JSX child, directly or through ?:, &&, || or ?? (one word is enough);
//   - a string-literal value of aria-label, aria-description, placeholder, title, alt or label;
//   - any other string literal or template holding two or more words of letters separated by a space,
// unless the line carries `// i18n-ignore: <reason>`. Class names, `new Error(...)` for developers, imports, and
// query strings and paths are recognised and skipped.
//
// PENDING names the files not yet converted. Tasks 4 to 7 take each file off as they convert it; a file on the list
// that no longer holds a literal fails too, so the list cannot rot.
import ts from "typescript";

const PENDING = new Set<string>([
  "components/AwayDates.tsx",
  "components/EscalationPanel.tsx",
  "components/taskKinds.tsx",
  "pages/DonorPage.tsx",
  "pages/FamilyPage.tsx",
  "pages/VolunteerPage.tsx",
  "pages/awayDates.ts",
  "pages/senior/AwayPage.tsx",
  "pages/senior/AwayStatus.tsx",
  "pages/senior/DietWarnings.tsx",
  "pages/senior/ItemsPage.tsx",
  "pages/senior/MealPage.tsx",
  "pages/senior/SeniorHome.tsx",
  "pages/senior/shared.tsx",
  "pages/staff/AuditPage.tsx",
  "pages/staff/AwayCard.tsx",
  "pages/staff/CallBackForm.tsx",
  "pages/staff/CheckinsCard.tsx",
  "pages/staff/EnrolSenior.tsx",
  "pages/staff/OutboxPage.tsx",
  "pages/staff/RecordCard.tsx",
  "pages/staff/SeniorPage.tsx",
  "pages/staff/SeniorsPage.tsx",
  "pages/staff/StockPage.tsx",
  "pages/staff/TasksPage.tsx",
  "pages/staff/TodayPage.tsx",
  "pages/staff/forms.tsx",
  "pages/staff/seniorFields.tsx",
  "pages/staff/shared.tsx",
]);

// Every source file under src/, as text, read by Vite (like selfHosted.test.ts). Keys are relative to this folder:
// "../pages/LoginPage.tsx", or "./en.ts" for a file in src/i18n/.
const SOURCES = import.meta.glob<string>(["../**/*.ts", "../**/*.tsx", "!../**/*.test.ts", "!../**/*.test.tsx"], {
  query: "?raw",
  import: "default",
  eager: true,
});
const SKIPPED_DIRS = ["i18n", "test"];
const SKIPPED_FILES = ["api/types.ts"];

const READ_ATTRIBUTES = new Set(["aria-label", "aria-description", "placeholder", "title", "alt", "label"]);
const CLASS_ATTRIBUTES = new Set(["className", "class"]);
const IGNORE = /\/\/\s*i18n-ignore:\s*\S/;
const TWO_WORDS = /\p{L}+\s+\p{L}+/u;

/** Each file to check, by its path under src/, with its text. */
function sourceFiles(): [string, string][] {
  return Object.entries(SOURCES)
    .map(([key, text]): [string, string] => [key.replace(/^\.\.\//, "").replace(/^\.\//, "i18n/"), text])
    .filter(([p]) => !/\.d\.ts$/.test(p))
    .filter(([p]) => !SKIPPED_DIRS.some((d) => p.startsWith(`${d}/`)) && !SKIPPED_FILES.includes(p))
    .sort(([a], [b]) => a.localeCompare(b));
}

/** Two or more words of letters with a space between them: in one string, or across a template's parts
 *  (`Hi ${name} there`). */
function holdsWords(texts: string[]): boolean {
  const parts = texts.filter((t) => !looksLikeAddress(t));
  if (parts.some((t) => TWO_WORDS.test(t))) return true;
  return texts.length > 1 && parts.some((t) => /\s/.test(t)) && (parts.join(" ").match(/\p{L}+/gu) ?? []).length >= 2;
}

/** A query string, a path or a URL: not words for a reader. */
function looksLikeAddress(text: string): boolean {
  return /^[/?#]/.test(text.trim()) || /^[a-z]+:\/\//.test(text.trim());
}

function attributeName(node: ts.JsxAttribute): string {
  return node.name.getText();
}

/** The JSX attribute this node sits inside, if any. */
function enclosingAttribute(node: ts.Node): ts.JsxAttribute | undefined {
  for (let n: ts.Node | undefined = node.parent; n; n = n.parent) {
    if (ts.isJsxAttribute(n)) return n;
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isFunctionLike(n)) return undefined;
  }
  return undefined;
}

function insideSkippedCall(node: ts.Node): boolean {
  for (let n: ts.Node | undefined = node.parent; n; n = n.parent) {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || ts.isImportTypeNode(n)) return true;
    // A message for developers. ApiError is not one: its message is shown to the reader.
    if (ts.isNewExpression(n) && /^(Error|TypeError|RangeError)$/.test(n.expression.getText())) return true;
    if (ts.isStatement(n)) return false;
  }
  return false;
}

/** The string parts of a literal or template. */
function textsOf(node: ts.Node): string[] | undefined {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
  if (ts.isTemplateExpression(node)) return [node.head.text, ...node.templateSpans.map((s) => s.literal.text)];
  return undefined;
}

/** The strings a JSX child expression puts on screen: itself, or a branch of ?:, &&, || or ?? (not a condition, not
 *  a call's argument). */
function shownStrings(node: ts.Expression): ts.Node[] {
  if (ts.isParenthesizedExpression(node)) return shownStrings(node.expression);
  if (textsOf(node)) return [node];
  if (ts.isConditionalExpression(node)) return [...shownStrings(node.whenTrue), ...shownStrings(node.whenFalse)];
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) return shownStrings(node.right);
    if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) {
      return [...shownStrings(node.left), ...shownStrings(node.right)];
    }
  }
  return [];
}

/** Every literal a reader would meet in one file, as "line: text". */
function literalsIn(path: string, source: string): string[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const lines = source.split("\n");
  const found: string[] = [];
  const reported = new Set<ts.Node>();
  const report = (node: ts.Node, text: string) => {
    if (reported.has(node)) return;
    reported.add(node);
    const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line;
    if (IGNORE.test(lines[line])) return;
    found.push(`${path}:${line + 1}: ${JSON.stringify(text.trim())}`);
  };

  const visit = (node: ts.Node) => {
    // A string shown as a JSX child is JSX text in all but syntax: one word is enough.
    if (ts.isJsxExpression(node) && node.expression && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) {
      for (const shown of shownStrings(node.expression)) {
        const texts = textsOf(shown)!;
        if (texts.some((t) => /\p{L}/u.test(t))) report(shown, texts.join("…"));
      }
    }
    if (ts.isJsxText(node)) {
      if (/\p{L}/u.test(node.text)) report(node, node.text);
      return;
    }
    if (ts.isJsxAttribute(node) && node.initializer) {
      const name = attributeName(node);
      if (CLASS_ATTRIBUTES.has(name)) return; // class names, however they are put together
      const value = ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer;
      if (READ_ATTRIBUTES.has(name) && value) {
        const texts = textsOf(value);
        if (texts && texts.some((t) => /\p{L}/u.test(t))) report(node, texts.join("…"));
        if (texts) return;
      }
    }
    const texts = textsOf(node);
    if (texts) {
      const attribute = enclosingAttribute(node);
      const inClass = attribute && CLASS_ATTRIBUTES.has(attributeName(attribute));
      if (!inClass && !insideSkippedCall(node) && holdsWords(texts)) {
        report(node, texts.join("…"));
      }
      if (!ts.isTemplateExpression(node)) return;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

function scan(): Map<string, string[]> {
  return new Map(sourceFiles().map(([p, text]) => [p, literalsIn(p, text)]));
}

test("no converted file holds a literal a reader would meet", () => {
  const files = scan();
  // The scan sees the real tree: the entry, a page, a component; never a test, src/test/ or src/i18n/.
  expect([...files.keys()]).toEqual(expect.arrayContaining(["main.tsx", "pages/LoginPage.tsx", "components/Layout.tsx"]));
  expect([...files.keys()].filter((p) => /\.test\.|^test\/|^i18n\/|^api\/types\.ts$/.test(p))).toEqual([]);
  const left = [...files].filter(([p]) => !PENDING.has(p)).flatMap(([, found]) => found);
  expect(left).toEqual([]);
});

test("every file still on the PENDING list holds a literal, so the list shrinks as pages are converted", () => {
  const files = scan();
  const stale = [...PENDING].filter((p) => !files.has(p) || files.get(p)!.length === 0);
  expect(stale, "take these off PENDING in src/i18n/literals.test.ts").toEqual([]);
});

describe("what the guard catches", () => {
  test("JSX text, a read attribute and a sentence in code", () => {
    const found = literalsIn(
      "x.tsx",
      [
        "const a = <p>Hello</p>;",
        'const b = <input placeholder="Name" />;',
        'const c = "Two words";',
        "const d = `Hi ${name} there`;",
        'const e = <i aria-label={"Close"} />;',
        "const f = <Field label={`Day ${n}`} />;",
      ].join("\n"),
    );
    expect(found.map((f) => f.split(":")[1])).toEqual(["1", "2", "3", "4", "5", "6"]);
  });

  test("not class names, paths, developer errors, imports, one-word codes or ignored lines", () => {
    const found = literalsIn(
      "x.tsx",
      [
        'import x from "some module";',
        'const a = <p className="btn btn-primary">{t("k")}</p>;',
        "const b = <p className={`shell ${s} menu-open`} />;",
        'const c = <p className={on ? "a b" : "c d"} />;',
        'const d = apiFetch("/api/me/meal-options?meal=lunch x");',
        'throw new Error("useAuth must be used inside AuthProvider");',
        'const e = "senior";',
        'const f = "Two words"; // i18n-ignore: a fixture',
        "const g = <p>{name} · 12:00</p>;",
      ].join("\n"),
    );
    expect(found).toEqual([]);
  });

  test("a one-word string shown as a JSX child, through ?:, &&, || or ??", () => {
    const found = literalsIn(
      "x.tsx",
      [
        'const a = <p>{busy ? "Saving" : "Save"}</p>;',
        'const b = <p>{count && "Done"}</p>;',
        'const c = <p>{name || "Nobody"}</p>;',
        'const d = <p>{name ?? `Nobody`}</p>;',
        'const e = <p>{"Hello"}</p>;',
        'const f = <p>{(ok ? "Yes" : "No")}</p>;',
      ].join("\n"),
    );
    expect(found.map((f) => f.split(":")[1])).toEqual(["1", "1", "2", "3", "4", "5", "6", "6"]);
  });

  test("not a one-word code inside a JSX child that is not shown: a call's argument, a comparison", () => {
    const found = literalsIn(
      "x.tsx",
      [
        'const a = <p>{t(busy ? "a.saving" : "a.save")}</p>;',
        'const b = <p>{mode === "senior" && t("k")}</p>;',
        'const c = <p>{open ? <b>{t("k")}</b> : null}</p>;',
        'const d = <p>{"07:00"}</p>;',
      ].join("\n"),
    );
    expect(found).toEqual([]);
  });

  test("an i18n-ignore without a reason does not count", () => {
    expect(literalsIn("x.ts", 'const f = "Two words"; // i18n-ignore:')).toHaveLength(1);
  });
});
