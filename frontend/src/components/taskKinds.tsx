// The three kinds of volunteer task, in words with their icon. Shared by the volunteer's and the staff's task lists.
import { ReactNode } from "react";

import type { TaskKind } from "../api/types";
import { IconBowl, IconBox, IconHome } from "./icons";

export const TASK_KIND: Record<TaskKind, { word: string; icon: () => ReactNode }> = {
  visit: { word: "Home visit", icon: IconHome },
  meal: { word: "Meal delivery", icon: IconBowl },
  goods: { word: "Goods delivery", icon: IconBox },
};
