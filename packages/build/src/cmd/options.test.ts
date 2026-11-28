// @vitest-environment node
import { expect, it } from "vitest";
import { parseOptions } from "./options";
it("accepts the new language selection alongside WIT and watch options", () => {
  expect(
    parseOptions([
      "guest/main.zig",
      "dist",
      "--language=zig",
      "--watch",
      "--wit=custom.wit",
    ]),
  ).toMatchObject({ language: "zig", watch: true, witFiles: ["custom.wit"] });
  expect(parseOptions(["guest/main.c", "--language=c"]).language).toBe("c");
  expect(
    parseOptions(["Cargo.toml", "--rust", "--language=rust"]).language,
  ).toBe("rust");
  expect(parseOptions(["index.ts"]).language).toBeUndefined();
});
it("rejects unknown and conflicting languages regardless of argument order", () => {
  for (const args of [
    ["--rust", "--language=c"],
    ["--language=zig", "--rust"],
    ["--language=c", "--language=zig"],
    ["--language=unknown"],
  ])
    expect(() => parseOptions(["entry", ...args])).toThrow(/language/i);
});
