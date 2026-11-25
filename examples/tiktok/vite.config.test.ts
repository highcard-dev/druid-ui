// @vitest-environment node
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { expect, it, vi } from "vitest";
import config from "./vite.config";

// This HTTP regression only needs Vite's module middleware.
vi.mock("@druid-ui/build/vite", () => ({ druidUI: () => false }));

it("keeps the worker's isolation policy when Vite revalidates cached JavaScript", async () => {
  const server = await createServer({
    ...config,
    root: fileURLToPath(new URL(".", import.meta.url)),
    configFile: false,
    cacheDir: "node_modules/.vite-header-test",
    optimizeDeps: { noDiscovery: true },
    server: { ...config.server, port: 0, hmr: false, watch: null },
  });
  try {
    await server.listen();
    const url = new URL("src/main.tsx", server.resolvedUrls!.local[0]);
    const fresh = await fetch(url);
    expect(fresh.status).toBe(200);
    await fresh.text();
    const cached = await fetch(url, {
      headers: { "If-None-Match": fresh.headers.get("etag")! },
    });
    expect(cached.status).toBe(304);
    for (const response of [fresh, cached]) {
      expect(response.headers.get("cross-origin-embedder-policy")).toBe(
        "require-corp",
      );
      expect(response.headers.get("cross-origin-opener-policy")).toBe(
        "same-origin",
      );
    }
  } finally {
    await server.close();
  }
});
