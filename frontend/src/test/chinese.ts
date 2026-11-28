// Test helper for pages rendered in Chinese: what a reader meets must hold no English left over.
//
// "What a reader meets" is the visible text and the four attributes a person hears or sees: aria-label, placeholder,
// title and alt. Any run of two or more Latin letters fails, except the product name, a few units, and the names a
// test passes in `allow` (people, centres, addresses: data, never translated). The document must be in Chinese
// (<html lang="zh-Hans">), or the check fails. Inside the container, an element marked with a non-Chinese `lang`
// (the language switch's "English") is in that language on purpose and is skipped.

const BUILT_IN = ["DailyHello", "kg", "L", "SMS"];
const ATTRIBUTES = ["aria-label", "placeholder", "title", "alt"];

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Inside `container`, the nearest element marked with a `lang` says another language. Ancestors of the container
 *  (<html lang> among them) never count: the page itself must be Chinese. */
function inOtherLanguage(el: Element | null, container: HTMLElement): boolean {
  for (let n = el; n && n !== container.parentElement; n = n.parentElement) {
    const lang = n.getAttribute("lang");
    if (lang !== null) return !lang.toLowerCase().startsWith("zh");
  }
  return false;
}

function hidden(el: Element | null): boolean {
  return !!el?.closest("script, style, template, [hidden]");
}

/** Fails with every leftover English string and where it was found. */
export function expectNoEnglish(container: HTMLElement, allow: string[] = []): void {
  // A page on screen in English is the very case this exists to catch.
  expect(document.documentElement.lang, "the page is not in Chinese (<html lang>)").toMatch(/^zh/i);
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
    if (hidden(parent) || inOtherLanguage(parent, container)) continue;
    check(node.textContent ?? "", `text in <${parent?.tagName.toLowerCase()}>`);
  }
  for (const el of [container, ...Array.from(container.querySelectorAll("*"))]) {
    if (hidden(el) || inOtherLanguage(el, container)) continue;
    for (const name of ATTRIBUTES) {
      const value = el.getAttribute(name);
      if (value) check(value, `${name} of <${el.tagName.toLowerCase()}>`);
    }
  }
  expect(found, "English left on a Chinese page").toEqual([]);
}

/** A `getByText` matcher for a line whose units are kept together in their own spans (components/Keep): the element
 *  whose whole text is `text`, however it is split. */
export function whole(text: string) {
  return (_content: string, el: Element | null) =>
    !!el && el.textContent === text && !Array.from(el.children).some((c) => c.textContent === text);
}
