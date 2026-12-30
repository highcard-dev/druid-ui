// @vitest-environment node
import { generateGuestTypes } from "@bytecodealliance/jco-transpile";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { testDirectory } from "../test/directory";
import { withWit } from "./wit";

it("resolves the optional social import in a game world", async () => {
  const outDir = await testDirectory("social-world-");
  const wit = join(outDir, "world.wit");
  await writeFile(
    wit,
    "package test:game; world game { import druid:account/social; }",
  );
  const { value } = await withWit({ wit, outDir }, (root) =>
    generateGuestTypes(root, { name: "game" }),
  );
  const types = new TextDecoder().decode(value["interfaces/druid-account-social.d.ts"]);
  expect(types).toContain("nextJoin(): Promise<string>");
  expect(types).toContain("openFriends(): Promise<void>");
});
