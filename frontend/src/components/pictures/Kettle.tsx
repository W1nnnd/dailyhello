// Goods, an electric kettle: a jug with its spout, lid and handle, standing on its power base.
import { PictureProps, Spot } from "./base";

export function Kettle({ className }: PictureProps) {
  return (
    <Spot name="kettle" className={className}>
      <rect x="22" y="80" width="52" height="6" rx="2" fill="var(--color-tint-gray)" />
      <path d="M66 38H74A10 10 0 0 1 84 48V64A10 10 0 0 1 74 74H66V68H74A4 4 0 0 0 78 64V48A4 4 0 0 0 74 44H66z" fill="var(--color-canvas)" />
      <path d="M30 46L16 38V46L30 58z" fill="var(--color-tint-peach)" />
      <path d="M30 80V40A6 6 0 0 1 36 34H60A6 6 0 0 1 66 40V80z" fill="var(--color-tint-peach)" />
      <rect x="36" y="28" width="24" height="6" rx="2" fill="var(--color-canvas)" />
      <rect x="44" y="22" width="8" height="6" rx="2" fill="var(--color-canvas)" />
      <rect x="44" y="70" width="8" height="4" fill="var(--color-brand-orange)" stroke="none" />
    </Spot>
  );
}
