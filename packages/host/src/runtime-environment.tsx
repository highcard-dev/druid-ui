import { createContext } from "react";
import type { CanvasRuntimeOptions } from "./bridge/session";
import type { ToolProvider } from "./tools";
import type { AdditionalImports, ResourceFetcher } from "./wasm";
import type { ConfirmHttpRequest } from "./bridge/browser/http";

/** Trusted host configuration; each embedded guest creates its own sessions. */
export interface RuntimeEnvironment {
  execution?: import("./bridge/capabilities").Execution;
  initializing?: boolean;
  preparationCache?: import("./bridge/preparation-cache").CanvasPreparationCache;
  canvasRuntime?: CanvasRuntimeOptions;
  sourceUrl?: string;
  signal?: AbortSignal;
  dispatch?: (name: string, params: Record<string, unknown>) => void;
  toolProvider?: ToolProvider;
  additionalImports?: AdditionalImports;
  confirmHttpRequest?: ConfirmHttpRequest;
  fetchCanvasResource?: ResourceFetcher;
}
export const RuntimeEnvironmentContext =
  createContext<RuntimeEnvironment | null>(null);
export const fetchCanvas: ResourceFetcher = (input, init) =>
  fetch(input, { ...init, credentials: "omit" });
