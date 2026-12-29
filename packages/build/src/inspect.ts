import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { detectUIMode } from "@druid-ui/client/format";

type Fn = { name: string; kind: string; params: unknown[]; result?: unknown };
type Entry = { interface?: { id: number } };
type Document = {
  worlds: { imports: Record<string, Entry>; exports: Record<string, Entry> }[];
  packages: { name: string }[];
  interfaces: {
    name: string;
    package: number;
    functions: Record<string, Fn>;
  }[];
  types: { kind: unknown }[];
};
const hash = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");
export function contracts(doc: Document) {
  const root = doc.worlds[0];
  const types = new Map<number, { digest: string; portable: boolean }>();
  function signature(
    value: unknown,
    depth = 0,
  ): { digest: string; portable: boolean } {
    if (depth > 100) throw Error("Type nesting exceeds limit");
    if (typeof value === "number") {
      const known = types.get(value);
      if (known) return known;
      const result = signature(doc.types[value].kind, depth + 1);
      types.set(value, result);
      return result;
    }
    let portable = value !== "resource";
    if (value && typeof value === "object") {
      value = Object.entries(value).map(([key, v]) => {
        const item = signature(v, depth + 1);
        portable &&=
          item.portable &&
          !["handle", "future", "stream", "resource"].includes(key);
        return [key, item.digest];
      });
    }
    return { digest: hash(JSON.stringify(value)), portable };
  }
  return (["import", "export"] as const).flatMap((direction) => {
    const seen = new Set<string>();
    return Object.values(
      root[direction === "import" ? "imports" : "exports"],
    ).flatMap((entry) => {
      if (!entry.interface) return [];
      const api = doc.interfaces[entry.interface.id];
      const [pkg, version] = doc.packages[api.package].name.split("@");
      const name = pkg + "/" + api.name;
      if (seen.has(name)) throw Error("Ambiguous interface versions");
      seen.add(name);
      const functions = Object.values(api.functions).sort((a, b) =>
        a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
      );
      const sig = signature(functions);
      const methods =
        functions.every((fn) => fn.kind === "async-freestanding") &&
        sig.portable
          ? functions.map((fn) =>
              fn.name.replace(/-([a-z0-9])/g, (_, c: string) =>
                c.toUpperCase(),
              ),
            )
          : [];
      return [
        {
          direction,
          name,
          version: version ?? null,
          digest: sig.digest,
          methods,
        },
      ];
    });
  });
}

// Parse untrusted artifacts out of process. Never instantiate uploaded code.
function run(bytes: Uint8Array, args: string[]) {
  return new Promise<string>((resolve, reject) => {
    const child = spawn("wasm-tools", args, {
      timeout: 15000,
      stdio: ["pipe", "pipe", "ignore"],
    });
    let size = 0;
    const chunks: Buffer[] = [];
    child.stdout.on("data", (buf: Buffer) => {
      size += buf.length;
      if (size > 4 * 1024 * 1024) child.kill();
      else chunks.push(buf);
    });
    child.on("error", reject);
    child.stdin.on("error", reject);
    child.on("close", (code) =>
      code === 0
        ? resolve(Buffer.concat(chunks).toString())
        : reject(Error("Invalid component")),
    );
    child.stdin.end(bytes);
  });
}
export async function inspectComponent(bytes: Uint8Array) {
  if (bytes.length > 33554432) throw Error("Component exceeds 32 MiB");
  await run(bytes, ["validate", "--features", "all"]);
  const wit = await run(bytes, ["component", "wit"]);
  const interfaces = contracts(
    JSON.parse(await run(bytes, ["component", "wit", "-j"])),
  );
  const mode = detectUIMode(
    interfaces.filter((i) => i.direction === "export").map((i) => i.name),
  );
  for (const api of interfaces) {
    if (
      api.name === "druid:apps/connections" &&
      (api.direction !== "import" ||
        api.version !== "0.1.0" ||
        api.digest !==
          "8fe6466a544d93e49a98841ee607fb7a4913067678bcd733857573adc79e293a")
    )
      throw Error("Unsupported connections contract");
    if (
      api.name === "druid:bevy-editor/editor" &&
      (api.version !== "0.1.0" ||
        api.digest !==
          "7b0fa8ede735799d5e194829af17d79ce82a3defb8f30ae4c55498c922edcfbf")
    )
      throw Error("Unsupported editor contract");
    if (
      api.name === "druid:openui/canvas-client" &&
      api.digest !==
        "2911ceb157a96a32fa17ed8cd397618544f1c6559c6e26890a7febede97bbfe7"
    )
      throw Error("Invalid canvas lifecycle");
    if (
      api.name === "druid:openui/viewport-client" &&
      api.digest !==
        "269a3254ac63cd977398aa70cb76f11a479c52c9b7369818be89ac26d10ad174"
    )
      throw Error("Invalid viewport lifecycle");
  }
  return { wit, digest: hash(bytes), mode, interfaces };
}
