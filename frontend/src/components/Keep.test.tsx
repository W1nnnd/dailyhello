import { render } from "@testing-library/react";

import { LanguageProvider } from "../i18n";
import type { Lang } from "../i18n";
import Keep from "./Keep";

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
