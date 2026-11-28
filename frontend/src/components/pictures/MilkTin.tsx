// Goods, milk powder: a tall tin under its wide lid, a drop of milk on its side.
import { PictureProps, Spot } from "./base";

export function MilkTin({ className }: PictureProps) {
  return (
    <Spot name="milk_powder" className={className}>
      <path d="M26 30H70V80A6 6 0 0 1 64 86H32A6 6 0 0 1 26 80z" fill="var(--color-tint-sky)" />
      <rect x="27" y="31" width="42" height="4" fill="var(--color-brand-orange)" stroke="none" />
      <path d="M24 30V24A6 6 0 0 1 30 18H66A6 6 0 0 1 72 24V30z" fill="var(--color-canvas)" />
      <path d="M48 46L40.2 60.5A9 9 0 1 0 55.8 60.5z" fill="var(--color-canvas)" />
    </Spot>
  );
}
