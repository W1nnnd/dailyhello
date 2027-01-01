// Optional companion to check-rehearsal.cjs. It performs the same writes on the local rehearsal only.
const run = require("./check-rehearsal.cjs");
const { mkdirSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const dest = path.join(__dirname, "../output/playwright/story");
mkdirSync(dest, { recursive: true });
const measurements = [];
let step = 0;

async function inspect(page, role, caption) {
  const number = String(++step).padStart(2, "0");
  const original = page.viewportSize();
  for (const [width, height] of [[1440, 900], [768, 1024], [390, 844]]) {
    const file = number + "-" + width + ".png";
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(dest, file), animations: "disabled" });
    const metrics = await page.evaluate(() => {
      const large = !!document.querySelector(".shell.senior");
      const min = large ? 60 : 44;
      const inLayout = (el) => el.offsetWidth && el.offsetHeight && !el.closest(".visually-hidden");
      const controls = Array.from(document.querySelectorAll("a[href],button,input,select,textarea")).filter(inLayout);
      const small = controls.filter(el => el.offsetHeight < min || el.offsetWidth < min)
        .map(el => [el.tagName, el.className, el.offsetWidth, el.offsetHeight]);
      const boxes = controls.filter(el => el.matches("button.btn,button.tab") && getComputedStyle(el).justifyContent === "center");
      // The Back chevron has deliberate optical padding (senior.css). Review it visually.
      const optical = boxes.filter(el => el.matches(".btn-back")).length;
      const offCentre = boxes.filter(el => !el.matches(".btn-back")).filter(el => {
        const style = getComputedStyle(el);
        const different = (a,b) => Math.abs(parseFloat(a) - parseFloat(b)) > 1;
        return different(style.paddingLeft, style.paddingRight) || different(style.paddingTop, style.paddingBottom);
      }).map(el => el.className);
      return { extra: document.documentElement.scrollWidth - innerWidth, min, small, centredButtons: boxes.length, optical, offCentre };
    });
    measurements.push({ file, role, caption, ...metrics });
    if (metrics.extra || metrics.small.length || metrics.offCentre.length) console.warn(file, metrics);
  }
  await page.setViewportSize(original);
}
run(inspect).then(() => {
  writeFileSync(path.join(dest, "measurements.json"), JSON.stringify(measurements, null, 2) + "\n");
  console.log(measurements.length, "captures in", dest);
  if (measurements.some(m => m.extra || m.small.length || m.offCentre.length)) process.exitCode = 1;
}).catch(err => { console.error(err); process.exitCode = 1; });
