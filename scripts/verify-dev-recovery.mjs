import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "vite";

// Exercise the Rust Canvas plugin with the standalone Breakout fixture.
const directory = await mkdtemp(join(process.cwd(), ".verify-dev-"));
const servers = [];
try {
  const guest = join(directory, "broken", "guest/src/lib.rs");
  for (const id of ["healthy", "broken"]) {
    const root = join(directory, id);
    await cp("examples/breakout", root, {
      recursive: true,
      filter: file => !/(?:^|[/\\])(?:target|dist|node_modules|generated|client)$/.test(file),
    });
    if (id === "broken") await writeFile(guest, 'compile_error!("failure fixture");');
    const server = await createServer({
      root,
      server: { host: "127.0.0.1", port: 0 },
      logLevel: "error",
    });
    servers.push(server);
    await server.listen();
  }
  const [healthy, broken] = servers.map(server => server.resolvedUrls.local[0]);
  assert.notEqual(healthy, broken);
  async function built(base) {
    const response = await fetch(new URL("client/game.wasm", base));
    const header = new Uint8Array(await response.arrayBuffer(), 0, 4);
    return response.ok && header.join(",") === "0,97,115,109";
  }
  assert(await built(healthy));
  assert.equal(await built(broken), false);
  await writeFile(guest, await readFile(join(directory, "healthy", "guest/src/lib.rs")));
  const deadline = Date.now() + 120000;
  while (!(await built(broken))) {
    assert(Date.now() < deadline, "guest did not rebuild after fixing compilation");
    await delay(500);
  }
  assert(await built(healthy));
  console.log("PASS concurrent Canvas projects and initial Rust failure recovery");
} finally {
  await Promise.all(servers.map(server => server.close()));
  await rm(directory, { recursive: true, force: true });
}
