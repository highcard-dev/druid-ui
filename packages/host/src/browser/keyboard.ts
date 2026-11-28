import { createContext } from "react";
import type { KeyEvent } from "@druid-ui/client/types";

export const KeyboardContext = createContext<
  ((event: KeyEvent) => void) | null
>(null);
