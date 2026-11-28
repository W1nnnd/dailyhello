import { renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ReactNode } from "react";

import { TOKEN_KEY } from "../api/client";
import type { UserOut } from "../api/types";
import { renderAt, signedInAs } from "../test/app";
import { mockApi, reply, requestsTo } from "../test/mockApi";
import { en } from "./en";
import { LanguageProvider, translate, useI18n } from "./index";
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

describe("which language the app speaks", () => {
  test("the first visit follows the browser language", async () => {
    browserLanguage("zh-SG");
    mockApi({});
    renderAt("/login");
    expect(await screen.findByRole("heading", { name: "用电子邮箱登录" })).toBeInTheDocument();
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
    expect(await screen.findByRole("heading", { name: "用电子邮箱登录" })).toBeInTheDocument();
    expect(requestsTo(fetchMock, "PATCH /api/auth/me")).toHaveLength(0);
    expect(localStorage.getItem("dh_lang")).toBe("zh");
  });

  test("switching keeps what is typed in the form", async () => {
    mockApi({});
    renderAt("/login");
    await userEvent.type(screen.getByLabelText("Email"), "half-typed");
    await userEvent.click(screen.getByRole("button", { name: "切换到中文" }));

    expect(screen.getByLabelText("电子邮箱")).toHaveValue("half-typed");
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
