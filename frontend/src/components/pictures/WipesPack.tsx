// Goods, wet wipes: a soft, flat pack seen from above, its round-ended flip lid with the thumb tab, a drop of water on the lid.
import { PictureProps, Spot } from "./base";

export function WipesPack({ className }: PictureProps) {
  return (
    <Spot name="wet_wipes" className={className}>
      <rect x="10" y="28" width="76" height="52" rx="6" fill="var(--color-tint-mint)" />
      <rect x="42" y="68" width="12" height="8" rx="2" fill="var(--color-brand-orange)" />
      <rect x="22" y="36" width="52" height="34" rx="17" fill="var(--color-canvas)" />
      <path d="M48 42L41.5 54A7.5 7.5 0 1 0 54.5 54z" fill="var(--color-tint-sky)" />
    </Spot>
  );
}
