// A visit: the front door of an HDB flat, its gate swung open flat against the corridor wall, a mat on the floor.
// The gate is a slim frame with one bar, so the door reads first even at 48px (a full grille read as a cage).
import { PictureProps, Spot } from "./base";

export function Door({ className }: PictureProps) {
  return (
    <Spot name="door" className={className}>
      {/* the gate, open: its frame and one bar */}
      <rect x="12" y="18" width="18" height="66" rx="2" fill="var(--color-canvas)" />
      <path d="M21 18v66" />
      {/* the door in its frame, with its handle */}
      <rect x="34" y="10" width="50" height="74" rx="2" fill="var(--color-canvas)" />
      <rect x="40" y="16" width="38" height="68" fill="var(--color-tint-peach)" />
      <circle cx="71" cy="52" r="3" fill="var(--color-charcoal)" stroke="none" />
      {/* the corridor floor and the mat */}
      <path d="M4 84h88" />
      <rect x="44" y="84" width="32" height="6" rx="2" fill="var(--color-brand-orange)" stroke="none" />
    </Spot>
  );
}
