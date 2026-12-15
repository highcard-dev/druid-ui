import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { componentNew } from "@bytecodealliance/jco-transpile/wasm-tools";
import type { LanguageBuilder } from "./types";
import { projectSources } from "../watch";

const execute = promisify(execFile);

async function compileRust(entry: string, wit: string) {
  let stdout: string;
  try {
    ({ stdout } = await execute(
      "cargo",
      [
        "build",
        "--manifest-path",
        entry,
        "--target",
        "wasm32-unknown-unknown",
        "--release",
        "--locked",
        "--message-format=json-render-diagnostics",
      ],
      {
        cwd: dirname(entry),
        env: { ...process.env, DRUID_WIT_PATH: wit },
        maxBuffer: 16 * 1024 * 1024,
      },
    ));
  } catch (error) {
    const failure = error as NodeJS.ErrnoException & {
      stderr?: string;
      stdout?: string;
    };
    if (/wasm32-unknown-unknown.*not be installed|can't find crate for .(std|core)./s.test(failure.stderr ?? ""))
      throw new Error("Missing Rust WASM standard library. Run rustup target add wasm32-unknown-unknown and restart the build.", { cause: error });
    if (failure.code === "ENOENT")
      throw new Error(
        "Rust/Cargo is required. Install Rust, then run: rustup target add wasm32-unknown-unknown",
        { cause: error },
      );
    throw new Error(
      `Rust guest build failed:\n${failure.stdout ?? ""}\n${failure.stderr ?? String(error)}`,
      { cause: error },
    );
  }
  const artifacts = stdout
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter(
      (message) =>
        message.reason === "compiler-artifact" &&
        resolve(message.manifest_path) === entry &&
        message.target.crate_types.includes("cdylib"),
    );
  const file: string | undefined = artifacts
    .at(-1)
    ?.filenames.find((name: string) => name.endsWith(".wasm"));
  if (!file)
    throw new Error(
      "Rust guest must define a cdylib producing a WASM artifact",
    );
  // Cargo's depfile also names include_str!/include_bytes! inputs and shared
  // modules outside the entry crate. Decode Make-style escaped spaces.
  const depfile = await readFile(file.replace(/\.wasm$/, ".d"), "utf8");
  const inputs =
    (depfile.split("\n")[0]?.split(": ").slice(1).join(": ") ?? "")
      .match(/(?:\\.|[^\s])+/g)
      ?.map((path) => resolve(path.replace(/\\(.)/g, "$1"))) ?? [];
  return { component: await componentNew(await readFile(file), []), inputs };
}

export const rustBuilder: LanguageBuilder = {
  async build({ entry, witDir, outDir }) {
    const { component, inputs } = await compileRust(entry, witDir);
    const { stdout } = await execute("cargo", [
      "locate-project",
      "--workspace",
      "--message-format",
      "plain",
      "--manifest-path",
      entry,
    ]);
    const root = dirname(stdout.trim());
    return {
      component,
      dependencies: [
        ...new Set([
          ...(await projectSources(root, {
            entry,
            language: "rust",
            outDir,
          })),
          ...inputs.filter((file) => !file.startsWith(witDir + sep)),
        ]),
      ],
      watchDirectories: [root],
    };
  },
};
