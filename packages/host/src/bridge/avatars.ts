import { blo, bloImage, type Hsl } from "blo";

// CSS HSL to sRGB, matching the colors in blo's SVG paths.
function rgba(color: Hsl) {
  const hue = color[0]! / 30;
  const light = color[2]! / 100;
  const amplitude = (color[1]! / 100) * Math.min(light, 1 - light);
  const channel = (offset: number) => {
    const k = (offset + hue) % 12;
    return Math.round(
      255 * (light - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1))),
    );
  };
  return [channel(0), channel(8), channel(4), 255];
}

export function createAvatarApi(check: () => void) {
  const seed = (id: string): `0x${string}` => {
    check();
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id))
      throw new Error("Invalid avatar UUID");
    return `0x${id}`;
  };
  const api = {
    getAvatarUrl(id: string) {
      const key = seed(id);
      try {
        return blo(key);
      } catch {
        return "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='64' height='64'/%3E";
      }
    },
    getAvatarPixels(id: string) {
      const key = seed(id);
      try {
        const [cells, palette] = bloImage(key);
        const colors = palette.map(rgba);
        const size = 64;
        const pixels = new Uint8Array(size * size * 4);
        // blo stores the left half of an 8x8 grid. Each cell covers 8x8 pixels.
        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            const column = Math.floor(x / 8);
            const index = Math.floor(y / 8) * 4 + Math.min(column, 7 - column);
            pixels.set(colors[cells[index]!]!, (y * size + x) * 4);
          }
        }
        return { width: size, height: size, pixels };
      } catch {
        return { width: 64, height: 64, pixels: new Uint8Array(64 * 64 * 4) };
      }
    },
  };

  generators.set(api.getAvatarUrl, api.getAvatarPixels);
  return api;
}

// Only move our own pure generators into the worker. Never replace custom imports by name.
const generators = new WeakMap<object, object>();
export function usesLocalAvatars(api?: Record<string, unknown>) {
  return (
    !!api &&
    typeof api.getAvatarUrl === "function" &&
    typeof api.getAvatarPixels === "function" &&
    generators.get(api.getAvatarUrl) === api.getAvatarPixels
  );
}

export function bindWorkerAvatars(
  imports: Record<string, object>,
  signal: AbortSignal,
) {
  Object.assign(
    imports["druid:platform/api"],
    createAvatarApi(() => signal.throwIfAborted()),
  );
}
