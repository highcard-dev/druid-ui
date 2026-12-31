import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
for (const template of [
  "starter",
  "starter-client",
  "custom-wit",
  "game",
  "platform",
]) {
  const dir =
    "templates/dist/" +
    template +
    (["starter", "game"].includes(template) ? "/scroll/data/app" : "");
  for (const file of [
    "components.md",
    "browser-apis.md",
    "examples/monitor.openui",
    "examples/settings.openui",
    "examples/list.openui",
  ])
    assert.equal(
      await readFile(dir + "/reference/" + file, "utf8"),
      await readFile("templates/reference/" + file, "utf8"),
    );
  for (const file of ["websocket", "bluetooth"]) {
    const path = "deps/druid-browser/" + file + ".wit";
    assert.equal(
      await readFile(
        dir + (template === "game" ? "/sdk/client/wit/" : "/") + path,
        "utf8",
      ),
      await readFile("packages/client/wit/" + path, "utf8"),
    );
  }
}
