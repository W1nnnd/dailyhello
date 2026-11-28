// A visit: the front door of an HDB flat, its gate swung open against the corridor wall, a mat on the floor.
import { PictureProps, Spot } from "./base";

export function Door({ className }: PictureProps) {
  return (
    <Spot className={className}>
      {/* the gate, open: its frame, two bars and a rail */}
      <rect x="12" y="16" width="24" height="68" rx="2" fill="var(--color-canvas)" />
      <path d="M20 16v68M28 16v68M12 50h24" />
      {/* the door in its frame, with its handle */}
      <rect x="36" y="10" width="48" height="74" rx="2" fill="var(--color-canvas)" />
      <rect x="42" y="16" width="36" height="68" fill="var(--color-tint-peach)" />
      <circle cx="71" cy="52" r="3" fill="var(--color-charcoal)" stroke="none" />
      {/* the corridor floor and the mat */}
      <path d="M4 84h88" />
      <rect x="44" y="84" width="32" height="6" rx="2" fill="var(--color-brand-orange)" stroke="none" />
    </Spot>
  );
}
