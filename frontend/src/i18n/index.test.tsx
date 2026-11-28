import { cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ReactNode } from "react";

import { TOKEN_KEY } from "../api/client";
import type { UserOut } from "../api/types";
import { renderAt, signedInAs } from "../test/app";
import { mockApi, reply, requestsTo } from "../test/mockApi";
import { testUser } from "../test/users";
import { en } from "./en";
import { categoryName, LanguageProvider, localName, tidyChinese, translate, useI18n } from "./index";
import { zh } from "./zh";

const VOLUNTEER: UserOut = { id: 13, name: "Ahmad Ismail", role: "volunteer", centre_id: 1, language: "en" };
const SENIOR_ZH: UserOut = { id: 11, name: "Tan Ah Lian", role: "senior", centre_id: 1, language: "zh" };

// Keys whose Chinese is meant to be the very same as the English (the product name is never translated).
const SAME_IN_BOTH = new Set(["common.product"]);

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

function browserLanguage(language: string) {
  vi.spyOn(window.navigator, "language", "get").mockReturnValue(language);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe("the dictionaries", () => {
  test("translate fills placeholders and picks the plural form", () => {
    expect(translate("en", "common.time_span", { from: "07:00", to: "10:00" })).toBe("07:00 to 10:00");
    expect(translate("zh", "common.time_span", { from: "07:00", to: "10:00" })).toBe("07:00 至 10:00");
    expect(translate("en", "common.minutes.other", { count: 15 })).toBe("15 minutes");
    const wrapper = ({ children }: { children: ReactNode }) => <LanguageProvider initial="en">{children}</LanguageProvider>;
    const { result } = renderHook(() => useI18n(), { wrapper });
    expect(result.current.tn("common.minutes", 15)).toBe("15 minutes");
    expect(result.current.t("auth.locked_email", { minutes: result.current.tn("common.minutes", 15) })).toBe(
      "Too many tries. Please wait 15 minutes and try again",
    );
  });

  test("tn uses .one only for exactly 1", () => {
    const wrapper = ({ children }: { children: ReactNode }) => <LanguageProvider initial="en">{children}</LanguageProvider>;
    const { result } = renderHook(() => useI18n(), { wrapper });
    expect(result.current.tn("common.minutes", 1)).toBe("1 minute");
    expect(result.current.tn("common.minutes", 0)).toBe("0 minutes");
    expect(result.current.tn("common.minutes", 2)).toBe("2 minutes");
    expect(result.current.tn("common.minutes", 1.5)).toBe("1.5 minutes");
  });

  test("every Chinese sentence keeps the placeholders of its English one", () => {
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(placeholders(zh[key]), key).toEqual(placeholders(en[key]));
    }
  });

  test("no Chinese sentence is empty or without a Chinese character", () => {
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      if (SAME_IN_BOTH.has(key)) {
        expect(zh[key], key).toBe(en[key]);
        continue;
      }
      expect(zh[key].trim(), key).not.toBe("");
      expect(zh[key], key).toMatch(/\p{Script=Han}/u);
    }
  });
});

// The same vectors as the server's tests/unit/test_i18n_catalogue.py: one rule for spaces in a Chinese sentence.
const TIDY_VECTORS: [string, string][] = [
  ["义工会送来 白米（5 公斤）", "义工会送来白米（5 公斤）"],
  ["2 件Walking frame", "2 件 Walking frame"],
  ["在 红山鱼圆面", "在红山鱼圆面"],
  ["来自 Ah Lim Stall，Alpha Hawker Centre", "来自 Ah Lim Stall，Alpha Hawker Centre"],
  ["您申请了 食用油（2 升）", "您申请了食用油（2 升）"],
  ["到 11月30日 为止", "到 11月30日为止"],
  ["2026年12月1日 19:00", "2026年12月1日 19:00"],
  ["11月26日至12月3日", "11月26日至12月3日"],
  ["至少 8 个字符", "至少 8 个字符"],
  ["本周还剩 $21.50", "本周还剩 $21.50"],
  ["Tan Ah Mei 今天未报平安", "Tan Ah Mei 今天未报平安"],
  ["陈美华 今天未报平安", "陈美华今天未报平安"],
  ["11月27日 10:15 至11月29日 18:00", "11月27日 10:15 至 11月29日 18:00"],
  ["预计 12:00 至 13:00 送达", "预计 12:00 至 13:00 送达"],
];

