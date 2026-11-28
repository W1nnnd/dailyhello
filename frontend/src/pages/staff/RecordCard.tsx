// The staff record's card: a title, its header action, and one job. Only one card is in edit mode at a time.
import { ReactNode, useId } from "react";

import { useI18n } from "../../i18n";

/** A card with one job: its title, and "Edit" (or another word, such as "Add") where editing applies. */
export function Card({
  title,
  editing,
  onEdit,
  editWord,
  className,
  children,
}: {
  title: string;
  editing?: boolean;
  onEdit?: () => void;
  editWord?: string;
  className?: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const id = useId();
  const classes = ["card record-card", editing ? "is-editing" : "", className ?? ""].filter(Boolean).join(" "); // i18n-ignore: class names
  return (
    <section className={classes} aria-labelledby={id}>
      <div className="record-card-head">
        <h2 id={id}>{title}</h2>
        {onEdit && !editing && (
          <button type="button" className="btn btn-ghost btn-small edit-button" onClick={onEdit}>
            {editWord ?? t("common.edit")}
          </button>
        )}
      </div>
      {children}
    </section>
  );
}
