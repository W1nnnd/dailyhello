// Colour rules that live in the stylesheets (docs/design-system.md, "Warmth and pictures"): what a tint means, and the
// contrast of the words that sit on one. Read from the real files, with each token resolved to its hex value.
import { render } from "@testing-library/react";
import { createElement } from "react";

import { BlockSunrise } from "../components/pictures";
import type { TimeOfDay } from "../utils/time";
import base from "./base.css?raw";
import senior from "./senior.css?raw";
import tokens from "./tokens.css?raw";

const root = tokens.slice(tokens.indexOf(":root {"), tokens.indexOf("\n}", tokens.indexOf(":root {")));
const declared = new Map(Array.from(root.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g), (m) => [m[1], m[2].trim()]));

/** A token's hex value, following `var(--other)` to the end. */
function hex(value: string): string {
  const v = value.match(/^var\((--[a-z0-9-]+)\)$/);
  if (!v) return value.toLowerCase();
  const next = declared.get(v[1]);
  if (!next) throw new Error(`${v[1]} is not declared in tokens.css`);
  return hex(next);
}

function luminance(colour: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(colour.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(hex(a)), luminance(hex(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The declarations of the rule whose selector is exactly `selector`. */
function rule(stylesheet: string, selector: string): Record<string, string> {
  const css = stylesheet.replace(/\/\*[\s\S]*?\*\//g, ""); // without its comments
  const at = css.search(new RegExp(`(^|\\})\\s*${selector.replace(/[.*]/g, "\\$&")}\\s*\\{`));
  if (at < 0) return {};
  const body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", css.indexOf("{", at)));
  return Object.fromEntries(Array.from(body.matchAll(/([a-z-]+):\s*([^;]+);/g), (m) => [m[1], m[2].trim()]));
}

test("the morning sky is no service's tint, so a band of the morning never looks like the meal tile beside it", () => {
  const services = ["--service-meal-bg", "--service-goods-bg", "--service-away-bg", "--service-visit-bg"];
  const morning = hex("var(--sky-morning-bg)");
  expect(services.map((s) => hex(`var(${s})`))).not.toContain(morning);
  expect(morning).toBe(hex("var(--color-tint-yellow)")); // a pale dawn
});

test.each<TimeOfDay>(["morning", "day", "evening"])("no block of the %s scene is painted the colour of its sky", (time) => {
  const { container } = render(createElement(BlockSunrise, { time }));
  const [sky, ...shapes] = Array.from(container.querySelectorAll("svg > rect, svg > g > path[fill-rule]"));
  const blocks = shapes.map((s) => hex(s.getAttribute("fill")!));
  expect(blocks).toHaveLength(3);
  expect(blocks).not.toContain(hex(sky.getAttribute("fill")!));
});

test("an alert at the senior scale reaches the 7:1 of senior text on its own ground", () => {
  const plain = rule(base, ".alert");
  const senior = { ...plain, ...rule(base, ".senior .alert") };
  expect(contrast(senior.color, senior.background)).toBeGreaterThanOrEqual(7);
  // The standard scale keeps its own colours, at the 4.5:1 of the other pages.
  expect(contrast(plain.color, plain.background)).toBeGreaterThanOrEqual(4.5);
});

test("a senior's field error reaches 7:1 on white and on the page's ground", () => {
  expect(contrast("var(--error-ink-senior)", "var(--color-canvas)")).toBeGreaterThanOrEqual(7);
  expect(contrast("var(--error-ink-senior)", "var(--color-ground)")).toBeGreaterThanOrEqual(7);
});

// Task 9, fix round 1: a senior's done or waiting line ("You asked for Rice (5 kg bag)") is senior text on its tint.
test.each(["ok", "waiting", "away"])("the title of a %s state at the senior scale reaches 7:1 on its tint", (state) => {
  const css = senior.replace(/\/\*[\s\S]*?\*\//g, "");
  const blocks = Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g), (m) => ({ selectors: m[1].split(",").map((x) => x.trim()), body: m[2] }));
  const colourOf = (selector: string) =>
    blocks.filter((b) => b.selectors.includes(selector)).map((b) => b.body.match(/(?:^|;|\s)color:\s*([^;]+);/)?.[1].trim()).filter(Boolean).pop();
  const title = colourOf(`.state-${state} .checked-in-title`) ?? colourOf(".checked-in-title");
  expect(title).toBeDefined();
  expect(contrast(title!, `var(--state-${state}-bg)`)).toBeGreaterThanOrEqual(7);
});
