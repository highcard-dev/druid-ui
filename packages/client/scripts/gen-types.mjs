import { generateGuestTypes } from "@bytecodealliance/jco-transpile";
import {
  cp,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";

const root = await mkdtemp(join(tmpdir(), "druid-sdk-types-"));
try {
  await copyFile("scripts/bindings.wit", join(root, "bindings.wit"));
  const openui = join(root, "deps/openui");
  await mkdir(openui, { recursive: true });
  for (const file of await readdir("wit")) {
    if (file.endsWith(".wit"))
      await copyFile(join("wit", file), join(openui, file));
  }
  await cp("wit/deps", join(root, "deps"), { recursive: true });
  const files = await generateGuestTypes(root, {
    name: "bindings",
    outDir: "generated",
  });
  await rm("generated", { recursive: true, force: true });
  for (const [name, bytes] of Object.entries(files)) {
    await mkdir(dirname(name), { recursive: true });
    await writeFile(name, bytes);
  }
} finally {
  await rm(root, { recursive: true, force: true });
}
