import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { AbsenceOut } from "../api/types";
import { LanguageProvider } from "../i18n";
import type { Lang } from "../i18n";
import { mockApi, reply, requestsTo } from "../test/mockApi";
import { AwayForm, AwayList } from "./AwayDates";

afterEach(() => {
  vi.unstubAllGlobals();
});

const row = (id: number, reason: string | null): AbsenceOut => ({
  id,
  start_day: "2026-12-05",
  end_day: "2026-12-08",
  reason,
  in_progress: false,
});

function list(lang: Lang, rows: AbsenceOut[]) {
  return render(
    <LanguageProvider initial={lang}>
      <AwayList seniorId={9} absences={rows} today="2026-12-01" asking={null} onAsk={() => {}} onChanged={async () => {}} />
    </LanguageProvider>,
  );
}

test("a saved reason that is one of the four is read in the reader's language", () => {
  const zh = list("zh", [row(1, "In hospital"), row(2, "Staying with family")]);
  expect(screen.getByText("住院")).toBeInTheDocument();
  expect(screen.getByText("到家人家里住")).toBeInTheDocument();
  zh.unmount();
  list("en", [row(1, "In hospital")]);
  expect(screen.getByText("In hospital")).toBeInTheDocument();
});

test("a reason a person typed, or an older one, is shown as it is in both languages", () => {
  const zh = list("zh", [row(1, "Visiting family in JB")]);
  expect(screen.getByText("Visiting family in JB")).toBeInTheDocument();
  zh.unmount();
  list("en", [row(1, "Visiting family in JB")]);
  expect(screen.getByText("Visiting family in JB")).toBeInTheDocument();
});

test("the form sends the chosen reason as its English sentence, from a Chinese page too", async () => {
  const fetchMock = mockApi({ "POST /api/seniors/9/absences": reply(201, row(5, "In hospital")) });
  render(
    <LanguageProvider initial="zh">
      <AwayForm seniorId={9} today="2026-12-01" onSaved={() => {}} onCancel={() => {}} />
    </LanguageProvider>,
  );
  await userEvent.selectOptions(screen.getByLabelText("原因（可选）"), "住院");
  await userEvent.click(screen.getByRole("button", { name: "保存外出日期" }));
  expect(requestsTo(fetchMock, "POST /api/seniors/9/absences")).toEqual([
    { start_day: "2026-12-01", end_day: "2026-12-01", reason: "In hospital" },
  ]);
});
