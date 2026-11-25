import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { LanguageBuildContext, LanguageBuilder } from "./types";
import { prepareNative, linkNative, nativeCommand } from "./native";

export const zigBuilder: LanguageBuilder = {
  async build(context) {
    const tools = await prepareNative(context);
    return linkNative(
      context,
      tools,
      await compileZig(context, tools.sdkDir),
      "zig",
    );
  },
};

async function compileZig(
  context: LanguageBuildContext,
  sdkDir: string,
): Promise<string> {
  const guidance =
    "Zig 0.17.1 is required on PATH. Install it from https://ziglang.org/download/.";
  const cache =
    process.env.ZIG_GLOBAL_CACHE_DIR ??
    join(dirname(context.stagingDir), ".druid-cache", "zig");
  await mkdir(cache, { recursive: true });
  const env = { ...process.env, ZIG_GLOBAL_CACHE_DIR: cache };
  const version = await nativeCommand(
    "zig",
    ["version"],
    "Unable to check Zig",
    guidance,
    env,
  );
  if (version.trim() !== "0.17.1") throw new Error(guidance);
  // An explicit libc configuration prevents translate-c from using host headers,
  // especially when cross-compiling on macOS.
  const sysroot = join(sdkDir, "share", "wasi-sysroot");
  const libc = join(context.stagingDir, "libc.txt");
  await writeFile(
    libc,
    [
      `include_dir=${join(sysroot, "include", "wasm32-wasip1")}`,
      `sys_include_dir=${join(sysroot, "include", "wasm32-wasip1")}`,
      `crt_dir=${join(sysroot, "lib", "wasm32-wasip1")}`,
      "msvc_lib_dir=",
      "kernel32_lib_dir=",
      "gcc_dir=",
      "darwin_sdk_dir=",
      "",
    ].join("\n"),
  );
  const bindings = join(context.stagingDir, "druid.zig");
  // Zig 0.17.1 translate-c can stall when stdout is a pipe. Write directly
  // to a file descriptor instead of buffering generated declarations in Node.
  await nativeCommand(
    "zig",
    [
      "translate-c",
      "-target",
      "wasm32-wasi",
      "--libc",
      libc,
      "-lc",
      join(context.stagingDir, "druid.h"),
    ],
    "Zig WIT header translation failed",
    guidance,
    env,
    bindings,
  );
  const output = join(context.stagingDir, "guest.o");
  await nativeCommand(
    "zig",
    [
      "build-obj",
      "-target",
      "wasm32-wasi",
      "-O",
      "small",
      "--libc",
      libc,
      "-lc",
      "--dep",
      "druid",
      `-Mroot=${context.entry}`,
      "-target",
      "wasm32-wasi",
      `-Mdruid=${bindings}`,
      `-femit-bin=${output}`,
      "--cache-dir",
      join(context.stagingDir, ".zig-cache"),
    ],
    "Zig guest build failed",
    guidance,
    env,
  );
  return output;
}
