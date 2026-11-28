import { parse } from "@bytecodealliance/jco-transpile/wasm-tools";
import {
  decodeOpenUiDocument,
  findOpenUiDocument,
  OPENUI_SECTION,
} from "@druid-ui/client/format";

export async function embedOpenUi(
  component: Uint8Array,
  document: Uint8Array,
): Promise<Uint8Array> {
  if (findOpenUiDocument(component) !== undefined)
    throw new Error("Duplicate embedded OpenUI document");
  decodeOpenUiDocument(document);
  const escaped = Array.from(
    document,
    (byte) => `\\${byte.toString(16).padStart(2, "0")}`,
  ).join("");
  const metadata = await parse(
    `(component (@custom "${OPENUI_SECTION}" "${escaped}"))`,
  );
  const result = new Uint8Array(component.length + metadata.length - 8);
  result.set(component);
  result.set(metadata.subarray(8), component.length);
  return result;
}
