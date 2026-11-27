// The app asks no other host for anything: no font service, no script or style from elsewhere. (The constraint is
// "no third-party service beyond Render, Neon and GitHub Actions"; a font host would also learn of every page load.)
import page from "../index.html?raw";
import entry from "./main.tsx?raw";

const styles = import.meta.glob<string>("./styles/*.css", { query: "?raw", import: "default", eager: true });

test("the page and its stylesheets load nothing from another host", () => {
  expect(page).not.toMatch(/https?:\/\//); // no absolute URL at all: no font link, no preconnect
  expect(page).not.toMatch(/\/\/[a-z0-9.-]+\.[a-z]{2,}/i); // nor a protocol-relative one
  expect(Object.keys(styles).length).toBeGreaterThan(5);
  for (const [file, css] of Object.entries(styles)) {
    expect(css.length, file).toBeGreaterThan(100); // the real file, not a test stub
    expect(css, file).not.toMatch(/@import/);
    expect(css, file).not.toMatch(/url\(\s*["']?(https?:)?\/\//);
  }
});

test("Inter is served by the app: imported once in the entry, and first in the font token", () => {
  expect(entry.match(/@fontsource-variable\/inter/g)).toHaveLength(1);
  expect(styles["./styles/tokens.css"]).toMatch(/--font-sans:\s*"Inter Variable",/);
});
