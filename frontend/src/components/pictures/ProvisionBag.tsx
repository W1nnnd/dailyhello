// Goods: a provision bag with a sack of rice, tied at the neck, and a bottle of cooking oil standing in it.
import { PictureProps, Spot } from "./base";

export function ProvisionBag({ className }: PictureProps) {
  return (
    <Spot name="provision-bag" className={className}>
      {/* the rice sack: the gathered cloth above its tie, its shoulders, and the tie */}
      <path d="M31 24L27 12H43L39 24z" fill="var(--color-canvas)" />
      <rect x="20" y="24" width="30" height="32" rx="6" fill="var(--color-canvas)" />
      <rect x="28" y="21" width="14" height="5" rx="2" fill="var(--color-brand-orange)" stroke="none" />
      {/* the oil bottle and its cap */}
      <path d="M58 56V34a6 6 0 0 1 6-6v-8h6v8a6 6 0 0 1 6 6v22z" fill="var(--color-brand-yellow)" />
      <rect x="62" y="12" width="10" height="8" rx="2" fill="var(--color-canvas)" />
      {/* the bag in front, with its hand slot */}
      <path d="M14 42h68v38a6 6 0 0 1-6 6H20a6 6 0 0 1-6-6z" fill="var(--color-tint-peach)" />
      <rect x="38" y="52" width="20" height="8" rx="4" fill="var(--color-canvas)" />
    </Spot>
  );
}
