import { call, log } from "druid:openui/host";
import type { JsonValue } from "./types";

async function callTool<T extends JsonValue = JsonValue>(
  operation: string,
  params: Record<string, JsonValue>,
): Promise<T> {
  try {
    return JSON.parse(await call(operation, JSON.stringify(params))) as T;
  } catch (cause) {
    throw cause instanceof Error ? cause : new Error(String(cause));
  }
}

export const host = { callTool, log };
export type HostContext = typeof host;
