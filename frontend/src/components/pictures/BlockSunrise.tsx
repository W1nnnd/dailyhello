// The scene: the morning hello at the block. Three HDB blocks seen from the front, each on its void deck, with the
// sun of the brand mark rising between them in the morning, up in the sky by day, and a moon over lit windows in
// the evening. Drawn on 480 by 240; the horizon is the bottom edge. When the box is not 2:1 the drawing keeps its
// foot and crops its sides (or the empty top of the sky): the sun and the tall block stay in the middle 60%.
import type { TimeOfDay } from "../../utils/time";
import { Frame, PictureProps } from "./base";

const SKY: Record<TimeOfDay, string> = {
  morning: "var(--sky-morning-bg)",
  day: "var(--sky-day-bg)",
  evening: "var(--sky-evening-bg)",
};

const FIT = "xMidYMax slice"; // i18n-ignore: an SVG attribute's value (keep the foot, crop the sides), not words
const HORIZON = 240;
const STOREY = 24;
const BAY = 24; // a 12px window and the 12px of wall beside it
const DECK = 24; // the void deck: a 6px beam over 18px openings
// A window's two louvre slats are the one line lighter than the 2px outline: at 2px they read as "=" at large sizes.
const SLAT = 1.25;

interface BlockProps {
  x: number;
  bays: number;
  storeys: number;
  fill: string;
  /** A slab block: a common corridor runs along every floor. */
  corridors?: boolean;
  /** The lift motor room on the roof, by its offset from the block's left edge. */
  roofRoom?: number;
  /** Windows with the light on, as "storey-bay" counted from the top left. */
  lit?: string[];
}

function Block({ x, bays, storeys, fill, corridors = false, roofRoom, lit = [] }: BlockProps) {
  const width = bays * BAY + 12;
  const deck = HORIZON - DECK;
  const top = deck - storeys * STOREY;
  const below = HORIZON + 2; // the foot's own line falls outside the box
  // One outline, open to what is behind it under the void deck.
  const body =
    `M${x},${top}h${width}V${below}H${x}z` +
    Array.from({ length: bays }, (_, b) => `M${x + 10 + b * BAY},${below}V${deck + 8}a2,2,0,0,1,2,-2h12a2,2,0,0,1,2,2V${below}z`).join("");
  const floors = Array.from({ length: corridors ? storeys : 1 }, (_, s) => `M${x},${deck - s * STOREY}h${width}`).join("");
  const lights = [];
  let louvres = "";
  for (let s = 0; s < storeys; s++) {
    for (let b = 0; b < bays; b++) {
      const wx = x + 12 + b * BAY;
      const wy = top + s * STOREY + 6;
      if (lit.includes(`${s}-${b}`)) {
        lights.push(
          <rect key={`${s}-${b}`} data-part="light" x={wx} y={wy} width="12" height="12" rx="2" fill="var(--color-brand-yellow)" stroke="none" />,
        );
      }
      louvres += `M${wx + 1},${wy + 3}h10M${wx + 1},${wy + 9}h10`;
    }
  }
  return (
    <g>
      {roofRoom !== undefined && <rect x={x + roofRoom} y={top - 10} width="30" height="10" fill={fill} />}
      <path d={body} fill={fill} fillRule="evenodd" />
      <path d={floors} />
      {lights}
      <path d={louvres} strokeWidth={SLAT} />
    </g>
  );
}

const LIGHTS = {
  slab: ["0-1", "1-3", "2-0", "2-2", "4-1", "5-3"],
  low: ["0-0", "1-2", "2-3"],
  point: ["0-2", "1-0", "3-1"],
};

export function BlockSunrise({ time, className }: PictureProps & { time: TimeOfDay }) {
  const evening = time === "evening";
  return (
    <Frame kind="scene" viewBox="0 0 480 240" fit={FIT} time={time} className={className}>
      <rect x="-480" y="-240" width="1440" height="482" fill={SKY[time]} stroke="none" />
      {time === "morning" && <circle data-part="sun" cx="274" cy="176" r="80" fill="var(--color-brand-orange)" stroke="none" />}
      {time === "day" && <circle data-part="sun" cx="274" cy="92" r="26" fill="var(--color-brand-orange)" stroke="none" />}
      {evening && (
        <path data-part="moon" d="M273.3 66A26 26 0 1 0 297.7 102.6A22 22 0 0 1 273.3 66z" fill="var(--color-brand-yellow)" stroke="none" />
      )}
      <Block x={96} bays={4} storeys={6} fill="var(--color-tint-mint)" corridors roofRoom={66} lit={evening ? LIGHTS.slab : []} />
      <Block x={220} bays={4} storeys={3} fill="var(--color-canvas)" lit={evening ? LIGHTS.low : []} />
      {/* cream: no service's tint, no care state's, and not the morning's yellow sky behind it */}
      <Block x={344} bays={3} storeys={4} fill="var(--color-tint-cream)" lit={evening ? LIGHTS.point : []} />
    </Frame>
  );
}
