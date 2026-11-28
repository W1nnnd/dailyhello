// The record's "Away dates" card: the periods that have not ended, "Add" in its header. Adding, removing and ending
// a period count as this card's edit mode, so another card's Edit closes them. Saving uses the absences routes only:
// the record itself is never asked for again (each request for it is logged as a view).
import { useState } from "react";

import { AwayForm, AwayList, useAbsences } from "../../components/AwayDates";
import { useI18n } from "../../i18n";
import { todayOn } from "../awayDates";
import { useCentreClock } from "../senior/shared";
import { Card } from "./RecordCard";
import { LoadFailed } from "./shared";

type Mode = { kind: "add" } | { kind: "ask"; id: number };

export default function AwayCard({
  seniorId,
  open,
  onOpen,
  onClose,
}: {
  seniorId: number;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const clock = useCentreClock();
  const { absences, loadError, load } = useAbsences(seniorId);
  const [mode, setMode] = useState<Mode | null>(null);
  const shown = open ? mode : null; // another card took edit mode: this one is back to its list

  function start(next: Mode | null) {
    setMode(next);
    if (next) onOpen();
    else onClose();
  }

  let body;
  if (loadError != null) {
    body = <LoadFailed what={t("staff.what.away_dates")} error={loadError} onRetry={load} />;
  } else if (absences === null || clock === undefined) {
    body = (
      <p className="loading" role="status">
        {t("family.away.loading")}
      </p>
    );
  } else {
    const today = todayOn(clock);
    body = (
      <>
        <AwayList
          seniorId={seniorId}
          absences={absences}
          today={today}
          asking={shown?.kind === "ask" ? shown.id : null}
          onAsk={(id) => start(id === null ? null : { kind: "ask", id })}
          onChanged={load}
        />
        {shown?.kind === "add" && (
          <AwayForm
            seniorId={seniorId}
            today={today}
            refusalWords={{ case_open: "staff.away.case_open" }}
            onCancel={() => start(null)}
            onSaved={async () => {
              await load();
              start(null);
            }}
          />
        )}
      </>
    );
  }

  return (
    <Card
      title={t("common.away.title")}
      editing={open}
      onEdit={absences === null ? undefined : () => start({ kind: "add" })}
      editWord={t("common.add")}
    >
      {body}
    </Card>
  );
}
