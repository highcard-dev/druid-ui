import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const version = readFileSync("game/Cargo.lock", "utf8").match(
  /name = "wasm-bindgen"\s+version = "([^"]+)"/,
)[1];
const bindgen = process.env.WASM_BINDGEN || "wasm-bindgen";
let cli;
try {
  cli = execFileSync(bindgen, ["--version"], { encoding: "utf8" }).trim();
} catch {}
if (cli !== "wasm-bindgen " + version)
  throw new Error(
    "Install the matching CLI with cargo install wasm-bindgen-cli --locked --version " +
      version,
  );
// Both builds use the same Rust sources and generated browser bindings.
// Export each result before Cargo overwrites the shared executable.
for (const webgpu of [false, true]) {
  console.log("Building Sunwake for", webgpu ? "WebGPU" : "WebGL 2");
  execFileSync(
    "cargo",
    [
      "build",
      "--manifest-path",
      "game/Cargo.toml",
      "--target-dir",
      "game/target",
      "--locked",
      ...(webgpu ? ["--features", "bevy/webgpu"] : []),
      "--release",
      "--target",
      "wasm32-unknown-unknown",
    ],
    { stdio: "inherit" },
  );
  execFileSync(
    bindgen,
    [
      "--target",
      "web",
      "--no-typescript",
      "--remove-name-section",
      "--out-dir",
      webgpu ? "public/pkg/webgpu" : "public/pkg",
      "game/target/wasm32-unknown-unknown/release/sunwake.wasm",
    ],
    { stdio: "inherit" },
  );
}
