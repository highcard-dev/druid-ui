import { digest } from "./registry.mjs";
// request is supplied by the authenticated host. No guest-provided URL or credential.
export function content(request, appId) {
  const prefix = "apps/" + encodeURIComponent(appId) + "/content/";
  const head = (name) => {
    if (!/^[a-z][a-z0-9._-]{0,79}$/.test(name)) throw Error("Content name");
    return prefix + "heads/" + name;
  };
  return {
    async publish(name, kind, entry, files, expected = null, readers = []) {
      const path = head(name);
      if (!files.has(entry) || files.size > 129)
        throw Error("Content dependency count");
      for (const [key, bytes] of files) {
        if (digest(bytes) !== key) throw Error("Invalid local content");
        await request(prefix + "blobs/" + key, "PUT", {
          bytes: Buffer.from(bytes).toString("base64"),
        });
      }
      return request(path, "PUT", {
        kind,
        entry,
        blobs: [...files.keys()].filter((k) => k !== entry).sort(),
        expected,
        readers,
      });
    },
    async fetch(name, revision) {
      const path = head(name);
      const { entry, kind, blobs } = await request(path, "GET");
      if (
        !Array.isArray(blobs) ||
        blobs.length > 128 ||
        digest(JSON.stringify({ kind, entry, blobs })) !== revision
      )
        throw Error("Wrong content revision");
      const files = new Map();
      for (const key of [entry, ...blobs]) {
        if (!/^[0-9a-f]{64}$/.test(key)) throw Error("Invalid dependency");
        const result = await request(path + "/blobs/" + key, "GET");
        const bytes = Buffer.from(result.bytes, "base64");
        if (digest(bytes) !== key) throw Error("Invalid remote content");
        files.set(key, bytes);
      }
      return { entry, kind, files };
    },
  };
}
