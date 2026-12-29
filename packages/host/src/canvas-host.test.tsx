import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DruidUIHost } from "./druid-ui-host";
import { BrowserCanvasApp } from "./components/canvas-app";
import { RuntimeEnvironmentContext, fetchCanvas } from "./runtime-environment";
import { loadCanvasClient, prepareWasm } from "./wasm";
import { componentFixture } from "../../../tests/component";

vi.mock("./wasm", () => ({
  prepareWasm: vi.fn(),
  loadCanvasClient: vi.fn(),
  loadWasmClient: vi.fn(),
}));
vi.mock("./bridge/session", () => ({
  startCanvasSession: vi.fn(
    async (
      canvas,
      prepared,
      metrics,
      environment,
      _runtime,
      signal,
      onError,
    ) => {
      signal.throwIfAborted();
      canvas.width = metrics.backingWidth;
      canvas.height = metrics.backingHeight;
      const guest = await loadCanvasClient(prepared, signal, {
        additionalImports: environment.additionalImports,
        onError,
      });
      await guest.init(1);
      return {
        ...guest,
        setMuted: vi.fn(),
        unlockAudio: vi.fn(),
        dispose: vi.fn(),
      };
    },
  ),
}));
const bytes = new Uint8Array([0, 97, 115, 109, 13, 0, 1, 0]);
let width = 640,
  height = 360;
