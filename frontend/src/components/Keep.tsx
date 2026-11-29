// In Chinese, keeps a unit on one line: a bracket ("白米（5 公斤）"), a "× 2" and a number with its measure word
// ("2 件", "80 米"). A Chinese line may break between any two characters, so without this a unit can be cut in two.
// English text is returned as it is. `Words`, below, does the opposite job for a box that breaks only at spaces and
// punctuation (`word-break: keep-all`): it marks where a line may break between two words.
import { Fragment } from "react";

import { useI18n, ZH_WHOLE_WORDS } from "../i18n";

const UNIT = /（[^）]*）|× ?\d+|\d+ ?[件道个天米]/g;

/** The text in pieces: a unit (kept on one line) or plain text. */
function units(text: string): (string | { unit: string })[] {
  const parts: (string | { unit: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(UNIT)) {
    if (m.index! > last) parts.push(text.slice(last, m.index));
    parts.push({ unit: m[0] });
    last = m.index! + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function Units({ text }: { text: string }) {
  return (
    <>
      {units(text).map((p, i) =>
        typeof p === "string" ? (
          <Fragment key={i}>{p}</Fragment>
        ) : (
          <span key={i} className="nobreak">
            {p.unit}
          </span>
        ),
      )}
    </>
  );
}

export default function Keep({ text }: { text: string }) {
  const { lang } = useI18n();
  if (lang !== "zh") return <>{text}</>;
  return <Units text={text} />;
}

const HAN = /[\u3400-\u9fff]/;
const CLOSING = /[，。、；：？！）」』》]/; // a line may break after one of these, never before it
const PARTICLE = /[的了地得吗呢]/; // never starts a line: it stays with the word before it ("中心的 / 物资")
// One segmenter for the whole app (made once); none in a browser without it (Words then keeps the text whole).
const SEGMENTER = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("zh-Hans", { granularity: "word" }) : null;

/** Where a Chinese line may break: between two words the browser's word segmenter finds (and after a closing mark),
 *  never inside a glossary word or a unit (Keep), never before a particle, never next to a number, a Latin word or a
 *  space (those keep their own rules). */
function wordBreaks(segmenter: Intl.Segmenter, text: string): number[] {
  const inside = new Set<number>();
  const hold = (at: number, length: number) => {
    for (let k = at + 1; k < at + length; k++) inside.add(k);
  };
  for (const word of ZH_WHOLE_WORDS) {
    for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + 1)) hold(at, word.length);
  }
  for (const m of text.matchAll(UNIT)) hold(m.index!, m[0].length);
  return [...segmenter.segment(text)]
    .map((s) => s.index)
    .filter((at) => at > 0 && !inside.has(at) && !PARTICLE.test(text[at]))
    .filter((at) => HAN.test(text[at]) && (HAN.test(text[at - 1]) || CLOSING.test(text[at - 1])));
}

/**
 * In Chinese, a line may break only between words. With `word-break: keep-all` (a band's lead and status lines) the
 * browser breaks only at spaces and punctuation, so a clause wider than its box used to be cut anywhere ("报平 / 安");
 * this puts a <wbr> between its words, so it is cut between them instead, and keeps each unit whole as Keep does.
 * The words themselves are unchanged (a test reads them whole). English, and a browser without a word segmenter, get
 * the text as it is (with its units kept, in Chinese). `whole`, a part of the text such as a date, is kept on one line
 * in either language.
 * `heading`: for a heading's text, each word is kept on one line in its own span instead (no `keep-all` on it), and a
 * line breaks between two spans. A <wbr> would put a space between the words of the heading's accessible name (in
 * Chrome and in the tests' DOM: "现在 有 1 位 长者"); spans leave it whole.
 */
export function Words({ text, whole, heading = false }: { text: string; whole?: string; heading?: boolean }) {
  const { lang } = useI18n();
  const at = whole ? text.indexOf(whole) : -1;
  if (whole && at !== -1) {
    // `whole` (a date: "2026年12月1日", "1 Dec 2026") stays on one line; the words around it break as words. In Chinese a
    // line may still break between it and a word beside it.
    const before = text.slice(0, at);
    const after = text.slice(at + whole.length);
    const joins = (a: string, b: string) => lang === "zh" && HAN.test(a) && HAN.test(b);
    return (
      <>
        {before && <Words text={before} />}
        {joins(before.slice(-1), whole[0]) && <wbr />}
        <span className="nobreak">{whole}</span>
        {joins(whole.slice(-1), after[0] ?? "") && <wbr />}
        {after && <Words text={after} />}
      </>
    );
  }
  if (lang !== "zh") return <>{text}</>;
  if (!SEGMENTER) return <Units text={text} />;
  const cuts = [0, ...wordBreaks(SEGMENTER, text), text.length];
  if (heading)
    return (
      <>
        {cuts.slice(1).map((end, i) => (
          <span key={i} className="nobreak">
            <Units text={text.slice(cuts[i], end)} />
          </span>
        ))}
      </>
    );
  return (
    <>
      {cuts.slice(1).map((end, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          <Units text={text.slice(cuts[i], end)} />
        </Fragment>
      ))}
    </>
  );
}

// The last word of an item's name with its unit, and any "× 2" after it: "diapers (pack) × 2", "白米（5 公斤）".
const NAME_UNIT = /\S+\s?[（(][^）)]*[）)](?:\s?× ?\d+)?$/;

/**
 * An item's name, in either language, with its unit kept on one line with the word before it, so a unit never starts
 * a line on its own ("Wet wipes / (pack)", "湿纸巾 / （包）"): "Wet / wipes (pack)" at worst. A name with no unit is
 * shown as Keep shows it. The words are unchanged (a test reads them whole).
 */
export function ItemName({ text }: { text: string }) {
  const found = NAME_UNIT.exec(text);
  if (!found) return <Keep text={text} />;
  const head = text.slice(0, found.index);
  return (
    <>
      {head && <Keep text={head} />}
      <span className="nobreak">{found[0]}</span>
    </>
  );
}
