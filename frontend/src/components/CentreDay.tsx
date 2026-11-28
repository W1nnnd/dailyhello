// The centre's daily rhythm, the same for every senior (spec defaults: check-in window, meal cut-offs and deliveries).
import { Key, useI18n } from "../i18n";

// A time, or a span of two; then what happens.
const DAY: [string | [string, string], Key][] = [
  [["07:00", "10:00"], "common.day.check_in"],
  ["10:30", "common.day.lunch_closes"],
  [["12:00", "13:00"], "common.day.lunch_delivered"],
  ["15:30", "common.day.dinner_closes"],
  [["18:00", "19:00"], "common.day.dinner_delivered"],
];

export default function CentreDay() {
  const { t } = useI18n();
  return (
    <section className="panel side-panel" aria-labelledby="centre-day">
      <h2 id="centre-day">{t("common.day.title")}</h2>
      <dl className="schedule">
        {DAY.map(([time, what]) => (
          <div key={what} className="schedule-row">
            <dt>{typeof time === "string" ? time : t("common.time_span", { from: time[0], to: time[1] })}</dt>
            <dd>{t(what)}</dd>
          </div>
        ))}
      </dl>
      <p className="side-note">{t("common.day.no_check_in")}</p>
    </section>
  );
}
