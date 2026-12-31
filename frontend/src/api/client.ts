import { currentLang, translate } from "../i18n";
import { rehearsal } from "../demoRoles";

export const TOKEN_KEY = "dh_token";
export const UNAUTHORIZED_EVENT = "dh:unauthorized";
export const REHEARSAL_CHANGE = "dh:rehearsal-change";

const BASE_URL: string = import.meta.env.VITE_API_BASE_URL ?? "";

export class ApiError extends Error {
  constructor(
    public status: number,
    public error: string,
    message: string,
    /** A validation error's fields and the server's words for each; "" holds an error about the whole body. */
    public fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

type ValidationDetail = { loc?: (string | number)[]; msg?: string };

function fieldOf(d: ValidationDetail): string {
  return (d.loc ?? []).filter((p) => p !== "body").join(".");
}

function validationFields(detail: ValidationDetail[]): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const d of detail) fields[fieldOf(d)] ??= d.msg ?? "";
  return fields;
}

/** One line for the reader. In English each sentence follows its field's name, as FastAPI words it. In Chinese the
 *  field's name is a machine word in English, so the server's Chinese sentences stand alone. */
function validationMessage(detail: ValidationDetail[], lang: string | null): string {
  if (/^zh/i.test(lang ?? "")) return detail.map((d) => d.msg ?? "").join("；");
  return detail
    .map((d) => {
      const field = fieldOf(d);
      return field ? `${field}: ${d.msg}` : (d.msg ?? "");
    })
    .join("; ");
}

/** `lang` is the language the request asked the server to answer in. */
async function toError(res: Response, lang: string | null): Promise<ApiError> {
  const body = await res.json().catch(() => ({}));
  if (Array.isArray(body.detail)) {
    return new ApiError(res.status, "validation_error", validationMessage(body.detail, lang), validationFields(body.detail));
  }
  return new ApiError(res.status, body.error ?? "http_error", body.message || res.statusText || translate(currentLang(), "error.request_failed"));
}

export async function apiRequest(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = sessionStorage.getItem(TOKEN_KEY);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  // The server writes its error sentences in the language on screen.
  if (!headers.has("Accept-Language")) headers.set("Accept-Language", currentLang());
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const res = await fetch(`${BASE_URL}${path}`, { ...init, headers });
  if (!res.ok) {
    const err = await toError(res, headers.get("Accept-Language"));
    // Only an invalid or expired session signs the user out; a wrong password when signing is a 401 too.
    if (res.status === 401 && token && err.error === "invalid_token") {
      sessionStorage.removeItem(TOKEN_KEY);
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }
    throw err;
  }
  // Projector mode can have several tabs visible at once. Signal successful mutations only.
  // Other tabs fetch their own authorised view. Never share the URL, response, identity or token.
  if (rehearsal && /^(POST|PATCH|PUT|DELETE)$/i.test(init.method ?? "") && !path.startsWith("/api/auth/")) {
    try {
      localStorage.setItem(REHEARSAL_CHANGE, String(Date.now()));
    } catch {
      // Private storage may be blocked. Returning to the tab still refreshes it.
    }
  }
  return res;
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await apiRequest(path, init);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export function postJson<T>(path: string, body: unknown, method = "POST"): Promise<T> {
  return apiFetch<T>(path, { method, body: JSON.stringify(body) });
}
