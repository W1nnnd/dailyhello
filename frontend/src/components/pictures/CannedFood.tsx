// Goods, canned food: a squat can between its two rims, a fish on its paper label.
import { PictureProps, Spot } from "./base";

export function CannedFood({ className }: PictureProps) {
  return (
    <Spot name="canned" className={className}>
      <rect x="22" y="44" width="52" height="36" fill="var(--color-tint-gray)" />
      <rect x="23" y="50" width="50" height="24" fill="var(--color-canvas)" stroke="none" />
      <path d="M23 50H73M23 74H73" />
      <rect x="20" y="38" width="56" height="6" rx="2" fill="var(--color-tint-gray)" />
      <rect x="20" y="80" width="56" height="6" rx="2" fill="var(--color-tint-gray)" />
      <path d="M55 62L64 56V68z" fill="var(--color-brand-orange)" />
      <path d="M34 62A14 14 0 0 1 56 62A14 14 0 0 1 34 62z" fill="var(--color-brand-orange)" />
    </Spot>
  );
}
