// Goods: a provision bag with a sack of rice and a bottle of cooking oil standing in it.
import { PictureProps, Spot } from "./base";

export function ProvisionBag({ className }: PictureProps) {
  return (
    <Spot className={className}>
      {/* the rice sack, its seam and its round label */}
      <rect x="20" y="16" width="30" height="40" rx="6" fill="var(--color-canvas)" />
      <path d="M26 24h18" />
      <circle cx="35" cy="34" r="5" fill="var(--color-brand-orange)" stroke="none" />
      {/* the oil bottle and its cap */}
      <path d="M58 56V34a6 6 0 0 1 6-6v-8h6v8a6 6 0 0 1 6 6v22z" fill="var(--color-brand-yellow)" />
      <rect x="62" y="12" width="10" height="8" rx="2" fill="var(--color-canvas)" />
      {/* the bag in front, with its hand slot */}
      <path d="M14 42h68v38a6 6 0 0 1-6 6H20a6 6 0 0 1-6-6z" fill="var(--color-tint-peach)" />
      <rect x="38" y="52" width="20" height="8" rx="4" fill="var(--color-canvas)" />
    </Spot>
  );
}
