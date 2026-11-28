// Goods of a kind with no picture of its own: a plain carton, taped shut.
import { PictureProps, Spot } from "./base";

export function Carton({ className }: PictureProps) {
  return (
    <Spot name="box" className={className}>
      <rect x="18" y="38" width="60" height="48" rx="2" fill="var(--color-tint-peach)" />
      <rect x="14" y="28" width="68" height="12" rx="2" fill="var(--color-tint-peach)" />
      <rect x="42" y="29" width="12" height="22" fill="var(--color-brand-orange)" stroke="none" />
    </Spot>
  );
}
