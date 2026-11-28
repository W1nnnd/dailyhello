// The app's two languages: English and Simplified Chinese (Singapore usage).
//
// The words live in two typed dictionaries, en.ts and zh.ts; zh.ts must have exactly en.ts's keys. The language is
// chosen like this: a first visit follows the browser (zh* gives Chinese, anything else English); a choice made
// with the switch is kept in localStorage under dh_lang; once signed in, the account's language wins and is copied
// to dh_lang (AuthProvider calls useAccountLanguage). A switch while signed in is also saved to the account.
// Switching re-renders in place: pages are not remounted, so a half-typed form keeps its text.
import { createContext, MutableRefObject, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import * as time from "../utils/time";
import { en } from "./en";
import { zh } from "./zh";

export type Lang = "en" | "zh";

/** Each language by its own name, as the switch shows it, and its code for <html lang>. */
export const LANGS: readonly { code: Lang; name: string; htmlLang: string }[] = [
  { code: "en", name: "English", htmlLang: "en" },
  { code: "zh", name: "中文", htmlLang: "zh-Hans" },
];

export type Key = keyof typeof en;
export type Params = Record<string, string | number>;

/** A plural pair's base: only a base with both "<base>.one" and "<base>.other" in en.ts. */
export type PluralBase = {
  [K in Key]: K extends `${infer B}.one` ? (`${B}.other` extends Key ? B : never) : never;
}[Key];

/** Where the browser keeps the reader's choice. */
export const LANG_KEY = "dh_lang";

const DICTIONARIES: Record<Lang, Record<Key, string>> = { en, zh };

// Chinese characters, and the full-width punctuation that counts as Chinese when spaces are settled.
const HAN = "\\u3400-\\u9fff";
const CHINESE = `${HAN}\\uff08\\uff09\\uff0c\\u3002\\uff1a\\uff1b\\uff1f\\uff01\\u3001\\u201c\\u201d\\u300c\\u300d`;
const BETWEEN_CHINESE = new RegExp(`([${CHINESE}]) +(?=[${CHINESE}])`, "g");
const HAN_THEN_LATIN = new RegExp(`([${HAN}]) *([A-Za-z0-9])`, "g");
const LATIN_THEN_HAN = new RegExp(`([A-Za-z0-9]) *([${HAN}])`, "g");

/** Settles the spaces of a Chinese sentence once its values are filled in: none between Chinese and Chinese, exactly
 *  one between a Chinese character and an ASCII letter or digit, except inside a date (`2026年12月1日`,
 *  `11月26日至12月3日`). Spaces between Latin words are never touched. The server's `tidy_chinese` is the same rule. */
export function tidyChinese(sentence: string): string {
  return sentence
    .replace(BETWEEN_CHINESE, "$1")
    .replace(HAN_THEN_LATIN, (_whole, han: string, latin: string, at: number, all: string) => {
      const digit = /\d/.test(latin);
      // 至 joins two dates ("11月26日至12月3日") only straight after 日; anywhere else it keeps a space before a date
      const afterDay = han === "至" && at > 0 && all[at - 1] === "日";
      const inDate = digit && (/[年月]/.test(han) || (afterDay && /^\d+[年月]/.test(all.slice(at + han.length).trimStart())));
      return han + (inDate ? "" : " ") + latin;
    })
    .replace(LATIN_THEN_HAN, (_whole, latin: string, han: string) => latin + (/\d/.test(latin) && /[年月日]/.test(han) ? "" : " ") + han);
}

/** The words for `key` in `lang`, with each {name} filled in from `params` (one left unfilled stays as it is). In
 *  Chinese the spaces around filled-in values are settled (`tidyChinese`). */
export function translate(lang: Lang, key: Key, params?: Params): string {
  const text = DICTIONARIES[lang][key];
  const filled = params
    ? text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole))
    : text;
  return lang === "zh" ? tidyChinese(filled) : filled;
}