describe("spaces in a Chinese sentence", () => {
  test("follow the one rule", () => {
    for (const [before, after] of TIDY_VECTORS) expect(tidyChinese(before), before).toBe(after);
  });

  test("translate settles them after the values are filled in, in Chinese only", () => {
    expect(translate("zh", "senior.home.goods_bring", { what: "白米（5 公斤）" })).toBe("义工会送来白米（5 公斤）");
    expect(translate("zh", "senior.home.goods_bring", { what: "Walking frame" })).toBe("义工会送来 Walking frame");
    expect(translate("zh", "senior.items.asked.other", { count: 2, name: "Walking frame" })).toBe("您申请了 2 件 Walking frame");
    expect(translate("zh", "senior.meal.at", { place: "红山鱼圆面" })).toBe("在红山鱼圆面");
    expect(translate("zh", "senior.meal.at", { place: "Redhill Food Centre" })).toBe("在 Redhill Food Centre");
    expect(translate("en", "senior.home.goods_bring", { what: "Walking frame" })).toBe("A volunteer will bring Walking frame");
  });
});

describe("names that come from data", () => {
  test("localName gives the Chinese name in Chinese when there is one, and the English name otherwise", () => {
    expect(localName("zh", "Fishball noodle soup", "鱼丸汤面")).toBe("鱼丸汤面");
    expect(localName("en", "Fishball noodle soup", "鱼丸汤面")).toBe("Fishball noodle soup");
    expect(localName("zh", "Fishball noodle soup", null)).toBe("Fishball noodle soup");
    expect(localName("zh", "Fishball noodle soup", undefined)).toBe("Fishball noodle soup");
    expect(localName("zh", "Fishball noodle soup", "")).toBe("Fishball noodle soup");
  });

  test("categoryName reads the dictionary for a known code and keeps the server's name for any other", () => {
    expect(categoryName("zh", "rice", "Rice (5 kg bag)")).toBe("白米（5 公斤）");
    expect(categoryName("en", "rice", "Rice (5 kg bag)")).toBe("Rice (5 kg bag)");
    expect(categoryName("zh", "walking_frame", "Walking frame")).toBe("Walking frame");
    expect(categoryName("en", "walking_frame", "Walking frame")).toBe("Walking frame");
  });

  test("the dictionary names the eight categories exactly as the server's English names do", () => {
    const names: Record<string, string> = {
      rice: "Rice (5 kg bag)",
      oil: "Cooking oil (2 L)",
      canned: "Canned food (can)",
      milk_powder: "Milk powder (tin)",
      adult_diapers: "Adult diapers (pack)",
      wet_wipes: "Wet wipes (pack)",
      fan: "Fan",
      kettle: "Electric kettle",
    };
    for (const [code, name] of Object.entries(names)) expect(categoryName("en", code, "x")).toBe(name);
  });
});

