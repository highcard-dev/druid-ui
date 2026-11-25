import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { open, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { componentNew } from "@bytecodealliance/jco-transpile/wasm-tools";
import type { LanguageBuildContext } from "./types";
import { projectSources } from "../watch";

const execute = promisify(execFile);

export async function nativeCommand(
  command: string,
  args: string[],
  description: string,
  guidance: string,
  env = process.env,
  stdoutFile?: string,
): Promise<string> {
  try {
    if (stdoutFile) {
      const output = await open(stdoutFile, "w");
      try {
        await new Promise<void>((done, reject) => {
          const child = spawn(command, args, {
            env,
            stdio: ["ignore", output.fd, "pipe"],
            timeout: 120_000,
          });
          let stderr = "";
          child.stderr!.setEncoding("utf8");
          child.stderr!.on("data", (chunk: string) => {
            stderr += chunk;
          });
          child.once("error", reject);
          child.once("close", (code, signal) =>
            code === 0
              ? done()
              : reject(
                  new Error(stderr || `Compiler exited with ${signal ?? code}`),
                ),
          );
        });
        return "";
      } finally {
        await output.close();
      }
    }
    return (
      await execute(command, args, {
        env,
        maxBuffer: 16 * 1024 * 1024,
        timeout: 120_000,
      })
    ).stdout;
  } catch (error) {
    const failure = error as NodeJS.ErrnoException & {
      stdout?: string;
      stderr?: string;
    };
    if (failure.code === "ENOENT") throw new Error(guidance, { cause: error });
    throw new Error(
      `${description}:\n${failure.stdout ?? ""}\n${failure.stderr ?? String(error)}`,
      { cause: error },
    );
  }
}

export async function prepareNative(context: LanguageBuildContext) {
  const sdk = process.env.WASI_SDK_PATH;
  const guidance =
    "WASI SDK 34 is required. Install it and set WASI_SDK_PATH to its installation directory.";
  if (!sdk) throw new Error(guidance);
  const sdkDir = resolve(sdk);
  let version: string;
  try {
    version = await readFile(join(sdkDir, "VERSION"), "utf8");
  } catch (error) {
    throw new Error(guidance, { cause: error });
  }
  if (!/^34\.0(?:\s|$)/.test(version)) throw new Error(guidance);
  const bindingGuidance =
    "wit-bindgen 0.63.0 is required on PATH. Install with: cargo install --locked wit-bindgen-cli --version 0.63.0";
  const bindingVersion = await nativeCommand(
    "wit-bindgen",
    ["--version"],
    "Unable to check wit-bindgen",
    bindingGuidance,
  );
  if (!/\b0\.63\.0\b/.test(bindingVersion)) throw new Error(bindingGuidance);
  await nativeCommand(
    "wit-bindgen",
    [
      "c",
      context.witDir,
      "--world",
      context.worldName,
      "--rename-world",
      "druid",
      "--out-dir",
      context.stagingDir,
    ],
    "C WIT binding generation failed",
    bindingGuidance,
  );
  return {
    clang: join(
      sdkDir,
      "bin",
      process.platform === "win32" ? "clang.exe" : "clang",
    ),
    sdkDir,
    guidance,
  };
}

export async function linkNative(
  context: LanguageBuildContext,
  tools: Awaited<ReturnType<typeof prepareNative>>,
  source: string,
  language: "c" | "zig",
) {
  const output = join(context.stagingDir, "guest.core.wasm");
  await nativeCommand(
    tools.clang,
    [
      "-mexec-model=reactor",
      "-O2",
      "-I",
      context.stagingDir,
      source,
      join(context.stagingDir, "druid.c"),
      join(context.stagingDir, "druid_component_type.o"),
      "-o",
      output,
    ],
    `${language === "c" ? "C" : "Zig"} guest build failed`,
    tools.guidance,
  );
  let component: Uint8Array;
  try {
    component = await componentNew(await readFile(output), []);
  } catch (error) {
    throw new Error(
      "Native guest component creation failed. Use Druid WIT imports for browser capabilities; native WASI filesystem, sockets and process imports are unsupported.",
      { cause: error },
    );
  }
  return {
    component,
    dependencies: await projectSources(dirname(context.entry), {
      entry: context.entry,
      language,
      outDir: dirname(context.stagingDir),
    }),
  };
}