let resize: () => void;
const disconnect = vi.fn();
const client = () => ({
  init: vi.fn().mockResolvedValue(undefined),
  resize: vi.fn().mockResolvedValue(undefined),
  dispatchKey: vi.fn(),
  dispatchPointer: vi.fn(),
});
beforeEach(() => {
  width = 640;
  height = 360;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () => ({
      x: 0,
      y: 0,
      width,
      height,
      top: 0,
      left: 0,
      right: width,
      bottom: height,
      toJSON() {},
    }),
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
    setTimeout(() => callback(0), 0),
  );
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.stubGlobal("devicePixelRatio", 2);
  vi.mocked(prepareWasm).mockImplementation(async () => ({
    bytes,
    mode: "canvas",
    files: [],
  }));
  vi.mocked(loadCanvasClient).mockResolvedValue(client());
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it("mounts and measures a document-free canvas before init, without an OpenUI renderer", async () => {
  const guest = client();
  guest.init.mockImplementation(async () => {
    const canvas = document.querySelector("canvas")!;
    expect(canvas.isConnected).toBe(true);
    expect([canvas.width, canvas.height]).toEqual([1280, 720]);
  });
  vi.mocked(loadCanvasClient).mockResolvedValue(guest);
  const { unmount } = render(
    <DruidUIHost wasmUrl="/game.wasm" canvas={{ label: "Game" }} />,
  );
  await waitFor(() =>
    expect(guest.resize).toHaveBeenCalledWith({
      cssWidth: 640,
      cssHeight: 360,
      backingWidth: 1280,
      backingHeight: 720,
      pixelRatio: 2,
    }),
  );
  expect(document.querySelector("[data-druid-status]")).toBeNull();
  expect(document.querySelectorAll("canvas")).toHaveLength(1);
  expect(prepareWasm).toHaveBeenCalledTimes(1);
  const region = document.querySelector<HTMLElement>(
    "[data-druid-keyboard=canvas]",
  )!;
  region.focus();
  const space = new KeyboardEvent("keydown", {
    code: "Space",
    key: " ",
    bubbles: true,
    cancelable: true,
  });
  fireEvent(region, space);
  expect(space.defaultPrevented).toBe(true);
  for (const props of [
    { code: "Tab" },
    { code: "KeyR", ctrlKey: true },
    { code: "F5" },
  ]) {
    const event = new KeyboardEvent("keydown", {
      ...props,
      bubbles: true,
      cancelable: true,
    });
    fireEvent(region, event);
    expect(event.defaultPrevented).toBe(false);
  }
  fireEvent.blur(region);
  expect(guest.dispatchKey).toHaveBeenLastCalledWith(
    expect.objectContaining({ kind: "blur" }),
  );
  const signal = vi.mocked(loadCanvasClient).mock.calls[0]![1];
  unmount();
  expect(signal.aborted).toBe(true);
  expect(disconnect).toHaveBeenCalled();
  expect(document.querySelector("canvas")).toBeNull();
});

it("defers zero-size init and coalesces resize/DPR changes without overlapping callbacks", async () => {
  width = 0;
  height = 0;
  const guest = client();
  vi.mocked(loadCanvasClient).mockResolvedValue(guest);
  render(<DruidUIHost wasmUrl="/game.wasm" />);
  await waitFor(() => expect(document.querySelector("canvas")).not.toBeNull());
  expect(loadCanvasClient).not.toHaveBeenCalled();
  expect(guest.init).not.toHaveBeenCalled();
  width = 100;
  height = 50;
  act(() => resize());
  await waitFor(() => expect(guest.resize).toHaveBeenCalledTimes(1));
  let release!: () => void;
  guest.resize.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  width = 200;
  act(() => resize());
  await waitFor(() => expect(guest.resize).toHaveBeenCalledTimes(2));
  width = 250;
  act(() => resize());
  await new Promise((resolve) => setTimeout(resolve, 10));
  width = 300;
  vi.stubGlobal("devicePixelRatio", 3);
  act(() => fireEvent(window, new Event("resize")));
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(guest.resize).toHaveBeenCalledTimes(2);
  await act(async () => release());
  await waitFor(() => expect(guest.resize).toHaveBeenCalledTimes(3));
  expect(guest.resize).toHaveBeenLastCalledWith(
    expect.objectContaining({
      cssWidth: 300,
      backingWidth: 900,
      pixelRatio: 3,
    }),
  );
});

it("restarts a failed canvas session when its runtime configuration changes", async () => {
  vi.mocked(loadCanvasClient).mockRejectedValueOnce(new Error("init failed"));
  const { rerender } = render(<DruidUIHost wasmUrl="/game.wasm" />);
  expect(
    await screen.findByText("Could not load canvas: init failed"),
  ).toBeInTheDocument();
  rerender(
    <DruidUIHost wasmUrl="/game.wasm" canvasRuntime={{ storageId: "retry" }} />,
  );
  await waitFor(() => expect(loadCanvasClient).toHaveBeenCalledTimes(2));
  expect(document.querySelector("[data-druid-error]")).toBeNull();
  expect(document.querySelectorAll("canvas")).toHaveLength(1);
});

it("aborts superseded loads and only fetches/transpiles once per revision", async () => {
  const { rerender, unmount } = render(<DruidUIHost wasmUrl="/a.wasm" />);
  await waitFor(() => expect(loadCanvasClient).toHaveBeenCalledTimes(1));
  const first = vi.mocked(loadCanvasClient).mock.calls[0]![1];
  rerender(<DruidUIHost wasmUrl="/b.wasm" />);
  await waitFor(() => expect(loadCanvasClient).toHaveBeenCalledTimes(2));
  expect(first.aborted).toBe(true);
  rerender(<DruidUIHost wasmUrl="/b.wasm" reloadKey={1} />);
  await waitFor(() => expect(prepareWasm).toHaveBeenCalledTimes(3));
  unmount();
});

it("resolves independent children against the parent artifact and isolates failures", async () => {
  vi.mocked(prepareWasm).mockImplementation(async (url) => {
    if (String(url).includes("broken")) throw new Error("bad child");
    return { bytes, mode: "canvas", files: [] };
  });
  const tools = { tool: vi.fn() };
  const imports = vi.fn(() => ({}));
  const controller = new AbortController();
  const { unmount } = render(
    <RuntimeEnvironmentContext.Provider
      value={{
        sourceUrl: "https://assets.test/releases/ui.wasm",
        signal: controller.signal,
        toolProvider: tools,
        additionalImports: imports,
      }}
    >
      <BrowserCanvasApp id="good" wasmUrl="./game.wasm" />
      <BrowserCanvasApp id="bad" wasmUrl="./broken.wasm" />
    </RuntimeEnvironmentContext.Provider>,
  );
  await screen.findByText("Could not load UI: bad child");
  await waitFor(() => expect(loadCanvasClient).toHaveBeenCalledTimes(1));
  expect(vi.mocked(prepareWasm).mock.calls.map((args) => args[0])).toEqual([
    "https://assets.test/releases/game.wasm",
    "https://assets.test/releases/broken.wasm",
  ]);
  expect(vi.mocked(prepareWasm).mock.calls[0]![2]).toBe(fetchCanvas);
  expect(vi.mocked(loadCanvasClient).mock.calls[0]![2]).toEqual(
    expect.objectContaining({ additionalImports: imports }),
  );
  const signal = vi.mocked(loadCanvasClient).mock.calls[0]![1];
  expect(signal).not.toBe(controller.signal);
  expect(signal.aborted).toBe(false);
  act(() => controller.abort());
  expect(signal.aborted).toBe(true);
  unmount();
});

it("requires canvas children and uses the explicit child fetch override", async () => {
  vi.mocked(prepareWasm).mockResolvedValue({
    bytes,
    mode: "openui",
    files: [],
  });
  const fetcher = vi.fn();
  render(
    <RuntimeEnvironmentContext.Provider
      value={{ fetchCanvasResource: fetcher }}
    >
      <BrowserCanvasApp id="bad" wasmUrl="/ui.wasm" />
    </RuntimeEnvironmentContext.Provider>,
  );
  expect(
    await screen.findByText("CanvasApp requires a canvas guest", { exact: false }),
  ).toBeInTheDocument();
  expect(vi.mocked(prepareWasm).mock.calls[0]![2]).toBe(fetcher);
  expect(loadCanvasClient).not.toHaveBeenCalled();
});

it("defaults child fetch to credentialless browser requests", async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response());
  vi.stubGlobal("fetch", fetcher);
  await fetchCanvas("https://assets.test/game.wasm", {
    credentials: "include",
  });
  expect(fetcher).toHaveBeenCalledWith(
    "https://assets.test/game.wasm",
    expect.objectContaining({ credentials: "omit" }),
  );
});

