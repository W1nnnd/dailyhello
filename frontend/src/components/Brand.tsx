// The DailyHello mark: the morning sun on the horizon, the hour of the daily hello.
/** `size` in px: 32 in a top bar, 64 on the sign-in and registration pages. */
export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" width={size} height={size} aria-hidden="true" focusable="false">
      <path d="M5 19a11 11 0 0 1 22 0z" fill="var(--color-brand-orange)" />
      <rect x="1" y="21" width="30" height="3" rx="1.5" fill="var(--color-ink)" />
    </svg>
  );
}
