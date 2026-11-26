import { useId } from "react";

// The DailyHello mark: the morning sun on the horizon, the hour of the daily hello.
export function BrandMark({ className = "" }: { className?: string }) {
  const clip = useId();
  return (
    <svg className={`brand-mark ${className}`} viewBox="0 0 32 32" width="28" height="28" aria-hidden="true" focusable="false">
      <clipPath id={clip}>
        <rect x="0" y="0" width="32" height="22" />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <path className="brand-sun" d="M6 22a10 10 0 0 1 20 0z" fill="var(--sun)" />
      </g>
      <rect x="2" y="23" width="28" height="3" rx="1.5" fill="var(--horizon)" />
    </svg>
  );
}
