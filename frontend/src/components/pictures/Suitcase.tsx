// Away: a small suitcase, packed and standing, with its luggage tag.
import { PictureProps, Spot } from "./base";

export function Suitcase({ className }: PictureProps) {
  return (
    <Spot name="suitcase" className={className}>
      <path d="M38 32v-8a6 6 0 0 1 6-6h8a6 6 0 0 1 6 6v8" />
      <rect x="26" y="80" width="8" height="6" rx="2" fill={"var(--color-charcoal)"} />
      <rect x="62" y="80" width="8" height="6" rx="2" fill={"var(--color-charcoal)"} />
      <rect x="16" y="32" width="64" height="48" rx="6" fill="var(--color-tint-peach)" />
      <path d="M32 32v48M64 32v48" />
      <rect x="42" y="44" width="12" height="16" rx="2" fill="var(--color-brand-orange)" stroke="none" />
    </Spot>
  );
}
