import { useEffect } from "react";

import { BrandMark } from "../components/Brand";
import { IconBox, IconNext } from "../components/icons";
import LanguageSwitch from "../components/LanguageSwitch";
import { BlockSunrise, PageBand } from "../components/pictures";
import { cast, roleLabels } from "../demoRoles";
import { useI18n } from "../i18n";
import "../styles/rehearsal.css";

const stages = [
  ["08:30", "demo.start"],
  ["10:00", "demo.wait"],
  ["11:00", "demo.visit"],
  ["12:00", "demo.finish"],
  [null, "demo.stock"],
] as const;

export default function RehearsalPage() {
  const { t } = useI18n();
  useEffect(() => {
    document.title = `${t("demo.label")} · ${t("common.product")}`;
  }, [t]);

  return (
    <div className="shell public">
      <header className="topbar">
        <div className="topbar-inner rehearsal-bar">
          <a className="brand" href="/"><BrandMark /><span className="brand-name">{t("common.product")}</span></a>
          <span className="rehearsal-label">{t("demo.local")}</span>
          <LanguageSwitch />
        </div>
      </header>
      <main className="column rehearsal">
        <PageBand title={t("demo.title")} tone="morning" lead={t("demo.lead")} picture={<BlockSunrise time="morning" />} />
        <div className="rehearsal-grid">
          <section>
            <h2>{t("demo.steps")}</h2>
            <ol className="rehearsal-steps">
              {stages.map(([time, text]) => (
                <li key={text}>
                  {time ? <time>{time}</time> : <span><IconBox />{t("shell.nav.stock")}</span>}
                  <p>{t(text)}</p>
                </li>
              ))}
            </ol>
          </section>
          <section className="card">
            <h2>{t("demo.open")}</h2>
            <p className="side-note">{t("demo.how")}</p>
            <div className="rehearsal-cast">
              {cast.map(({ role, name }, index) => (
                <a key={role} target="_blank" rel="noopener"
                  href={`/login?cast=${role}${role === "senior" ? "&mode=senior" : ""}`}
                  aria-label={`${t("demo.tab", { role: t(roleLabels[role]) })} · ${name}`}>
                  <span className="cast-number">{index + 1}</span>
                  <span className="cast-role">{t(roleLabels[role])}</span>
                  <span className="cast-name">{name}</span>
                  <IconNext />
                </a>
              ))}
            </div>
          </section>
        </div>
        <p className="side-note">{t("demo.privacy")}</p>
      </main>
    </div>
  );
}
