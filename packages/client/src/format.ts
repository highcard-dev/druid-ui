/** The document is metadata on the outer component, never on a nested core module. */
export const OPENUI_SECTION = "druid:openui/v1";
const header = [0, 97, 115, 109, 13, 0, 1, 0];

export function decodeOpenUiDocument(bytes: Uint8Array): string {
  const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (!source.trim()) throw new Error("Embedded OpenUI document is empty");
  return source;
}

/** Validate section framing and return the optional embedded document. */
export function findOpenUiDocument(bytes: Uint8Array): string | undefined {
  if (header.some((byte, index) => bytes[index] !== byte))
    throw new Error("Expected a WASM component");
  let offset = header.length;
  const u32 = (end: number): number => {
    let value = 0;
    for (let i = 0; i < 5; i++) {
      if (offset >= end) throw new Error("Truncated WASM section length");
      const byte = bytes[offset++]!;
      if (i === 4 && byte > 15) throw new Error("Invalid WASM u32 length");
      value += (byte & 127) * 2 ** (i * 7);
      if (!(byte & 128)) return value;
    }
    throw new Error("Invalid WASM u32 length");
  };
  let document: string | undefined;
  while (offset < bytes.length) {
    const id = bytes[offset++]!;
    const size = u32(bytes.length);
    const end = offset + size;
    if (end > bytes.length) throw new Error("Truncated WASM section");
    if (id === 0) {
      const nameSize = u32(end);
      const nameEnd = offset + nameSize;
      if (nameEnd > end) throw new Error("Truncated WASM custom section name");
      const name = new TextDecoder("utf-8", { fatal: true }).decode(
        bytes.subarray(offset, nameEnd),
      );
      if (name === OPENUI_SECTION) {
        if (document !== undefined)
          throw new Error("Duplicate embedded OpenUI document");
        document = decodeOpenUiDocument(bytes.subarray(nameEnd, end));
      }
    }
    offset = end;
  }
  return document;
}

export function readOpenUiDocument(bytes: Uint8Array): string {
  const document = findOpenUiDocument(bytes);
  if (document === undefined)
    throw new Error(
      "Missing embedded OpenUI document; rebuild with --document",
    );
  return document;
}

export type UIMode = "openui" | "canvas";

/** Identify the lifecycle, never guess a rendering mode from document metadata. */
export function detectUIMode(exports: readonly string[]): UIMode {
  const openui = exports.includes("druid:openui/client");
  const canvas = exports.includes("druid:openui/canvas-client");
  if (openui === canvas)
    throw new Error(
      "The guest must export druid:openui/client or druid:openui/canvas-client, exactly one lifecycle",
    );
  if (canvas && !exports.includes("druid:openui/viewport-client"))
    throw new Error("Canvas guests must export druid:openui/viewport-client for resize");
  return canvas ? "canvas" : "openui";
}
