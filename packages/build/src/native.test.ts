// @vitest-environment node
import { testDirectory } from "../test/directory";
import { readOpenUiDocument } from "@druid-ui/client/format";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cp,
  mkdir,
  readFile,
  readdir,
  symlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { buildWasm } from "./index";
import { createToolSession } from "../../host/src/tools";

const execute = promisify(execFile);
afterEach(() => vi.unstubAllEnvs());

async function fixture(language: "c" | "zig") {
  const directory = await testDirectory("native-");
  const project = join(directory, "space in project");
  await cp(`examples/${language}-client/guest`, join(project, "guest"), {
    recursive: true,
  });
  const wit = join(project, "world.wit");
  await cp(`examples/${language}-client/world.wit`, wit);
  const document = join(project, "view.openui");
  await writeFile(document, "native document");
  return {
    entry: join(project, "guest", `main.${language}`),
    language,
    name: "index",
    document,
    outDir: join(project, "guest", "dist"),
    wit,
  };
}

it("explains the missing WASI SDK and cleans staging without publishing", async () => {
  const options = await fixture("c");
  vi.stubEnv("WASI_SDK_PATH", "");
  await expect(buildWasm(options)).rejects.toThrow("set WASI_SDK_PATH");
  expect(await readdir(options.outDir)).toEqual([]);
});

