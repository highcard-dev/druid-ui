import { expect, it } from "vitest";
import { contracts } from "./inspect";
function inspect(type: string, offset: number) {
  const kind = { record: { fields: [{ name: "x", type }] } };
  return contracts({
    packages: [{ name: "example:provider@1.0.0" }],
    worlds: [{ imports: {}, exports: { service: { interface: { id: 0 } } } }],
    interfaces: [
      {
        name: "service",
        package: 0,
        functions: {
          get: {
            name: "get-scene",
            kind: "async-freestanding",
            params: [],
            result: offset,
          },
        },
      },
    ],
    types: [{ kind }, { kind }],
  })[0]!;
}
it("resolves component-local type IDs before comparing contracts", () => {
  expect(inspect("u32", 0)).toEqual(inspect("u32", 1));
  expect(inspect("u32", 0).methods).toEqual(["getScene"]);
  expect(inspect("u32", 0).digest).not.toEqual(inspect("string", 0).digest);
});
