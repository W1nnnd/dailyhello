// Goods, cooking oil: a tall bottle of golden oil with a short neck, its cap and a plain label.
import { PictureProps, Spot } from "./base";

export function OilBottle({ className }: PictureProps) {
  return (
    <Spot name="oil" className={className}>
      <rect x="38" y="14" width="20" height="10" rx="2" fill="var(--color-brand-orange)" />
      <path d="M30 80V44A12 12 0 0 1 42 32V24H54V32A12 12 0 0 1 66 44V80A6 6 0 0 1 60 86H36A6 6 0 0 1 30 80z" fill="var(--color-brand-yellow)" />
      <rect x="31" y="54" width="34" height="20" fill="var(--color-canvas)" stroke="none" />
    </Spot>
  );
}
