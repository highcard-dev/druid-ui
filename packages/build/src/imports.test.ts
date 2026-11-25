import { expect, it } from "vitest";
import { validateWasiImports } from "./imports";
it("accepts the portable browser subset and denies filesystem/network grants", () => {
  for (const language of ["rust", "c", "zig", "typescript"]) {
    expect(() =>
      validateWasiImports(
        "import wasi:clocks/monotonic-clock@0.2.8;\nimport wasi:keyvalue/store@0.2.0-draft2;",
        language,
      ),
    ).not.toThrow();
    expect(() =>
      validateWasiImports("import wasi:sockets/tcp@0.2.8;", language),
    ).toThrow("Unsupported native WASI");
  }
  expect(() =>
    validateWasiImports("import wasi:filesystem/types@0.2.12;", "typescript"),
  ).not.toThrow();
  expect(() =>
    validateWasiImports("import wasi:filesystem/types@0.2.12;", "c"),
  ).toThrow();
});
