import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { onTestFinished } from "vitest";

export async function testDirectory(prefix: string) {
  const root = resolve(".verification");
  await mkdir(root, { recursive: true });
  const directory = await mkdtemp(join(root, prefix));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));
  return directory;
}
