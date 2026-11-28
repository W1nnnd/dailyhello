import { render } from "@testing-library/react";

import { expectNoEnglish } from "./chinese";

function page(html: string, htmlLang: string) {
  document.documentElement.lang = htmlLang;
  const { container } = render(<div dangerouslySetInnerHTML={{ __html: html }} />);
  return container;
}

test("a page rendered in English fails, whatever it shows", () => {
  const container = page("<p>你好</p>", "en");
  expect(() => expectNoEnglish(container)).toThrow();
});

test("a Chinese page with only Chinese passes", () => {
  expectNoEnglish(page("<p>你好</p><button aria-label='关闭'>关闭</button>", "zh-Hans"));
});

test("English text and attributes on a Chinese page are caught", () => {
  expect(() => expectNoEnglish(page("<p>Sign out</p>", "zh-Hans"))).toThrow();
  expect(() => expectNoEnglish(page("<input placeholder='Name' />", "zh-Hans"))).toThrow();
});

test("an element marked lang=en inside the page is skipped, but English beside it is still caught", () => {
  expectNoEnglish(page("<button lang='en' aria-label='Switch to English'>English</button><p>你好</p>", "zh-Hans"));
  expect(() =>
    expectNoEnglish(page("<button lang='en' aria-label='Switch to English'>English</button><p>Sign out</p>", "zh-Hans")),
  ).toThrow();
});

test("a lang=en wrapper around the container does not excuse what is inside", () => {
  document.documentElement.lang = "zh-Hans";
  const { container } = render(
    <div lang="en">
      <section data-testid="page">
        <p>Sign out</p>
      </section>
    </div>,
  );
  expect(() => expectNoEnglish(container.querySelector("section")!)).toThrow();
});

test("names the test allows are not English left over", () => {
  expectNoEnglish(page("<p>Tan Ah Mei 已报平安，5 kg 米</p>", "zh-Hans"), ["Tan Ah Mei"]);
});
