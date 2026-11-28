// Goods, a fan: a standing fan, three blades in a round guard, on its pole and base.
import { PictureProps, Spot } from "./base";

const BLADE = "M48 38A13 13 0 0 1 48 16A13 13 0 0 1 48 38z"; // i18n-ignore: SVG path data, not words

export function Fan({ className }: PictureProps) {
  return (
    <Spot name="fan" className={className}>
      <rect x="45" y="66" width="6" height="14" fill="var(--color-canvas)" />
      <rect x="30" y="80" width="36" height="6" rx="2" fill="var(--color-canvas)" />
      <circle cx="48" cy="38" r="28" fill="var(--color-canvas)" />
      {[0, 120, 240].map((turn) => (
        <path key={turn} d={BLADE} fill="var(--color-tint-sky)" transform={`rotate(${turn} 48 38)`} />
      ))}
      <circle cx="48" cy="38" r="4" fill="var(--color-brand-orange)" />
    </Spot>
  );
}