const nativeTests = describe.skipIf(process.env.DRUID_TEST_NATIVE !== "1");
nativeTests("real C and Zig guests", () => {
  for (const language of ["c", "zig"] as const) {
    it(`${language}: awaits host calls, custom WIT, Unicode and concurrent actions in both JCO versions`, async () => {
      const options = await fixture(language);
      const result = await buildWasm(options);
      expect(result.dependencies).toEqual(
        expect.arrayContaining([
          options.entry,
          options.document,
          options.wit,
          join(
            dirname(options.entry),
            language === "c" ? "settings.h" : "settings.zig",
          ),
        ]),
      );
      expect(
        result.dependencies.every(
          (file) => !file.includes(".build-") && !file.includes(".druid-cache"),
        ),
      ).toBe(true);
      expect(readOpenUiDocument(await readFile(result.file))).toBe(
        "native document",
      );

      // Exercise both the build package's transpiler and the browser host's version.
      for (const manifest of [
        "packages/build/package.json",
        "packages/host/package.json",
      ]) {
        const require = createRequire(resolve(manifest));
        const { generate, $init } = await import(
          pathToFileURL(
            require.resolve("@bytecodealliance/jco-transpile/component"),
          ).href
        );
        await $init;
        const generated = generate(await readFile(result.file), {
          name: "client",
          instantiation: { tag: "async" },
          noTypescript: true,
          noNodejsCompat: true,
          base64Cutoff: 0,
        });
        const files = new Map<string, Uint8Array>(generated.files);
        const module = await import(
          `data:text/javascript;base64,${Buffer.from(files.get("client.js")!).toString("base64")}`
        );
        const values = new Map([["$seed", '"seed 🌳"']]);
        const pending = new Map<string, (json: string) => void>();
        const logs: string[] = [];
        const controller = new AbortController();
        const session = createToolSession(controller.signal, () => ({
          echo: async (params) => {
            if (params.fail) throw new Error("Denied 🌳");
            if (params.message === "Native guest ready ✓")
              return params.message;
            return new Promise<string>((done) =>
              pending.set(String(params.message), done),
            );
          },
        }));
        const { client } = await module.instantiate(
          (file: string) =>
            WebAssembly.compile(new Uint8Array(files.get(file)!)),
          {
            "example:native/extension": {
              decorate: (json: string) =>
                JSON.stringify({ copied: JSON.parse(json) }),
            },
            "druid:openui/host": {
              log: (message: string) => logs.push(message),
              call: session.call,
            },
            "druid:openui/state": {
              getValue: (key: string) => values.get(key),
              setValue: (key: string, value: string) => {
                if (!controller.signal.aborted) values.set(key, value);
              },
            },
          },
        );
        await client.init();
        expect(JSON.parse(values.get("$init")!)).toBe("Native guest ready ✓");
        expect(JSON.parse(values.get("$copied")!)).toEqual({
          copied: "seed 🌳",
        });
        const first = client.handleAction("First", '{"message":"first 🌳"}');
        const second = client.handleAction("Second", '{"message":"second ✓"}');
        await expect.poll(() => pending.size).toBe(2);
        pending.get("second ✓")!("second ✓");
        await second;
        expect(values.has("$first")).toBe(false);
        pending.get("first 🌳")!("first 🌳");
        await first;
        expect(JSON.parse(values.get("$first")!)).toBe("first 🌳");
        expect(JSON.parse(values.get("$second")!)).toBe("second ✓");
        await client.handleAction("LoadMessage", '{"fail":true}');
        expect(JSON.parse(values.get("$message")!)).toBe(
          "Host rejected the request",
        );
        expect(logs).toContain("Denied 🌳");
        const stale = client.handleAction("LoadMessage", '{"message":"stale"}');
        await expect.poll(() => pending.has("stale")).toBe(true);
        controller.abort();
        await stale;
        pending.get("stale")!("late response");
        expect(JSON.parse(values.get("$message")!)).toBe(
          "Host rejected the request",
        );
      }

      const original = await readFile(result.file);
      const source = await readFile(options.entry);
      if (language === "c") {
        await writeFile(
          options.entry,
          "#include <stdio.h>\n" +
            source
              .toString()
              .replace(
                "  task->init = true;",
                '  puts("unsupported native IO");\n  task->init = true;',
              ),
        );
        await expect(buildWasm(options)).rejects.toThrow(
          "Native guest component creation failed",
        );
        expect(await readFile(result.file)).toEqual(original);
      }
      await writeFile(options.entry, "invalid native source!");
      await expect(buildWasm(options)).rejects.toThrow("guest build failed");
      expect(await readFile(result.file)).toEqual(original);
      expect(readOpenUiDocument(await readFile(result.file))).toBe(
        "native document",
      );
      await writeFile(options.entry, source);
      await expect(
        buildWasm({
          ...options,
          document: join(options.outDir, "missing.openui"),
        }),
      ).rejects.toThrow();
      expect(await readFile(result.file)).toEqual(original);
      expect(readOpenUiDocument(await readFile(result.file))).toBe(
        "native document",
      );
      await buildWasm(options);
      expect(
        (await readdir(options.outDir)).filter((name) =>
          /^\.(build|wit)-/.test(name),
        ),
      ).toEqual([]);
    }, 120_000);

    it(`${language}: rebuilds in CLI watch mode and recovers from a compiler failure`, async () => {
      const options = await fixture(language);
      const command = resolve("packages/build/bin/build.js");
      const args = [
        command,
        options.entry,
        options.outDir,
        `--language=${language}`,
        `--name=${options.name}`,
        `--wit=${options.wit}`,
        `--document=${options.document}`,
        "--watch",
      ];
      const child = spawn(process.execPath, args, {
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          ...process.env,
          CHOKIDAR_USEPOLLING: "true",
          CHOKIDAR_INTERVAL: "100",
        },
      });
      let output = "";
      child.on("error", (error) => {
        output += String(error);
      });
      child.stdout.on("data", (data) => {
        output += String(data);
      });
      child.stderr.on("data", (data) => {
        output += String(data);
      });
      const built = () => {
        if (child.exitCode !== null || child.signalCode)
          throw new Error(`Watcher exited: ${output}`);
        return (output.match(/Built /g) ?? []).length;
      };
      try {
        await expect.poll(built, { timeout: 60_000 }).toBeGreaterThanOrEqual(1);
        const original = await readFile(join(options.outDir, "index.wasm"));
        const source = await readFile(options.entry);
        await writeFile(options.entry, "invalid native source!");
        await expect
          .poll(() => output, { timeout: 60_000 })
          .toContain("guest build failed");
        expect(await readFile(join(options.outDir, "index.wasm"))).toEqual(
          original,
        );
        const count = built();
        await writeFile(options.entry, source);
        await expect.poll(built, { timeout: 60_000 }).toBeGreaterThan(count);
        const headerCount = built();
        const settings = join(
          dirname(options.entry),
          language === "c" ? "settings.h" : "settings.zig",
        );
        await writeFile(
          settings,
          (await readFile(settings, "utf8")) + "\n// watch change\n",
        );
        await expect
          .poll(built, { timeout: 60_000 })
          .toBeGreaterThan(headerCount);
        const addCount = built();
        await writeFile(
          join(dirname(options.entry), language === "c" ? "new.h" : "new.zig"),
          "// new project input\n",
        );
        await expect.poll(built, { timeout: 60_000 }).toBeGreaterThan(addCount);
        const witCount = built();
        await writeFile(
          options.wit,
          (await readFile(options.wit, "utf8")) + "\n// WIT change\n",
        );
        await expect.poll(built, { timeout: 60_000 }).toBeGreaterThan(witCount);
        const depDir = join(dirname(options.wit), "deps", "extra");
        await mkdir(depDir, { recursive: true });
        const dep = join(depDir, "extra.wit");
        const depCount = built();
        await writeFile(dep, "package example:extra; interface extra {}");
        await expect.poll(built, { timeout: 60_000 }).toBeGreaterThan(depCount);
        const editCount = built();
        await writeFile(
          dep,
          "package example:extra; interface extra { ping: func(); }",
        );
        await expect
          .poll(built, { timeout: 60_000 })
          .toBeGreaterThan(editCount);
        const docCount = built();
        await writeFile(options.document, "updated native document");
        await expect.poll(built, { timeout: 60_000 }).toBeGreaterThan(docCount);
        expect(
          readOpenUiDocument(
            await readFile(join(options.outDir, "index.wasm")),
          ),
        ).toBe("updated native document");
      } catch (error) {
        throw new Error(`Native watch failed:\n${output}`, { cause: error });
      } finally {
        child.kill("SIGTERM");
        await new Promise<void>((done) => {
          if (child.exitCode !== null || child.signalCode) done();
          else child.once("exit", () => done());
        });
      }
    }, 120_000);
  }

  it("reports missing wit-bindgen and Zig without discarding the previous output", async () => {
    const options = await fixture("zig");
    const result = await buildWasm(options);
    const original = await readFile(join(options.outDir, "index.wasm"));
    vi.stubEnv("PATH", "");
    await expect(buildWasm(options)).rejects.toThrow(
      "wit-bindgen 0.63.0 is required",
    );
    vi.unstubAllEnvs();
    const { stdout } = await execute("which", ["wit-bindgen"]);
    const tools = await testDirectory("only-wit-");
    await symlink(stdout.trim(), join(tools, "wit-bindgen"));
    vi.stubEnv("PATH", tools);
    await expect(buildWasm(options)).rejects.toThrow("Zig 0.17.1 is required");
    expect(await readFile(join(options.outDir, "index.wasm"))).toEqual(
      original,
    );
  }, 120_000);
});

