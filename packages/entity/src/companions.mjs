// The host supplies authenticated provider records. Do not accept artifact URLs
// from levels, gameplay packages, or query parameters.
const signatures = {
  authoring: "c69add6470d34e090ea7b215182b021387cc96524303afc368e0c5dbfeda2fa5",
  viewport: "a64b8fc9f93b92817924f31f89a9fb065a67162a99ab0127e21f115c00f23b51",
};
export async function companions(
  discover,
  appId,
  revision,
  load = loadFactory,
) {
  const pairs = await Promise.all(
    Object.entries(signatures).map(async ([role, digest]) => {
      const providers = await discover(
        "druid:entity/" + role + "@0.1.0",
        digest,
      );
      const candidate = providers.find(
        (p) => p.appId === appId && p.revision === revision,
      );
      if (!candidate) throw Error("Missing " + role + " on game revision");
      return [role, candidate];
    }),
  );
  return Object.fromEntries(
    await Promise.all(
      pairs.map(async ([role, provider]) => [role, await load(role, provider)]),
    ),
  );
}
async function loadFactory(role, provider) {
  const response = await fetch(provider.wasmUrl, {
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error("Missing " + role);
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > 33554432) throw Error("Companion too large");
  const hash = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");
  if (hash !== provider.digest) throw Error("Game component digest mismatch");
  const worker = new Worker(new URL("./companion-worker.js", import.meta.url), {
    type: "module",
  });
  const files = await new Promise((ok, fail) => {
    const timer = setTimeout(
      () => fail(Error("Component preparation timeout")),
      20000,
    );
    worker.onmessage = ({ data }) => {
      clearTimeout(timer);
      data.error ? fail(Error(data.error)) : ok(data.files);
    };
    worker.onerror = (e) => {
      clearTimeout(timer);
      fail(Error(e.message));
    };
    worker.postMessage(bytes, [bytes]);
  }).finally(() => worker.terminate());
  const output = new Map(files);
  const url = URL.createObjectURL(
    new Blob([output.get("companion.js")], { type: "text/javascript" }),
  );
  try {
    const { instantiate } = await import(/* @vite-ignore */ url);
    const modules = new Map(
      await Promise.all(
        files
          .filter(([k]) => k.endsWith(".wasm"))
          .map(async ([k, v]) => [k, await WebAssembly.compile(v)]),
      ),
    );
    return () => instantiate((name) => modules.get(name), {})[role];
  } finally {
    URL.revokeObjectURL(url);
  }
}