/** The glossary's Chinese words (and four in our sentences that the word segmenter cuts: 平安, 拨打, 还剩, 捐给). A line
 *  never breaks inside one of them (`Words` in components/Keep.tsx): "报平安" and "餐费额度" stay whole on a band's lead.
 *  The order does not matter: every occurrence of every word is kept whole, the longer ones over the shorter. */
export const ZH_WHOLE_WORDS: readonly string[] = [
  "报平安时段", "每周餐费额度", "活跃乐龄中心", "已询问家属", "家属联系人", "已通知中心", "少油少盐", "不吃牛肉",
  "不吃猪肉", "联系上了", "联系不上", "小贩中心", "餐费额度", "送交日期", "操作记录", "演示时间", "实际时间",
  "手机号码", "已报平安", "未报平安", "我不舒服", "报平安", "我很好", "捐赠者", "已送达", "发件箱", "到期日",
  "平安", "拨打", "还剩", "捐给", "长者", "外出", "家属", "中心", "职员", "义工", "个案", "跟进", "回电", "探访", "任务", "餐食",
  "午餐", "晚餐", "订餐", "订单", "摊位", "餐点", "餐费", "送餐", "派送", "自取", "物资", "申请", "认捐", "库存",
  "批次", "报废", "登录", "退出", "密码", "电邮", "账户", "同意", "备注", "软食",
];

/** A name that comes from data (a dish, a stall): the Chinese name when `lang` is Chinese and there is one, else `name`. */
export function localName(lang: Lang, name: string, nameZh?: string | null): string {
  return lang === "zh" && nameZh ? nameZh : name;
}

/** An item category's name: the dictionary's for a code it knows (`category.<code>`), else the server's `name`. */
export function categoryName(lang: Lang, code: string, name: string): string {
  const key = `category.${code}`;
  return key in en ? translate(lang, key as Key) : name;
}

function isLang(value: unknown): value is Lang {
  return value === "en" || value === "zh";
}

function storedLang(): Lang | null {
  try {
    const value = localStorage.getItem(LANG_KEY);
    return isLang(value) ? value : null;
  } catch {
    return null; // storage blocked: the browser's language decides
  }
}

function remember(lang: Lang): void {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    // storage blocked: the choice lasts until the tab closes
  }
}

function browserLang(): Lang {
  return navigator.language?.toLowerCase().startsWith("zh") ? "zh" : "en";
}

function htmlLangOf(lang: Lang): string {
  return LANGS.find((l) => l.code === lang)!.htmlLang;
}

// The language on screen, for code outside React: api/client.ts sends it as Accept-Language.
let active: Lang = "en";

/** The language on screen now. */
export function currentLang(): Lang {
  return active;
}

function show(lang: Lang): void {
  active = lang;
  document.documentElement.lang = htmlLangOf(lang);
}

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function isField(target: EventTarget | null): target is Field {
  return target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement;
}

/** The app's sentence for the constraint a field fails, or null to keep the browser's own message. */
function validationText(lang: Lang, el: Field): string | null {
  const v = el.validity;
  const input = el as HTMLInputElement;
  if (v.valueMissing) return translate(lang, "common.form.required");
  if (v.typeMismatch && input.type === "email") return translate(lang, "common.form.email");
  if (v.badInput) return translate(lang, "common.form.number");
  if (v.tooShort) return translate(lang, "common.form.too_short", { min: input.minLength });
  if (v.tooLong) return translate(lang, "common.form.too_long", { max: input.maxLength });
  if (v.patternMismatch) return translate(lang, "common.form.pattern");
  if (v.rangeUnderflow) return translate(lang, "common.form.too_low", { min: input.min });
  if (v.rangeOverflow) return translate(lang, "common.form.too_high", { max: input.max });
  return null;
}

/** The browser's own validation (required, type="email", minLength…) speaks the language on screen, for every form in
 *  the app: when a field fails, its message becomes the app's sentence; editing the field clears it, so a corrected
 *  field is valid again; a switch of language rewrites a sentence still showing. Forms with noValidate never ask. */
