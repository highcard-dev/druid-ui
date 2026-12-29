import { generateGuestTypes } from "@bytecodealliance/jco-transpile";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = await mkdtemp(join(tmpdir(), "druid-platform-types-"));
try {
  await mkdir(join(root, "deps/platform"), { recursive: true });
  await copyFile("wit/platform.wit", join(root, "deps/platform/platform.wit"));
  await mkdir(join(root, "deps/account"));
  await copyFile("wit/social.wit", join(root, "deps/account/social.wit"));
  await writeFile(
    join(root, "world.wit"),
    "package sdk:types; world bindings { import druid:platform/api; import druid:account/social; }",
  );
  const files = await generateGuestTypes(root, { name: "bindings" });
  const api = new TextDecoder().decode(
    files["interfaces/druid-platform-api.d.ts"],
  );
  await writeFile("api.d.ts", api.replace(/[ \t]+$/gm, ""));
  const social = new TextDecoder().decode(
    files["interfaces/druid-account-social.d.ts"],
  );
  await writeFile("social.d.ts", social.replace(/[ \t]+$/gm, ""));
} finally {
  await rm(root, { recursive: true, force: true });
}
