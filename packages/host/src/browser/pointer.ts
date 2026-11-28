import { createContext } from "react";
import type { PointerEvent as Input } from "@druid-ui/client/types";

export const PointerContext = createContext<((event: Input) => void) | null>(
  null,
);
export const pointerEvents = [
  "down",
  "up",
  "move",
  "enter",
  "leave",
  "click",
  "double-click",
  "wheel",
  "cancel",
  "blur",
] as const;
