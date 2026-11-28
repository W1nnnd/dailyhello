// Goods, adult diapers: a soft pack with a hand slot, a diaper shown on its front.
import { PictureProps, Spot } from "./base";

export function DiaperPack({ className }: PictureProps) {
  return (
    <Spot name="adult_diapers" className={className}>
      <rect x="18" y="22" width="60" height="64" rx="6" fill="var(--color-tint-lavender)" />
      <rect x="38" y="30" width="20" height="8" rx="4" fill="var(--color-canvas)" />
      {/* the diaper: its waistband, and the two leg openings curving in to a narrow middle */}
      <path d="M30 48H66V58A14 14 0 0 0 54 72H42A14 14 0 0 0 30 58z" fill="var(--color-canvas)" />
      <path d="M30 56H66" />
      <rect x="26" y="49" width="4" height="6" fill="var(--color-brand-orange)" stroke="none" />
      <rect x="66" y="49" width="4" height="6" fill="var(--color-brand-orange)" stroke="none" />
    </Spot>
  );
}
