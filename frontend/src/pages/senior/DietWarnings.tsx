// What a dish has that the senior's diet notes say no to, in words with an icon, on the caution tint. A warning
// never blocks an order: the confirm step repeats it and says the senior can still order the dish.
import type { DietWarning } from "../../api/types";
import { IconAlert } from "../../components/icons";

const WARNING_WORD: Record<DietWarning, string> = {
  has_beef: "Has beef. Your notes say no beef",
  has_pork: "Has pork. Your notes say no pork",
  not_soft: "Not soft food",
  not_less_oil_salt: "Not less oil and salt",
};

/** The codes we have words for; an unknown one is left out, never shown as a code. */
export function knownWarnings(codes: DietWarning[]): DietWarning[] {
  return codes.filter((c) => c in WARNING_WORD);
}

function Lines({ codes, Item }: { codes: DietWarning[]; Item: "li" | "span" }) {
  return (
    <>
      {codes.map((c) => (
        <Item key={c} className="diet-warning" role={Item === "span" ? "listitem" : undefined}>
          <IconAlert />
          {WARNING_WORD[c]}
        </Item>
      ))}
    </>
  );
}

/** Under a dish's name, inside its pick-row button: spans only, since a button holds phrasing content. */
export function DishWarnings({ codes }: { codes: DietWarning[] }) {
  const known = knownWarnings(codes);
  if (known.length === 0) return null;
  return (
    <span className="diet-warnings" role="list">
      <Lines codes={known} Item="span" />
    </span>
  );
}

/** On the confirm step, above the order button. */
export function ConfirmWarnings({ codes }: { codes: DietWarning[] }) {
  const known = knownWarnings(codes);
  if (known.length === 0) return null;
  return (
    <div className="diet-note" role="group" aria-label="About your diet notes">
      <ul className="diet-warnings">
        <Lines codes={known} Item="li" />
      </ul>
      <p className="diet-note-ok">You can still order it</p>
    </div>
  );
}
