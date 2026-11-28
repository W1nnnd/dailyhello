import { ApiError } from "../api/client";
import { currentLang, translate, Translate, useI18n } from "../i18n";

/** What went wrong, for the reader. The server's own sentence is already in the reader's language. `t` is the
 *  page's useI18n().t; left out, the language on screen is used. */
export function errorText(err: unknown, t: Translate = (key, params) => translate(currentLang(), key, params)): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof TypeError) return t("error.network");
  return t("error.unknown");
}

export default function ErrorMessage({ error }: { error: unknown }) {
  const { t } = useI18n();
  if (!error) return null;
  return (
    <p className="alert" role="alert">
      {errorText(error, t)}
    </p>
  );
}
