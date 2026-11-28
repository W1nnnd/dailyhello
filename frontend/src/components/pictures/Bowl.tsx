// Meals: a bowl of hot hawker food, noodles heaped over the rim, steam rising.
import { PictureProps, Spot } from "./base";

export function Bowl({ className }: PictureProps) {
  return (
    <Spot name="bowl" className={className}>
      <path d="M34 30q-4-4.5 0-9q4-4.5 0-9M48 30q-4-4.5 0-9q4-4.5 0-9M62 30q-4-4.5 0-9q4-4.5 0-9" />
      <path d="M22 46a26 12 0 0 1 52 0z" fill="var(--color-brand-yellow)" />
      <rect x="36" y="70" width="24" height="12" rx="2" fill="var(--color-canvas)" />
      <path d="M12 46h72a36 30 0 0 1-72 0z" fill="var(--color-canvas)" stroke="none" />
      <path d="M12 46h72a36 30 0 0 1-2.06 10H14.06A36 30 0 0 1 12 46z" fill="var(--color-brand-orange)" stroke="none" />
      <path d="M12 46h72a36 30 0 0 1-72 0z" />
    </Spot>
  );
}
