import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { LanguageProvider, useI18n } from "../i18n";
import LanguageSwitch from "./LanguageSwitch";

function Shown() {
  const { lang, t } = useI18n();
  return (
    <p data-lang={lang}>
      {t("shell.sign_out")}
    </p>
  );
}

test("LanguageSwitch shows the other language's name and switches", async () => {
  render(
    <LanguageProvider initial="en">
      <LanguageSwitch />
      <Shown />
    </LanguageProvider>,
  );
  const toChinese = screen.getByRole("button", { name: "切换到中文" });
  expect(toChinese).toHaveTextContent("中文");
  expect(toChinese).toHaveAttribute("lang", "zh-Hans");
  expect(toChinese.querySelector("svg")).not.toBeNull(); // the globe
  expect(screen.getByText("Sign out")).toBeInTheDocument();

  await userEvent.click(toChinese);
  const toEnglish = screen.getByRole("button", { name: "Switch to English" });
  expect(toEnglish).toHaveTextContent("English");
  expect(toEnglish).toHaveAttribute("lang", "en");
  expect(screen.getByText("退出")).toBeInTheDocument();

  await userEvent.click(toEnglish);
  expect(screen.getByText("Sign out")).toBeInTheDocument();
});
