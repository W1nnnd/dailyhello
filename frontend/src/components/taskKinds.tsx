// The three kinds of volunteer task, in words with their icon. Shared by the volunteer's and the staff's task lists.
import { ReactNode } from "react";

import type { TaskKind } from "../api/types";
import type { Key } from "../i18n";
import { IconBowl, IconBox, IconHome } from "./icons";

export const TASK_KIND: Record<TaskKind, { word: Key; icon: () => ReactNode }> = {
  visit: { word: "common.task.visit", icon: IconHome },
  meal: { word: "common.task.meal", icon: IconBowl },
  goods: { word: "common.task.goods", icon: IconBox },
};