nativeTests("canvas world native compilation", () => {
  for (const language of ["c", "zig"] as const)
    for (const lifecycle of ["canvas", "game"])
      it(`${language}: ${lifecycle} exports the async canvas lifecycle and input interfaces`, async () => {
        const directory = await testDirectory("canvas-native-");
        const functions = [
          ["canvas_client_init", "uint32_t surface", "surface:u32"],
          [
            "viewport_client_resize",
            "exports_druid_openui_viewport_client_metrics_t *size",
            "size:*d.exports_druid_openui_viewport_client_metrics_t",
          ],
          [
            "keyboard_handle_event",
            "exports_druid_openui_keyboard_key_event_t *event",
            "event:*d.exports_druid_openui_keyboard_key_event_t",
          ],
          [
            "pointer_handle_event",
            "exports_druid_openui_pointer_pointer_event_t *event",
            "event:*d.exports_druid_openui_pointer_pointer_event_t",
          ],
        ];
        if (lifecycle === "game")
          functions.push([
            "game_session_suspend",
            "exports_druid_openui_game_session_suspend_reason_t reason",
            "reason:d.exports_druid_openui_game_session_suspend_reason_t",
          ]);
        const entry = join(directory, `main.${language}`);
        const source =
          language === "c"
            ? '#include "druid.h"\n' +
              functions
                .map(
                  ([name, arg]) => `
      druid_callback_code_t exports_druid_openui_${name}(${arg}) { exports_druid_openui_${name}_return(); return DRUID_CALLBACK_CODE_EXIT; }
      druid_callback_code_t exports_druid_openui_${name}_callback(druid_event_t *event) { return DRUID_CALLBACK_CODE_EXIT; }
    `,
                )
                .join("\n")
            : 'const d = @import("druid");\n' +
              functions
                .map(
                  ([name, , arg]) => `
      export fn exports_druid_openui_${name}(${arg}) u32 { _=${arg!.split(":")[0]}; d.exports_druid_openui_${name}_return(); return d.DRUID_CALLBACK_CODE_EXIT; }
      export fn exports_druid_openui_${name}_callback(event:*d.druid_event_t) u32 { _=event; return d.DRUID_CALLBACK_CODE_EXIT; }
    `,
                )
                .join("\n");
        await writeFile(entry, source);
        const result = await buildWasm({
          entry,
          language,
          wit:
            lifecycle === "game"
              ? "examples/starter-game/world.wit"
              : "tests/fixtures/standby/world.wit",
          outDir: join(directory, "out"),
        });
        const { componentWit } =
          await import("@bytecodealliance/jco-transpile/wasm-tools");
        const contract = await componentWit(await readFile(result.file));
        expect(contract).toContain("export druid:openui/canvas-client;");
        expect(contract).not.toContain("export druid:openui/client;");
        if (lifecycle === "game")
          expect(contract).toContain("export druid:openui/game-session;");
      }, 120000);
});
