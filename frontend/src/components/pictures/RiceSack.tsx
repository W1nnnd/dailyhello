// Goods, rice: a sack tied at the neck, its gathered top above the tie, an ear of rice on its front.
import { PictureProps, Spot } from "./base";

// The grains of the ear, each a 6 by 10 pill: [x, y, turn]
const GRAINS: [number, number, number][] = [
  [45, 46, 0],
  [39, 54, -30],
  [51, 54, 30],
  [39, 64, -30],
  [51, 64, 30],
];

export function RiceSack({ className }: PictureProps) {
  return (
    <Spot name="rice" className={className}>
      <path d="M40 24L34 10H62L56 24z" fill="var(--color-canvas)" />
      <path d="M40 24H56L74 42V80A6 6 0 0 1 68 86H28A6 6 0 0 1 22 80V42z" fill="var(--color-canvas)" />
      <rect x="36" y="21" width="24" height="6" rx="2" fill="var(--color-brand-orange)" stroke="none" />
      <path d="M48 58V78" />
      {GRAINS.map(([x, y, turn]) => (
        <rect
          key={`${x}-${y}`}
          x={x}
          y={y}
          width="6"
          height="10"
          rx="3"
          fill="var(--color-brand-yellow)"
          transform={turn ? `rotate(${turn} ${x + 3} ${y + 5})` : undefined}
        />
      ))}
    </Spot>
  );
}
