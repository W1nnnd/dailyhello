// The language switch: one button that names the other language in that language's own words ("中文" on an
// English page, "English" on a Chinese one), marked with its `lang` so it is read in that language.
import { Lang, LANGS, useI18n } from "../i18n";
import { IconGlobe } from "./icons";

// Each language's own words for "switch to me": they are not translations of each other, so not in the dictionaries.
const SWITCH_TO: Record<Lang, string> = {
  en: "Switch to English", // i18n-ignore: English's own words, shown on a Chinese page
  zh: "切换到中文",
};

/** `senior` gives it the senior pages' outlined 60px look, the one outlined button of the bar (Sign out beside it
 *  is plain text); elsewhere it is a quiet 48px ghost button. */
export default function LanguageSwitch({ senior = false }: { senior?: boolean }) {
  const { lang, setLang } = useI18n();
  const other = LANGS.find((l) => l.code !== lang)!;
  return (
    <button
      type="button"
      className={`btn ${senior ? "btn-secondary" : "btn-ghost"} lang-switch`}
      lang={other.htmlLang}
      aria-label={SWITCH_TO[other.code]}
      onClick={() => setLang(other.code)}
    >
      <IconGlobe />
      {other.name}
    </button>
  );
}
