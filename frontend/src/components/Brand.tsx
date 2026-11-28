// The DailyHello mark: the morning sun rising behind the horizon, the hour of the daily hello. The horizon cuts the
// sun with no gap, and three short rays say "sun" at 24px as well as at 192 (without them the dome on its bar read as
// a hat). Centred in its 32 by 32 box: the rays' tips to the horizon's foot span 6 to 26.
const RAYS = "M6.45,14.45L3.98,11.98M16,10.5L16,7M25.55,14.45L28.02,11.98"; // at 135, 90 and 45 degrees

/** `size` in px: 32 in a top bar, 64 on the sign-in and registration pages (48 there on a senior's phone). */
export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" width={size} height={size} aria-hidden="true" focusable="false">
      <path d="M5.5 24a10.5 10.5 0 0 1 21 0z" fill="var(--color-brand-orange)" />
      <path d={RAYS} fill="none" stroke="var(--color-brand-orange)" strokeWidth="2.5" strokeLinecap="round" />
      <rect x="1" y="23" width="30" height="3" rx="1.5" fill="var(--color-ink)" />
    </svg>
  );
}
