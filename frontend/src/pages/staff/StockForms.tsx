// The stock page's two row forms, each in a row of its own under the row whose action opened it: receiving a pledge
// (how many arrived; the server checks the range) and writing off a lot (how many, and why). On a grid: labels in the
// first row, inputs and buttons in the second, errors in the third.
import { FormEvent, useEffect, useId, useRef, useState } from "react";

import { ApiError, postJson } from "../../api/client";
import type { ReceiveIn, StaffPledgeOut, StockLotOut, WriteOffIn } from "../../api/types";
import { errorText } from "../../components/ErrorMessage";
import { categoryName, Translate, useI18n } from "../../i18n";

function quantityError(err: unknown, most: number, t: Translate): string | null {
  return err instanceof ApiError && err.error === "bad_quantity" ? t("staff.stock.range", { most }) : null;
}

export function ReceiveForm({ pledge, onDone, onCancel }: { pledge: StaffPledgeOut; onDone: (qty: number) => Promise<void>; onCancel: () => void }) {
  const { t, lang } = useI18n();
  const [qty, setQty] = useState(String(pledge.qty));
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => inputRef.current?.focus(), []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFormError(null);
    const n = Number(qty.trim() || NaN);
    if (!Number.isInteger(n)) {
      setError(t("staff.stock.range", { most: pledge.qty }));
      inputRef.current?.focus();
      return;
    }
    setSaving(true);
    try {
      const body: ReceiveIn = { qty: n };
      await postJson(`/api/pledges/${pledge.id}/receive`, body); // the server checks the range: 422 bad_quantity
      await onDone(n);
    } catch (err) {
      const words = quantityError(err, pledge.qty, t);
      if (words) {
        setError(words);
        inputRef.current?.focus();
      } else setFormError(errorText(err, t));
      setSaving(false);
    }
  }

  return (
    <form
      className="row-form-body"
      onSubmit={submit}
      noValidate
      aria-label={t("staff.stock.receive_form", { item: categoryName(lang, pledge.category, pledge.category_name), donor: pledge.donor_name })}
    >
      <div className="field qty-field">
        <label htmlFor={id}>{t("staff.stock.how_many_arrived")}</label>
        <input
          ref={inputRef}
          id={id}
          inputMode="numeric"
          autoComplete="off"
          className="num"
          value={qty}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => setQty(e.target.value)}
        />
        {error && (
          <p className="field-error" id={`${id}-error`}>
            {error}
          </p>
        )}
      </div>
      <div className="form-buttons">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {t(saving ? "staff.stock.receiving" : "staff.stock.confirm")}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          {t("common.cancel")}
        </button>
      </div>
      <p className="row-form-note">{t("staff.stock.receive_note", { qty: pledge.qty })}</p>
      {formError && (
        <p className="alert row-form-alert" role="alert">
          {formError}
        </p>
      )}
    </form>
  );
}

export function WriteOffForm({ lot, onDone, onCancel }: { lot: StockLotOut; onDone: (qty: number) => Promise<void>; onCancel: () => void }) {
  const { t, lang } = useI18n();
  const [qty, setQty] = useState(String(lot.qty_remaining));
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ qty?: string; reason?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const qtyId = useId();
  const reasonId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const range = t("staff.stock.range", { most: lot.qty_remaining });

  useEffect(() => formRef.current?.querySelector<HTMLInputElement>("input")?.focus(), []);

  function focusError() {
    requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus());
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const n = Number(qty.trim() || NaN);
    const found: { qty?: string; reason?: string } = {};
    if (!Number.isInteger(n) || n < 1 || n > lot.qty_remaining) found.qty = range;
    if (!reason.trim()) found.reason = t("staff.stock.reason_missing");
    setErrors(found);
    if (found.qty || found.reason) return focusError();
    setSaving(true);
    try {
      const body: WriteOffIn = { qty: n, reason: reason.trim() };
      await postJson(`/api/lots/${lot.id}/write-off`, body);
      await onDone(n);
    } catch (err) {
      if (err instanceof ApiError && err.error === "reason_required") setErrors({ reason: t("staff.stock.reason_missing") });
      else if (quantityError(err, lot.qty_remaining, t)) setErrors({ qty: range });
      else setFormError(errorText(err, t));
      setSaving(false);
      focusError();
    }
  }

  return (
    <form ref={formRef} className="row-form-body writeoff-form" onSubmit={submit} noValidate aria-label={t("staff.stock.write_off_form", { item: categoryName(lang, lot.category, lot.name) })}>
      <div className="field qty-field">
        <label htmlFor={qtyId}>{t("staff.stock.col.how_many")}</label>
        <input
          id={qtyId}
          inputMode="numeric"
          autoComplete="off"
          className="num"
          value={qty}
          aria-invalid={errors.qty ? true : undefined}
          aria-describedby={errors.qty ? `${qtyId}-error` : undefined}
          onChange={(e) => setQty(e.target.value)}
        />
        {errors.qty && (
          <p className="field-error" id={`${qtyId}-error`}>
            {errors.qty}
          </p>
        )}
      </div>
      <div className="field reason-field">
        <label htmlFor={reasonId}>{t("staff.stock.reason")}</label>
        <input
          id={reasonId}
          autoComplete="off"
          value={reason}
          aria-invalid={errors.reason ? true : undefined}
          aria-describedby={errors.reason ? `${reasonId}-error` : undefined}
          onChange={(e) => setReason(e.target.value)}
        />
        {errors.reason && (
          <p className="field-error" id={`${reasonId}-error`}>
            {errors.reason}
          </p>
        )}
      </div>
      <div className="form-buttons">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {t(saving ? "staff.stock.writing_off" : "staff.stock.confirm_write_off")}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          {t("common.cancel")}
        </button>
      </div>
      {formError && (
        <p className="alert row-form-alert" role="alert">
          {formError}
        </p>
      )}
    </form>
  );
}
