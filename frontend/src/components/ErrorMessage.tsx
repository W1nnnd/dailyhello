import { ApiError } from "../api/client";

export function errorText(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof TypeError) return "Cannot reach the server. Check your connection and try again.";
  return "Something went wrong. Please try again.";
}

export default function ErrorMessage({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p className="alert" role="alert">
      {errorText(error)}
    </p>
  );
}