function useFormValidationLanguage(lang: Lang): void {
  const marked = useRef(new Set<Field>());
  useEffect(() => {
    const fields = marked.current;
    const write = (el: Field) => {
      el.setCustomValidity(""); // the field's own constraints, without an earlier sentence of ours
      const text = validationText(lang, el);
      if (text) {
        el.setCustomValidity(text);
        fields.add(el);
      } else fields.delete(el);
    };
    const onInvalid = (e: Event) => {
      if (isField(e.target)) write(e.target);
    };
    const onEdit = (e: Event) => {
      if (isField(e.target) && fields.delete(e.target)) e.target.setCustomValidity("");
    };
    for (const el of [...fields]) {
      if (el.isConnected) write(el);
      else fields.delete(el);
    }
    // "invalid" does not bubble: listen in the capture phase.
    document.addEventListener("invalid", onInvalid, true);
    document.addEventListener("input", onEdit, true);
    document.addEventListener("change", onEdit, true);
    return () => {
      document.removeEventListener("invalid", onInvalid, true);
      document.removeEventListener("input", onEdit, true);
      document.removeEventListener("change", onEdit, true);
    };
  }, [lang]);
}

interface LanguageState {
  lang: Lang;
  choose: (lang: Lang) => void; // the reader's own switch
  adopt: (lang: Lang) => void; // the signed-in account's language
  saveToAccount: MutableRefObject<((lang: Lang) => void) | null>;
}

const LanguageContext = createContext<LanguageState | null>(null);

/** `initial` overrides the stored choice and the browser (tests render in Chinese with it). */
export function LanguageProvider({ children, initial }: { children: ReactNode; initial?: Lang }): JSX.Element {
  const [lang, setLang] = useState<Lang>(() => {
    const first = initial ?? storedLang() ?? browserLang();
    show(first);
    return first;
  });
  const saveToAccount = useRef<((lang: Lang) => void) | null>(null);

  useEffect(() => show(lang), [lang]);
  useFormValidationLanguage(lang);

  const adopt = useCallback((next: Lang) => {
    show(next);
    remember(next);
    setLang(next);
  }, []);

  const choose = useCallback(
    (next: Lang) => {
      adopt(next);
      saveToAccount.current?.(next);
    },
    [adopt],
  );

  const value = useMemo(() => ({ lang, choose, adopt, saveToAccount }), [lang, choose, adopt]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

function useLanguageState(): LanguageState {
  const state = useContext(LanguageContext);
  if (!state) throw new Error("useI18n must be used inside LanguageProvider");
  return state;
}

export function useI18n() {
  const { lang, choose } = useLanguageState();
  return useMemo(
    () => ({
      lang,
      setLang: choose,
      t: (key: Key, params?: Params) => translate(lang, key, params),
      /** "<base>.one" when count is exactly 1, else "<base>.other"; {count} is filled in. */
      tn: (base: PluralBase, count: number, params?: Params) =>
        translate(lang, `${base}.${count === 1 ? "one" : "other"}` as Key, { count, ...params }),
      fmt: {
        formatSgtDay: (iso: string) => time.formatSgtDay(iso, lang),
        formatSgt: (iso: string) => time.formatSgt(iso, lang),
        formatDay: (day: string) => time.formatDay(day, lang),
        dayParts: (day: string) => time.dayParts(day, lang),
        awayDays: (start: string, end: string, today: string) => time.awayDays(start, end, today, lang),
      },
    }),
    [lang, choose],
  );
}

/** The `t` of useI18n, for helpers that take it as a parameter. */
export type Translate = (key: Key, params?: Params) => string;

/** For AuthProvider only. `account` is the signed-in account's language (undefined when signed out): it wins and is
 *  remembered. `save` (null when signed out) is called with each language the reader switches to. */
export function useAccountLanguage(account: Lang | undefined, save: ((lang: Lang) => void) | null): void {
  const { adopt, saveToAccount } = useLanguageState();
  useEffect(() => {
    if (account) adopt(account);
  }, [account, adopt]);
  useEffect(() => {
    saveToAccount.current = save;
    return () => {
      saveToAccount.current = null;
    };
  }, [save, saveToAccount]);
}
