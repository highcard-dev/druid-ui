// @vitest-environment node
import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import { parse } from "@bytecodealliance/jco-transpile/wasm-tools";
import { componentFixture } from "../../../tests/component";
import { readOpenUiDocument, findOpenUiDocument } from "./format";
import { embedOpenUi } from "../../build/src/document";

it("round trips Unicode, escaping and long document lengths without touching existing sections", async () => {
  const source = 'root = Text("Héllo 🌍 \\")\n' + "// x\n".repeat(20_000);
  const component = await parse('(component (@custom "unrelated" "keep"))');
  const packed = await embedOpenUi(component, new TextEncoder().encode(source));
  expect(packed.subarray(0, component.length)).toEqual(component);
  expect(readOpenUiDocument(packed)).toBe(source);
  await expect(
    embedOpenUi(packed, new TextEncoder().encode(source)),
  ).rejects.toThrow("Duplicate");
});

it("rejects missing, duplicate, empty and invalid UTF-8 documents", async () => {
  const bare = await parse("(component)");
  expect(findOpenUiDocument(bare)).toBeUndefined();
  expect(() => readOpenUiDocument(bare)).toThrow("Missing embedded");
  for (const payload of ['""', '"  "', '"\\ff"']) {
    const bytes = await parse(
      `(component (@custom "druid:openui/v1" ${payload}))`,
    );
    expect(() => readOpenUiDocument(bytes)).toThrow();
  }
  const one = await componentFixture('root = Text("one")');
  const two = new Uint8Array([...one, ...one.subarray(8)]);
  expect(() => readOpenUiDocument(two)).toThrow("Duplicate");
  const nested = await parse(
    '(component (core module (@custom "druid:openui/v1" "nested")))',
  );
  expect(findOpenUiDocument(nested)).toBeUndefined();
});

it("bounds every section length and custom name", async () => {
  const header = await parse("(component)");
  for (const suffix of [
    [0],
    [0, 128],
    [0, 255, 255, 255, 255, 16],
    [0, 5, 0],
    [0, 1, 4],
    [0, 0],
  ]) {
    expect(() =>
      readOpenUiDocument(new Uint8Array([...header, ...suffix])),
    ).toThrow();
  }
  expect(() =>
    readOpenUiDocument(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])),
  ).toThrow("component");
});

it.skipIf(!process.env.WASM_TOOLS)(
  "matches the native wasm-tools encoder byte for byte",
  async () => {
    const source = 'root = Text("Héllo 🌍")\n' + "// long\n".repeat(2000);
    const document = new TextEncoder().encode(source);
    const escaped = Array.from(
      document,
      (b) => `\\${b.toString(16).padStart(2, "0")}`,
    ).join("");
    const native = execFileSync(process.env.WASM_TOOLS!, ["parse"], {
      input: `(component (@custom "druid:openui/v1" "${escaped}"))`,
    });
    const packed = await embedOpenUi(await parse("(component)"), document);
    expect(new Uint8Array(native)).toEqual(packed);
    expect(readOpenUiDocument(native)).toBe(source);
  },
);

it("detects exclusive canonical lifecycle exports without guessing from other interfaces", async () => {
  const { detectUIMode } = await import("./format");
  expect(detectUIMode(["druid:openui/client"])).toBe("openui");
  expect(
    detectUIMode(["druid:openui/client", "druid:openui/viewport-client"]),
  ).toBe("openui");
  expect(() => detectUIMode(["druid:openui/canvas-client"])).toThrow(
    "viewport-client",
  );
  expect(
    detectUIMode([
      "druid:openui/canvas-client",
      "druid:openui/viewport-client",
      "druid:openui/keyboard",
    ]),
  ).toBe("canvas");
  for (const names of [
    [],
    ["client"],
    ["druid:openui/client", "druid:openui/canvas-client"],
  ])
    expect(() => detectUIMode(names)).toThrow("exactly one lifecycle");
});
