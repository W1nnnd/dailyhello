// In Chinese, keeps a unit on one line: a bracket ("白米（5 公斤）"), a "× 2" and a number with its measure word
// ("2 件", "80 米"). A Chinese line may break between any two characters, so without this a unit can be cut in two.
// English text is returned as it is.
import { Fragment } from "react";

import { useI18n } from "../i18n";

const UNIT = /（[^）]*）|× ?\d+|\d+ ?[件道个天米]/g;

export default function Keep({ text }: { text: string }) {
  const { lang } = useI18n();
  if (lang !== "zh") return <>{text}</>;
  const parts: (string | { unit: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(UNIT)) {
    if (m.index! > last) parts.push(text.slice(last, m.index));
    parts.push({ unit: m[0] });
    last = m.index! + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return (
    <>
      {parts.map((p, i) =>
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
