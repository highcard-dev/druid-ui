import { writeGuestTypes } from "../gen-types";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";

/** QuickJS emits trampolines even when the JS entry is missing a required method. */
export async function checkGuest(entry: string, wit: string, staging: string) {
  const dir = join(staging, "typecheck");
  const { default: ts } = await import("typescript");
  await writeGuestTypes(wit, dir);
  const declarations = join(dir, "world.d.ts");
  const source = ts.createSourceFile(
    declarations,
    await readFile(declarations, "utf8"),
    ts.ScriptTarget.Latest,
  );
  const world = source.statements.find(ts.isModuleDeclaration);
  if (!world || !ts.isStringLiteral(world.name))
    throw new Error("Missing generated WIT world declaration");
  const check = join(dir, "check.ts");
  const guest = "./" + relative(dir, resolve(entry)).split(sep).join("/");
  await writeFile(
    check,
    `import * as guest from ${JSON.stringify(guest)};\nguest satisfies typeof import(${JSON.stringify(world.name.text)});\n`,
  );
  const config = ts.findConfigFile(dirname(resolve(entry)), ts.sys.fileExists);
  const settings = config
    ? ts.getParsedCommandLineOfConfigFile(
        config,
        {},
        {
          ...ts.sys,
          onUnRecoverableConfigFileDiagnostic(error) {
            throw new Error(
              ts.flattenDiagnosticMessageText(error.messageText, "\n"),
            );
          },
        },
      )?.options
    : undefined;
  const program = ts.createProgram([check, declarations], {
    baseUrl:
      settings?.baseUrl ??
      (settings?.paths && config ? dirname(config) : undefined),
    paths: settings?.paths,
    jsx: settings?.jsx,
    jsxImportSource: settings?.jsxImportSource,
    allowImportingTsExtensions: true,
    allowJs: true,
    checkJs: true,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noEmit: true,
    strictNullChecks: true,
    skipLibCheck: true,
    types: [],
  });
  const errors = ts.getPreEmitDiagnostics(program);
  if (errors.length)
    throw new Error(ts.formatDiagnostics(errors, ts.createCompilerHost({})));
}
