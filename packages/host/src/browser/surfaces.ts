import { createContext } from "react";
import type { Surfaces } from "../bridge/browser/surfaces";
export { Surfaces } from "../bridge/browser/surfaces";

export const BrowserSurfacesContext = createContext<Surfaces | null>(null);
