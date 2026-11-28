// Test helper for pages rendered in Chinese: what a reader meets must hold no English left over.
//
// "What a reader meets" is the visible text and the four attributes a person hears or sees: aria-label, placeholder,
// title and alt. Any run of two or more Latin letters fails, except the product name, a few units, and the names a
// test passes in `allow` (people, centres, addresses: data, never translated). Text inside an element marked with a
// non-Chinese `lang` (the language switch's "English") is in that language on purpose and is skipped.

const BUILT_IN = ["DailyHello", "kg", "L", "SMS"];
const ATTRIBUTES = ["aria-label", "placeholder", "title", "alt"];

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function inOtherLanguage(el: Element | null): boolean {
  const marked = el?.closest("[lang]");
  return !!marked && !marked.getAttribute("lang")!.toLowerCase().startsWith("zh");
}

function hidden(el: Element | null): boolean {
  return !!el?.closest("script, style, template, [hidden]");
}

/** Fails with every leftover English string and where it was found. */
export function expectNoEnglish(container: HTMLElement, allow: string[] = []): void {
  // Longest first, so "Tan Ah Mei" is taken out before "Tan".
  const allowed = [...BUILT_IN, ...allow].sort((a, b) => b.length - a.length);
  const strip = (text: string) =>
    allowed.reduce((rest, word) => rest.replace(new RegExp(`(?<![A-Za-z])${escape(word)}(?![A-Za-z])`, "g"), " "), text);
  const found: string[] = [];
  const check = (text: string, where: string) => {
    if (/[A-Za-z]{2,}/.test(strip(text))) found.push(`${where}: ${JSON.stringify(text.trim())}`);
  };

  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (hidden(parent) || inOtherLanguage(parent)) continue;
    check(node.textContent ?? "", `text in <${parent?.tagName.toLowerCase()}>`);
  }
  for (const el of [container, ...Array.from(container.querySelectorAll("*"))]) {
    if (hidden(el) || inOtherLanguage(el)) continue;
    for (const name of ATTRIBUTES) {
      const value = el.getAttribute(name);
      if (value) check(value, `${name} of <${el.tagName.toLowerCase()}>`);
    }
  }
  expect(found, "English left on a Chinese page").toEqual([]);
}
