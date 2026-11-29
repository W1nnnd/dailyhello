// The record's "PIN" card: resetting a senior's PIN. The new PIN, then a confirmation in words, then the reminder to
// tell them; the PIN is not kept on the page once it is saved.
import { FormEvent, ReactNode, useState } from "react";

import { postJson } from "../../api/client";
import { errorText } from "../../components/ErrorMessage";
import { IconCheck } from "../../components/icons";
import { useI18n } from "../../i18n";
import { Field, FormButtons } from "./forms";
import { Card } from "./RecordCard";

/** Reset PIN: the new PIN, then a confirmation in words, then the reminder to tell them. */
export default function PinCard({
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
  const [pin, setPin] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [changed, setChanged] = useState(false);

  function start() {
    setPin("");
    setConfirming(false);
    setError(null);
    setChanged(false);
    onOpen();
  }

  function next(e: FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(pin)) return setError(t("staff.err.pin"));
    setError(null);
    setConfirming(true);
  }

  async function replace() {
    setSaving(true);
    setError(null);
    try {
      await postJson(`/api/seniors/${seniorId}/reset-pin`, { pin });
      setPin(""); // saved: the new PIN is not kept on the page
      setConfirming(false);
      setChanged(true);
      onClose();
    } catch (err) {
      setError(errorText(err, t));
    } finally {
      setSaving(false);
    }
  }

  let body: ReactNode;
  if (!open) {
    body = (
      <>
        {changed ? (
          <p className="today-done" role="status">
            <span className="today-done-icon">
              <IconCheck />
            </span>
            {t("staff.pin.changed")}
          </p>
        ) : (
          <p className="card-text">{t("staff.pin.text")}</p>
        )}
        <div className="form-buttons">
          <button type="button" className="btn btn-secondary" onClick={start}>
            {t("staff.pin.reset")}
          </button>
        </div>
      </>
    );
  } else if (!confirming) {
    body = (
      <form className="card-form" onSubmit={next} noValidate>
        <Field label={t("staff.pin.new")} hint={t("staff.pin.new_hint")} error={error ?? undefined}>
          {(p) => (
            <input
              {...p}
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              className="num pin-input"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              autoFocus
            />
          )}
        </Field>
        <FormButtons save={t("common.continue")} saving={false} savingWord="" onCancel={onClose} />
      </form>
    );
  } else {
    body = (
      <div className="card-form">
        <p className="confirm-text" role="alert">
          {t("staff.pin.replaces")}
        </p>
        <p className="card-text">
          {t("staff.pin.new_is")} <span className="num pin-show">{pin}</span>
        </p>
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}
        <div className="form-buttons">
          <button type="button" className="btn btn-primary" disabled={saving} onClick={replace}>
            {t(saving ? "staff.pin.replacing" : "staff.pin.replace")}
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setConfirming(false)}>
            {t("common.back")}
          </button>
        </div>
      </div>
    );
  }
  return (
    <Card title={t("auth.pin")} editing={open}>
      {body}
    </Card>
  );
}