describe("which language the app speaks", () => {
  test("the first visit follows the browser language", async () => {
    browserLanguage("zh-SG");
    mockApi({});
    renderAt("/login");
    expect(await screen.findByRole("heading", { name: "用电邮登录" })).toBeInTheDocument();
  });

  test("a browser in another language gets English", async () => {
    browserLanguage("ms-MY");
    mockApi({});
    renderAt("/login");
    expect(await screen.findByRole("heading", { name: "Sign in with your email" })).toBeInTheDocument();
  });

  test("a stored choice wins over the browser", async () => {
    browserLanguage("zh-CN");
    localStorage.setItem("dh_lang", "en");
    mockApi({});
    renderAt("/login");
    expect(await screen.findByRole("heading", { name: "Sign in with your email" })).toBeInTheDocument();
  });

  test("the account's language wins after sign-in and is remembered after sign-out", async () => {
    localStorage.setItem("dh_lang", "en");
    mockApi({ "POST /api/auth/senior-login": { access_token: "tok", token_type: "bearer", user: SENIOR_ZH } });
    renderAt("/login?mode=senior");
    await userEvent.type(screen.getByLabelText("Phone number"), "80000001");
    await userEvent.type(screen.getByLabelText("PIN"), "135790");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("button", { name: "退出" })).toBeInTheDocument();
    expect(localStorage.getItem("dh_lang")).toBe("zh");

    await userEvent.click(screen.getByRole("button", { name: "退出" }));
    expect(await screen.findByRole("heading", { name: "用手机号码登录" })).toBeInTheDocument();
    expect(localStorage.getItem("dh_lang")).toBe("zh");
  });

  test("switching while signed in saves it to the account", async () => {
    const fetchMock = signedInAs(VOLUNTEER, {
      "GET /api/me/tasks": [],
      "GET /api/me/messages": [],
      "PATCH /api/auth/me": (body: { language: string }) => ({ ...VOLUNTEER, language: body.language }),
    });
    renderAt("/volunteer");
    await userEvent.click(await screen.findByRole("button", { name: "切换到中文" }));

    expect(await screen.findByRole("button", { name: "退出" })).toBeInTheDocument();
    expect(requestsTo(fetchMock, "PATCH /api/auth/me")).toEqual([{ language: "zh" }]);
    expect(localStorage.getItem("dh_lang")).toBe("zh");
  });

  test("a switch the account cannot save stays on screen and shows nothing extra", async () => {
    signedInAs(VOLUNTEER, {
      "GET /api/me/tasks": [],
      "GET /api/me/messages": [],
      "PATCH /api/auth/me": reply(503, { error: "unavailable", message: "Try later" }),
    });
    renderAt("/volunteer");
    await userEvent.click(await screen.findByRole("button", { name: "切换到中文" }));

    expect(await screen.findByRole("button", { name: "退出" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Switch to English" })).toBeInTheDocument());
    expect(screen.queryByText("Try later")).not.toBeInTheDocument();
  });

  test("a signed-out switch is not sent anywhere", async () => {
    const fetchMock = mockApi({});
    renderAt("/login");
    await userEvent.click(screen.getByRole("button", { name: "切换到中文" }));
    expect(await screen.findByRole("heading", { name: "用电邮登录" })).toBeInTheDocument();
    expect(requestsTo(fetchMock, "PATCH /api/auth/me")).toHaveLength(0);
    expect(localStorage.getItem("dh_lang")).toBe("zh");
  });

  test("switching keeps what is typed in the form", async () => {
    mockApi({});
    renderAt("/login");
    await userEvent.type(screen.getByLabelText("Email"), "half-typed");
    await userEvent.click(screen.getByRole("button", { name: "切换到中文" }));

    expect(screen.getByLabelText("电邮")).toHaveValue("half-typed");
  });

  test("the html lang attribute follows", async () => {
    mockApi({});
    renderAt("/login");
    expect(document.documentElement.lang).toBe("en");
    await userEvent.click(screen.getByRole("button", { name: "切换到中文" }));
    expect(document.documentElement.lang).toBe("zh-Hans");
    await userEvent.click(screen.getByRole("button", { name: "Switch to English" }));
    expect(document.documentElement.lang).toBe("en");
  });

  test("every request carries the current language", async () => {
    const fetchMock = mockApi({ "GET /api/centres": [{ id: 1, name: "Demo Active Ageing Centre" }] });
    renderAt("/register", { lang: "zh" });
    await screen.findByRole("option", { name: "Demo Active Ageing Centre" });
    await userEvent.click(screen.getByRole("button", { name: "Switch to English" }));
    await userEvent.click(screen.getByRole("link", { name: "I already have an account" }));
    await userEvent.click(screen.getByRole("link", { name: "Create a donor account" }));
    await waitFor(() => expect(fetchMock.mock.calls.length).toBe(2));

    const sent = fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers).get("Accept-Language"));
    expect(sent).toEqual(["zh", "en"]);
  });

  test("an account reading Chinese turns a browser that stored English Chinese", async () => {
    localStorage.setItem("dh_lang", "en");
    signedInAs(testUser({ id: 13, name: "Ahmad Ismail", role: "volunteer", centre_id: 1 }, "zh"), {
      "GET /api/me/tasks": [],
      "GET /api/me/messages": [],
    });
    renderAt("/volunteer"); // no `lang`: the account's own language stands
    expect(await screen.findByRole("button", { name: "退出" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("zh-Hans");
    expect(localStorage.getItem("dh_lang")).toBe("zh");
  });

  test("a stored token signs in with the account's language", async () => {
    sessionStorage.setItem(TOKEN_KEY, "token");
    mockApi({
      "GET /api/auth/me": { ...VOLUNTEER, language: "zh" },
      "GET /api/me/tasks": [],
      "GET /api/me/messages": [],
    });
    renderAt("/volunteer");
    expect(await screen.findByRole("button", { name: "退出" })).toBeInTheDocument();
    expect(localStorage.getItem("dh_lang")).toBe("zh");
  });
});

describe("a form's own validation speaks the language on screen", () => {
  function Form() {
    const { setLang } = useI18n();
    return (
      <form>
        <label htmlFor="name">name</label>
        <input id="name" required />
        <label htmlFor="mail">mail</label>
        <input id="mail" type="email" />
        <label htmlFor="pw">pw</label>
        <input id="pw" type="password" minLength={8} maxLength={20} />
        <label htmlFor="age">age</label>
        <input id="age" type="number" min={1} max={9} step={2} />
        <label htmlFor="code">code</label>
        <input id="code" pattern="[0-9]+" />
        <button type="button" onClick={() => setLang("en")}>
          to English
        </button>
      </form>
    );
  }

  function renderForm(lang: "en" | "zh") {
    render(
      <LanguageProvider initial={lang}>
        <Form />
      </LanguageProvider>,
    );
    return (label: string) => screen.getByLabelText(label) as HTMLInputElement;
  }

  test("an empty required field says so in Chinese, and in English", () => {
    let field = renderForm("zh");
    expect(field("name").checkValidity()).toBe(false);
    expect(field("name").validationMessage).toBe("请填写此项");
    cleanup();
    field = renderForm("en");
    field("name").checkValidity();
    expect(field("name").validationMessage).toBe("Fill in this field");
  });

  test("a wrong email, a short password, a pattern and a number out of range each get their own sentence", async () => {
    const field = renderForm("zh");
    await userEvent.type(field("mail"), "not-an-email");
    field("mail").checkValidity();
    expect(field("mail").validationMessage).toBe("请输入有效的电邮地址");

    // jsdom does not check minLength (browsers do, once the field is edited): stand in for the browser's verdict.
    const pw = field("pw");
    const real = pw.validity;
    Object.defineProperty(pw, "validity", { configurable: true, get: () => ({ ...real, valid: false, tooShort: true, valueMissing: false }) });
    pw.dispatchEvent(new Event("invalid"));
    expect(pw.validationMessage).toBe("至少需要 8 个字符");

    await userEvent.type(field("code"), "abc");
    field("code").checkValidity();
    expect(field("code").validationMessage).toBe("请按所示格式填写");

    await userEvent.type(field("age"), "11");
    field("age").checkValidity();
    expect(field("age").validationMessage).toBe("不能大于 9");
  });

  test("after typing, the field is valid again", async () => {
    const field = renderForm("zh");
    field("name").checkValidity();
    expect(field("name").validationMessage).toBe("请填写此项");
    await userEvent.type(field("name"), "Tan");
    expect(field("name").checkValidity()).toBe(true);
    expect(field("name").validationMessage).toBe("");
  });

  test("a sentence on show is rewritten when the language switches", async () => {
    const field = renderForm("zh");
    field("name").checkValidity();
    await userEvent.click(screen.getByRole("button", { name: "to English" }));
    expect(field("name").validationMessage).toBe("Fill in this field");
  });

  test("a constraint outside the list keeps the browser's message", async () => {
    const field = renderForm("zh");
    await userEvent.type(field("age"), "4"); // in range, but off the step of 2 from 1
    expect(field("age").validity.stepMismatch).toBe(true);
    field("age").checkValidity();
    expect(field("age").validity.customError).toBe(false);
  });
});
