// The picture of an item category, by the server's category code: the senior's goods rows and the donor's pledges.
// A code with no picture of its own shows the plain carton.
import { PictureProps } from "./base";
import { CannedFood } from "./CannedFood";
import { Carton } from "./Carton";
import { DiaperPack } from "./DiaperPack";
import { Fan } from "./Fan";
import { Kettle } from "./Kettle";
import { MilkTin } from "./MilkTin";
import { OilBottle } from "./OilBottle";
import { RiceSack } from "./RiceSack";
import { WipesPack } from "./WipesPack";

const BY_CODE: Record<string, (props: PictureProps) => JSX.Element> = {
  rice: RiceSack,
  oil: OilBottle,
  canned: CannedFood,
  milk_powder: MilkTin,
  adult_diapers: DiaperPack,
  wet_wipes: WipesPack,
  fan: Fan,
  kettle: Kettle,
};

export function CategoryPicture({ code, className }: PictureProps & { code: string }) {
  // Not Object.hasOwn: it came in Safari 15.4, and older iPhones would fail to draw the page (browserSupport.test.ts).
  const Picture = Object.prototype.hasOwnProperty.call(BY_CODE, code) ? BY_CODE[code] : Carton;
  return <Picture className={className} />;
}
