// The three kinds of volunteer task, in words with their icon (the staff's task list) and with their service's picture
// and tint (the volunteer's task card: a visit is the lavender of visits with the HDB door, a meal delivery the peach
// of meals with the bowl, a goods delivery the mint of goods with the provision bag).
import { ReactNode } from "react";

import type { TaskKind } from "../api/types";
import type { Key } from "../i18n";
import { IconBowl, IconBox, IconHome } from "./icons";
import { Bowl, Door, ProvisionBag } from "./pictures";
import type { PictureProps } from "./pictures";

export const TASK_KIND: Record<
  TaskKind,
  { word: Key; icon: () => ReactNode; picture: (props: PictureProps) => ReactNode }
> = {
  visit: { word: "common.task.visit", icon: IconHome, picture: Door },
  meal: { word: "common.task.meal", icon: IconBowl, picture: Bowl },
  goods: { word: "common.task.goods", icon: IconBox, picture: ProvisionBag },
};
