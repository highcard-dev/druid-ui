import { chromium } from "playwright";
import { build, preview } from "vite";
import {
  mkdir,
  mkdtemp,
  writeFile,
  readFile,
  copyFile,
} from "node:fs/promises";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
await mkdir(".verification", { recursive: true });
const root = await mkdtemp(resolve(".verification/platform-"));
const guest = root + "/app";
execFileSync(process.execPath, [
  "packages/create-druid-ui/bin/create.js",
  guest,
  "--template",
  "platform",
  "--no-install",
]);
await writeFile(
  root + "/index.html",
  '<!doctype html><div id="root"></div><script type="module" src="/main.jsx"></script>',
);
await writeFile(
  root + "/main.jsx",
  `
import React from "react";
import {createRoot} from "react-dom/client";
import {openuiLibrary, ThemeProvider} from "@openuidev/react-ui";
import {OpenUIHost} from "@druid-ui/host";
createRoot(document.getElementById("root")).render(<ThemeProvider><OpenUIHost library={openuiLibrary} wasmUrl="/index.wasm" onRuntimeError={console.error}/></ThemeProvider>);
`,
);
await build({
  root,
  configFile: false,
  worker: { format: "es" },
  build: { minify: false },
  logLevel: "error",
});
const server = await preview({
  root,
  configFile: false,
  preview: { host: "127.0.0.1", port: 0 },
});
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.on("pageerror", console.error);
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text());
  });
  const url = server.resolvedUrls.local[0];
  for (const message of ["Hello from Druid!", "Rebuilt guest"]) {
    const src = guest + "/guest/src/lib.rs";
    await writeFile(
      src,
      (await readFile(src, "utf8")).replace("Hello from Druid!", message),
    );
    execFileSync(
      "sh",
      [
        "build.sh",
        "guest/Cargo.toml",
        "dist",
        "--name=index",
        "--document=src/view.openui",
      ],
      { cwd: guest, stdio: "inherit" },
    );
    await copyFile(guest + "/dist/index.wasm", root + "/dist/index.wasm");
    await page.goto(url);
    await page.getByText("Say hello").click({ timeout: 10000 });
    await page.getByText(message).waitFor({ timeout: 5000 });
    console.log("Verified", message, url);
  }
} finally {
  await browser.close();
  await server.close();
}
