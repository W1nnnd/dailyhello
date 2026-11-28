// A call back: a telephone, its handset resting on the base.
import { PictureProps, Spot } from "./base";

// Nine keys on a square 10px grid, centred on the base (48, 66).
const KEYS = [38, 48, 58].flatMap((x) => [56, 66, 76].map((y) => [x, y]));

export function Telephone({ className }: PictureProps) {
  return (
    <Spot name="telephone" className={className}>
      <rect x="18" y="46" width="60" height="40" rx="6" fill="var(--color-tint-peach)" />
      {KEYS.map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="2.5" fill="var(--color-charcoal)" stroke="none" />
      ))}
      <path
        d="M10 28a6 6 0 0 1 6-6h64a6 6 0 0 1 6 6v10a2 2 0 0 1-2 2H68a2 2 0 0 1-2-2v-6H30v6a2 2 0 0 1-2 2H12a2 2 0 0 1-2-2z"
        fill="var(--color-brand-orange)"
      />
    </Spot>
  );
}
