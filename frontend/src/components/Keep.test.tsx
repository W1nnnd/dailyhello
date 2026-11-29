import { render } from "@testing-library/react";

import { LanguageProvider } from "../i18n";
import type { Lang } from "../i18n";
import Keep, { ItemName, Words } from "./Keep";

function units(lang: Lang, text: string): string[] {
  const { container } = render(
    <LanguageProvider initial={lang}>
      <p>
        <Keep text={text} />
      </p>
    </LanguageProvider>,
  );
  return Array.from(container.querySelectorAll(".nobreak")).map((e) => e.textContent ?? "");
}

test("in Chinese a bracket, a '× 2' and a number with its measure word each stay whole", () => {
  expect(units("zh", "成人纸尿片（包） × 2 已备好")).toEqual(["（包）", "× 2"]);
  expect(units("zh", "白米（5 公斤）")).toEqual(["（5 公斤）"]);
  expect(units("zh", "这个月您还可以申请 2 件")).toEqual(["2 件"]);
  expect(units("zh", "距离 80 米")).toEqual(["80 米"]);
});

test("English text is left as it is", () => {
  expect(units("en", "Adult diapers (pack) × 2")).toEqual([]);
});

// --- Task 9: a band's Chinese lead breaks between words, never inside one -----------------------------------------

/** The pieces a line may break between, as `Words` renders them (a <wbr> between two pieces). */
function pieces(lang: Lang, text: string): string[] {
  const { container } = render(
    <LanguageProvider initial={lang}>
      <p>
        <Words text={text} />
      </p>
    </LanguageProvider>,
  );
  const p = container.querySelector("p")!;
  expect(p.textContent).toBe(text); // the words themselves are untouched
  return p.innerHTML.split("<wbr>");
}

test("in Chinese a line may break between words, never inside a glossary word or before a closing mark", () => {
  const away = pieces("zh", "这些日子不会请您报平安");
  expect(away.length).toBeGreaterThan(2);
  expect(away).toContain("报平安"); // 报平安 is one word, whatever the segmenter says
  const credit = pieces("zh", "您本周的餐费额度还剩 $21.50");
  expect(credit.some((p) => p.includes("餐费额度"))).toBe(true);
  expect(credit.join("|")).not.toMatch(/\|\$|\|21|21\.\||\|\.50/); // the amount is never cut
  const items = pieces("zh", "这些是大家捐给中心的物资，您可以申请");
  expect(items.every((p) => !/^[，。、；：？！）]/.test(p))).toBe(true); // no line starts with a closing mark
  expect(items.some((p) => p.endsWith("物资，"))).toBe(true);
  expect(pieces("zh", "您已在 08:31 报平安").join("|")).not.toMatch(/08\||\|:|:\||\|31/);
});

test("English is left as it is", () => {
  expect(pieces("en", "We will not ask you to check in on these days")).toEqual([
    "We will not ask you to check in on these days",
  ]);
});

test("a unit stays whole among the words: '2 件' is never cut from its number", () => {
  const share = pieces("zh", "这个月您还可以申请 2 件");
  expect(share.length).toBeGreaterThan(2);
  expect(share[share.length - 1]).toContain('<span class="nobreak">2 件</span>');
});

test("a particle that cannot start a line stays with the word before it: 的, 了, 地, 得, 吗, 呢", () => {
  const items = pieces("zh", "这些是大家捐给中心的物资，您可以申请");
  expect(items.some((p) => /^[的了地得吗呢]/.test(p))).toBe(false);
  expect(items.some((p) => p.endsWith("中心的"))).toBe(true);
  expect(pieces("zh", "这个月您的份额已领完").some((p) => /^[的了地得吗呢]/.test(p))).toBe(false);
  expect(pieces("zh", "含牛肉。您的备注写了不吃牛肉").some((p) => /^[的了地得吗呢]/.test(p))).toBe(false);
});

// --- Task 10: an item's name keeps its unit with the word before it ----------------------------------------------

function glued(lang: Lang, text: string): { text: string; whole: string[] } {
  const { container } = render(
    <LanguageProvider initial={lang}>
      <p>
        <ItemName text={text} />
      </p>
    </LanguageProvider>,
  );
  const p = container.querySelector("p")!;
  return { text: p.textContent ?? "", whole: Array.from(p.querySelectorAll(":scope > .nobreak")).map((e) => e.textContent ?? "") };
}

test("an item's name keeps its unit (and a '× 2') with the word before it, in both languages", () => {
  expect(glued("en", "Wet wipes (pack)")).toEqual({ text: "Wet wipes (pack)", whole: ["wipes (pack)"] });
  expect(glued("en", "Adult diapers (pack) × 2")).toEqual({ text: "Adult diapers (pack) × 2", whole: ["diapers (pack) × 2"] });
  expect(glued("zh", "成人纸尿片（包）")).toEqual({ text: "成人纸尿片（包）", whole: ["成人纸尿片（包）"] });
  expect(glued("zh", "白米（5 公斤） × 1")).toEqual({ text: "白米（5 公斤） × 1", whole: ["白米（5 公斤） × 1"] });
  expect(glued("en", "Electric kettle")).toEqual({ text: "Electric kettle", whole: [] });
});

// --- Task 10, fix round 1: a date kept whole among the words -------------------------------------------------------

test("Words keeps a date whole, in either language, and leaves the words unchanged", () => {
  for (const [lang, text, day] of [
    ["zh", "谢谢您。请在 2026年12月1日把物资送到中心", "2026年12月1日"],
    ["en", "Thank you. Please bring it to the centre on 1 Dec 2026", "1 Dec 2026"],
  ] as const) {
    const { container, unmount } = render(
      <LanguageProvider initial={lang}>
        <p>
          <Words text={text} whole={day} />
        </p>
      </LanguageProvider>,
    );
    const p = container.querySelector("p")!;
    expect(p.textContent).toBe(text);
    expect(Array.from(p.querySelectorAll(".nobreak")).map((e) => e.textContent)).toContain(day);
    unmount();
  }
});

// --- Final review: a heading's words in spans, so its name has no spaces -------------------------------------------

test("for a heading, Words keeps each word in a span that does not break, with no <wbr>; English is left as it is", () => {
  const heading = (lang: Lang, text: string) => {
    const { container, unmount } = render(
      <LanguageProvider initial={lang}>
        <h1>
          <Words text={text} heading />
        </h1>
      </LanguageProvider>,
    );
    const h1 = container.querySelector("h1")!;
    const result = {
      text: h1.textContent,
      wbr: h1.querySelectorAll("wbr").length,
      words: Array.from(h1.querySelectorAll(":scope > .nobreak")).map((w) => w.textContent),
    };
    unmount();
    return result;
  };
  const zh = heading("zh", "现在有 1 位长者需要跟进");
  expect(zh.text).toBe("现在有 1 位长者需要跟进");
  expect(zh.wbr).toBe(0);
  expect(zh.words.join("")).toBe("现在有 1 位长者需要跟进");
  expect(zh.words).toContain("长者");
  expect(heading("en", "1 senior needs follow-up now")).toEqual({ text: "1 senior needs follow-up now", wbr: 0, words: [] });
});
