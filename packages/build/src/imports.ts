const portable =
  /^wasi:(clocks\/(wall-clock|monotonic-clock)|io\/poll|random\/(random|insecure|insecure-seed))@0\.2\.(8|12)$/;
const keyvalue = "wasi:keyvalue/store@0.2.0-draft2";
// QuickJS embeds these unused runtime contracts. The browser supplies denied
// adapters, never files, environment values, process control or native IO.
const quickjsRuntime =
  /^wasi:(cli\/(environment|exit|stdin|stdout|stderr|terminal-input|terminal-output|terminal-stdin|terminal-stdout|terminal-stderr)|io\/(error|streams)|filesystem\/(types|preopens))@0\.2\.12$/;

export function validateWasiImports(contract: string, language: string) {
  for (const [, name] of contract.matchAll(/^\s*import (wasi:[^;]+);/gm)) {
    if (
      portable.test(name!) ||
      name === keyvalue ||
      (language === "typescript" && quickjsRuntime.test(name!))
    )
      continue;
    throw new Error(
      `Unsupported native WASI import: ${name}. Only the documented browser clock, poll, random and scoped key-value interfaces are available.`,
    );
  }
}
