import { parse } from "@bytecodealliance/jco-transpile/wasm-tools";
import { embedOpenUi } from "../packages/build/src/document";

export async function componentFixture(
  document: string,
): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(
    await embedOpenUi(
      await parse("(component)"),
      new TextEncoder().encode(document),
    ),
  );
}