it("releases only removed or URL-replaced children while siblings keep running", async () => {
  const environment = { sourceUrl: "https://assets.test/ui.wasm" };
  const { rerender, unmount } = render(
    <RuntimeEnvironmentContext.Provider value={environment}>
      <BrowserCanvasApp key="a" id="a" wasmUrl="./a.wasm" />
      <BrowserCanvasApp key="b" id="b" wasmUrl="./b.wasm" />
    </RuntimeEnvironmentContext.Provider>,
  );
  await waitFor(() => expect(loadCanvasClient).toHaveBeenCalledTimes(2));
  const [a, b] = vi.mocked(loadCanvasClient).mock.calls.map((call) => call[1]);
  rerender(
    <RuntimeEnvironmentContext.Provider value={environment}>
      <BrowserCanvasApp key="a" id="a" wasmUrl="./next.wasm" />
      <BrowserCanvasApp key="b" id="b" wasmUrl="./b.wasm" />
    </RuntimeEnvironmentContext.Provider>,
  );
  await waitFor(() => expect(loadCanvasClient).toHaveBeenCalledTimes(3));
  expect(a!.aborted).toBe(true);
  expect(b!.aborted).toBe(false);
  const next = vi.mocked(loadCanvasClient).mock.calls[2]![1];
  rerender(
    <RuntimeEnvironmentContext.Provider value={environment}>
      <BrowserCanvasApp key="a" id="a" wasmUrl="./next.wasm" />
    </RuntimeEnvironmentContext.Provider>,
  );
  await waitFor(() => expect(b!.aborted).toBe(true));
  expect(next.aborted).toBe(false);
  unmount();
  expect(next.aborted).toBe(true);
});

it("rejects an embedded document in canvas mode before creating a guest", async () => {
  vi.mocked(prepareWasm).mockResolvedValue({
    bytes: await componentFixture('root = Text("unexpected")'),
    mode: "canvas",
    files: [],
  });
  render(<DruidUIHost wasmUrl="/invalid.wasm" />);
  expect(
    await screen.findByText("Canvas guests must not contain an OpenUI document", { exact: false }),
  ).toBeInTheDocument();
  expect(loadCanvasClient).not.toHaveBeenCalled();
  expect(document.querySelector("canvas")).toBeNull();
});

it("requires a document and library only for OpenUI artifacts", async () => {
  vi.mocked(prepareWasm).mockResolvedValueOnce({
    bytes,
    mode: "openui",
    files: [],
  });
  const { rerender } = render(<DruidUIHost wasmUrl="/bare.wasm" />);
  expect(
    await screen.findByText("Missing embedded OpenUI document", { exact: false }),
  ).toBeInTheDocument();
  vi.mocked(prepareWasm).mockResolvedValueOnce({
    bytes: await componentFixture('root = Text("valid")'),
    mode: "openui",
    files: [],
  });
  rerender(<DruidUIHost wasmUrl="/document.wasm" />);
  expect(
    await screen.findByText("An OpenUI library is required", { exact: false }),
  ).toBeInTheDocument();
  expect(loadCanvasClient).not.toHaveBeenCalled();
});

it("retains the selected canvas and guest across tab changes", async () => {
  const guest = client();
  vi.mocked(loadCanvasClient).mockResolvedValue(guest);
  render(<DruidUIHost wasmUrl="/game.wasm" />);
  await waitFor(() => expect(guest.init).toHaveBeenCalledOnce());
  const canvas = document.querySelector("canvas");
  expect(canvas).toBeTruthy();
  for (const hidden of [true, false]) {
    vi.spyOn(document, "hidden", "get").mockReturnValue(hidden);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(document.querySelector("canvas")).toBe(canvas);
  }
  expect(guest.init).toHaveBeenCalledOnce();
});
