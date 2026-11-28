// The app runs on the phones seniors and their families already have, older iPhones among them. A runtime API that an
// older Safari lacks throws when the page draws (Object.hasOwn came in Safari 15.4), and Vite does not polyfill
// runtime APIs, only syntax. This guard reads every non-test source and fails on the newer calls we have met.
const SOURCES = import.meta.glob<string>(["./**/*.ts", "./**/*.tsx", "!./**/*.test.ts", "!./**/*.test.tsx", "!./test/**"], {
  query: "?raw",
  import: "default",
  eager: true,
});

// Each with the Safari version that brought it: all after Safari 15.3.
const NEWER = [
  [/\bObject\.hasOwn\(/, "Object.hasOwn (Safari 15.4)"],
  [/\.at\(-?[\w.]+\)/, "Array/String .at() (Safari 15.4)"],
  [/\bstructuredClone\(/, "structuredClone (Safari 15.4)"],
  [/\.findLast(Index)?\(/, ".findLast() (Safari 15.4)"],
  [/\.(toSorted|toReversed|toSpliced)\(/, "change-array-by-copy (Safari 16)"],
  [/\bObject\.groupBy\(|\bMap\.groupBy\(/, "groupBy (Safari 17.4)"],
  [/\bPromise\.withResolvers\(/, "Promise.withResolvers (Safari 17.4)"],
  [/\bcrypto\.randomUUID\(/, "crypto.randomUUID (Safari 15.4)"],
] as const;

test("no source calls a runtime API that an iPhone on Safari 15.3 or older lacks", () => {
  expect(Object.keys(SOURCES).length).toBeGreaterThan(50);
  const found = Object.entries(SOURCES).flatMap(([file, text]) =>
    text.split("\n").flatMap((line, i) => NEWER.filter(([re]) => re.test(line)).map(([, what]) => `${file}:${i + 1} ${what}`)),
  );
  expect(found).toEqual([]);
});

test("the word segmenter is used only behind a check that the browser has it", () => {
  const uses = Object.entries(SOURCES).filter(([, text]) => /Intl\.Segmenter/.test(text));
  for (const [file, text] of uses) expect(text, file).toMatch(/typeof Intl\.Segmenter (===|!==) "function"/);
});
