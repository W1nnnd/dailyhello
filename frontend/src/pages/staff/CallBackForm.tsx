// The in-row form for a call-back: what the senior said (optional), then "Save call" or "Cancel". It sits in the row
// under the senior's board row, on the stock page's row-form grid. What is typed is the board's (`draft`, `onDraft`),
// so it outlasts the form when a chosen group leaves the row out.
import { FormEvent, useEffect, useId, useRef, useState } from "react";

import { ApiError, postJson } from "../../api/client";
import type { FollowUpDoneIn } from "../../api/types";
import { errorText } from "../../components/ErrorMessage";
import { useI18n } from "../../i18n";

const MAX_NOTE = 500;

export default function CallBackForm({
  followUpId,
  name,
  draft = "",
  onDraft,
  onSaved,
  onCancel,
}: {
  followUpId: number;
  name: string;
  draft?: string; // what was typed in this call-back's form before, when it closed without Save or Cancel
  onDraft?: (note: string) => void;
  onSaved: () => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const [note, setNote] = useState(draft);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => inputRef.current?.focus(), []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    const body: FollowUpDoneIn = note.trim() ? { note: note.trim() } : {};
    try {
      await postJson(`/api/follow-ups/${followUpId}/done`, body);
      await onSaved();
    } catch (err) {
      // Someone else marked it a moment ago: the board shows when.
      if (err instanceof ApiError && err.error === "already_done") return onSaved();
      setError(t("staff.callback.save_failed", { error: errorText(err, t) }));
      setSaving(false);
    }
  }

  return (
    <form className="row-form-body callback-form" onSubmit={submit} noValidate aria-label={t("staff.callback.form", { name })}>
      <div className="field note-field">
        <label htmlFor={id}>{t("staff.callback.said")}</label>
        <input
          ref={inputRef}
          id={id}
          autoComplete="off"
          maxLength={MAX_NOTE}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            onDraft?.(e.target.value);
          }}
        />
      </div>
      <div className="form-buttons">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {t(saving ? "common.saving" : "staff.callback.save")}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          {t("common.cancel")}
        </button>
      </div>
      {error && (
        <p className="alert row-form-alert" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
