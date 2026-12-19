import { useContext } from "react";
import { RuntimeEnvironmentContext } from "./runtime-environment";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Renderer, defineAction } from "@openuidev/react-lang";
import { openuiLibrary } from "@openuidev/react-ui";
import { z } from "zod";
import { afterEach, expect, it, vi } from "vitest";
import { WasmRoot } from "./wasm-root";
import { loadWasmClient } from "./wasm";
import { BrowserKeyboard } from "./components/keyboard";
import { BrowserPointer } from "./components/pointer";

vi.mock("./wasm", () => ({ loadWasmClient: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

const library = openuiLibrary.extend({
  actions: {
    add: [
      defineAction({
        name: "UpdateStatus",
        description: "Update status in WASM",
        params: z.object({}),
      }),
    ],
  },
});
const source =
  '$status = "Waiting"\nroot = Stack([TextContent($status), Button("Update", @UpdateStatus())])';

it("uses the application modal for typed requests during guest initialization", async () => {
  const confirm = vi.fn().mockResolvedValue(undefined);
  const native = vi.fn();
  vi.stubGlobal("confirm", native);
  const fetcher = vi
    .fn()
    .mockResolvedValue(new Response(new Uint8Array([0, 255])));
  vi.stubGlobal("fetch", fetcher);
  vi.mocked(loadWasmClient).mockImplementation(
    async (_url, _signal, state, options) => {
      const response = await options!.browserInterop!.imports[
        "druid:openui/http"
      ].request({
        url: "https://assets.test/archive.tar",
        method: "GET",
        headers: [],
      });
      expect(response.body).toEqual(new Uint8Array([0, 255]));
      state.setValue(
        "$status",
        JSON.stringify("Downloaded through typed HTTP"),
      );
      return { dispatch: vi.fn() };
    },
  );
  render(
    <WasmRoot
      wasmUrl="/http.wasm"
      response={source}
      library={library}
      confirmHttpRequest={confirm}
    >
      <Renderer.Content />
    </WasmRoot>,
  );
  await screen.findByText("Downloaded through typed HTTP");
  expect(confirm).toHaveBeenCalledWith("https://assets.test/archive.tar");
  expect(native).not.toHaveBeenCalled();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("connects keyboard regions to the current guest and removes them on unmount", async () => {
  const dispatchKey = vi.fn();
  vi.mocked(loadWasmClient).mockResolvedValue({
    dispatch: vi.fn(),
    dispatchKey,
  });
  const { unmount } = render(
    <WasmRoot wasmUrl="/keys.wasm" response={source} library={library}>
      <BrowserKeyboard id="keys" codes={["Space"]}>
        Keyboard scene
      </BrowserKeyboard>
      <Renderer.Content />
    </WasmRoot>,
  );
  const region = await screen.findByText("Keyboard scene");
  region.focus();
  fireEvent.keyDown(region, { key: " ", code: "Space" });
  expect(dispatchKey).toHaveBeenCalledWith(
    expect.objectContaining({ region: "keys", kind: "down", code: "Space" }),
  );
  unmount();
  expect(vi.mocked(loadWasmClient).mock.calls[0]![1].aborted).toBe(true);
  dispatchKey.mockClear();
  fireEvent(window, new Event("blur"));
  fireEvent.keyDown(region, { code: "Space" });
  expect(dispatchKey).not.toHaveBeenCalled();
});

it("connects pointer regions to the current guest and leaves non-pointer guests inert", async () => {
  vi.stubGlobal("PointerEvent", class extends MouseEvent {});
  const dispatchPointer = vi.fn();
  vi.mocked(loadWasmClient).mockResolvedValue({
    dispatch: vi.fn(),
    dispatchPointer,
  });
  const { rerender, unmount } = render(
    <WasmRoot wasmUrl="/pointer.wasm" response={source} library={library}>
      <BrowserPointer id="art" events={["click"]}>
        Art
      </BrowserPointer>
    </WasmRoot>,
  );
  const region = await screen.findByText("Art");
  await waitFor(() => expect(region).toHaveAttribute("tabindex", "0"));
  fireEvent.click(region, { clientX: 40, clientY: 60 });
  expect(dispatchPointer).toHaveBeenCalledWith(
    expect.objectContaining({ region: "art", kind: "click", x: 40, y: 60 }),
  );
  vi.mocked(loadWasmClient).mockResolvedValue({ dispatch: vi.fn() });
  rerender(
    <WasmRoot wasmUrl="/plain.wasm" response={source} library={library}>
      <BrowserPointer id="art" events={["click"]}>
        Art
      </BrowserPointer>
    </WasmRoot>,
  );
  const inert = await screen.findByText("Art");
  expect(inert).not.toHaveAttribute("tabindex");
  dispatchPointer.mockClear();
  fireEvent.click(inert);
  expect(dispatchPointer).not.toHaveBeenCalled();
  unmount();
  fireEvent.click(inert);
  expect(dispatchPointer).not.toHaveBeenCalled();
});

it("owns loading, action dispatch and reactive state without an external client ref", async () => {
  const dispatch = vi.fn();
  vi.mocked(loadWasmClient).mockImplementation(
    async (_url, _signal, state) => ({
      dispatch(action, params) {
        dispatch(action, params);
        state.setValue("$status", JSON.stringify("Updated by WASM"));
      },
    }),
  );
  const onAction = vi.fn();
  const { rerender, unmount } = render(
    <WasmRoot
      wasmUrl="/first.wasm"
      response={source}
      library={library}
      onAction={onAction}
    >
      <Renderer.Content />
    </WasmRoot>,
  );
  expect(screen.getByText("Waiting").closest("[inert]")).toBeTruthy();
  expect(await screen.findByText("Waiting")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Update" }));
  expect(await screen.findByText("Updated by WASM")).toBeInTheDocument();
  expect(dispatch).toHaveBeenCalledWith("UpdateStatus", {});
  expect(onAction).toHaveBeenCalledWith(
    expect.objectContaining({ type: "UpdateStatus" }),
  );
  const [, oldSignal, oldState] = vi.mocked(loadWasmClient).mock.calls[0]!;
  expect(oldState.getValue("$status")).toBe(JSON.stringify("Updated by WASM"));

  rerender(
    <WasmRoot
      wasmUrl="/second.wasm"
      response={source}
      library={library}
      onAction={onAction}
    >
      <Renderer.Content />
    </WasmRoot>,
  );
  expect(await screen.findByText("Waiting")).toBeInTheDocument();
  expect(oldSignal.aborted).toBe(true);
  expect(() => oldState.setValue("$status", '"Stale"')).toThrow();
  expect(() => oldState.getValue("$status")).toThrow();
  expect(loadWasmClient).toHaveBeenCalledTimes(2);
  const currentSignal = vi.mocked(loadWasmClient).mock.calls[1]![1];
  unmount();
  expect(currentSignal.aborted).toBe(true);
});

it("renders caller-provided children without inserting OpenUI content or reloading WASM", async () => {
  vi.mocked(loadWasmClient).mockResolvedValue({ dispatch: vi.fn() });
  const { rerender } = render(
    <WasmRoot wasmUrl="/client.wasm" response={source} library={library}>
      <p>Custom content</p>
    </WasmRoot>,
  );
  const content = screen.getByText("Custom content");
  expect(content.closest("[inert]")).toBeTruthy();
  await waitFor(() => expect(content.closest("[inert]")).toBeNull());
  expect(screen.queryByText("Waiting")).not.toBeInTheDocument();
  rerender(
    <WasmRoot wasmUrl="/client.wasm" response={source} library={library}>
      <p>Updated content</p>
    </WasmRoot>,
  );
  expect(screen.getByText("Updated content")).toBeInTheDocument();
  expect(screen.queryByText("Custom content")).not.toBeInTheDocument();
  expect(loadWasmClient).toHaveBeenCalledTimes(1);
});

it("round-trips JSON state and distinguishes missing values from null", async () => {
  const onStateUpdate = vi.fn();
  vi.mocked(loadWasmClient).mockResolvedValue({ dispatch: vi.fn() });
  render(
    <WasmRoot
      wasmUrl="/client.wasm"
      response={source}
      library={library}
      onStateUpdate={onStateUpdate}
    >
      <Renderer.Content />
    </WasmRoot>,
  );
  await screen.findByText("Waiting");
  const state = vi.mocked(loadWasmClient).mock.calls[0]![2];
  expect(state.getValue("$status")).toBe('"Waiting"');
  expect(state.getValue("$missing")).toBeUndefined();
  await act(async () => {
    state.setValue("$status", '"Changed"');
    state.setValue("$nullable", "null");
    state.setValue("$data", '{"value":42,"enabled":true}');
  });
  expect(await screen.findByText("Changed")).toBeInTheDocument();
  expect(state.getValue("$nullable")).toBe("null");
  expect(JSON.parse(state.getValue("$data")!)).toEqual({
    value: 42,
    enabled: true,
  });
  expect(() => state.setValue("$status", "invalid JSON")).toThrow();
  expect(state.getValue("$status")).toBe('"Changed"');
  expect(onStateUpdate).toHaveBeenCalled();
  expect(loadWasmClient).toHaveBeenCalledTimes(1);
});

it("reloads an unchanged URL only when reloadKey changes and aborts the previous instance", async () => {
  vi.mocked(loadWasmClient).mockResolvedValue({ dispatch: vi.fn() });
  const props = { wasmUrl: "/client.wasm", response: source, library };
  const { rerender } = render(
    <WasmRoot {...props} reloadKey={1}>
      <Renderer.Content />
    </WasmRoot>,
  );
  await screen.findByText("Waiting");
  const signal = vi.mocked(loadWasmClient).mock.calls[0]![1];
  rerender(
    <WasmRoot {...props} reloadKey={1} toolProvider={{ changed: () => null }}>
      <Renderer.Content />
    </WasmRoot>,
  );
  expect(loadWasmClient).toHaveBeenCalledTimes(1);
  rerender(
    <WasmRoot {...props} reloadKey={2}>
      <Renderer.Content />
    </WasmRoot>,
  );
  await screen.findByText("Waiting");
  expect(loadWasmClient).toHaveBeenCalledTimes(2);
  expect(signal.aborted).toBe(true);
});

it("supports documents and caller-owned children without WASM", async () => {
  render(
    <WasmRoot response={source} library={library}>
      <p>Document only</p>
    </WasmRoot>,
  );
  expect(await screen.findByText("Document only")).toBeInTheDocument();
  expect(loadWasmClient).not.toHaveBeenCalled();
});

it("resets the renderer and cancels the old guest when supplied bytes change", async () => {
  vi.mocked(loadWasmClient).mockImplementation(
    async (_source, _signal, state) => {
      state.setValue("$status", JSON.stringify("Initialized"));
      return {
        dispatch: () => state.setValue("$status", JSON.stringify("Changed")),
      };
    },
  );
  const view = (bytes: Uint8Array) => (
    <WasmRoot library={library} response={source} wasmBytes={bytes}>
      <Renderer.Content />
    </WasmRoot>
  );
  const { rerender } = render(view(new Uint8Array([1])));
  await screen.findByText("Initialized");
  fireEvent.click(screen.getByRole("button", { name: "Update" }));
  await screen.findByText("Changed");
  const signal = vi.mocked(loadWasmClient).mock.calls[0]![1];
  rerender(view(new Uint8Array([2])));
  await screen.findByText("Initialized");
  expect(signal.aborted).toBe(true);
  expect(loadWasmClient).toHaveBeenCalledTimes(2);
});

it("scopes an OpenUI game's capabilities to its focused document and host limits", async () => {
  vi.mocked(loadWasmClient).mockResolvedValue({ dispatch: vi.fn() });
  const pads = vi.fn(() => []);
  vi.stubGlobal("navigator", { getGamepads: pads });
  const view = render(
    <WasmRoot
      wasmUrl="/game.wasm"
      response={source}
      library={library}
      canvasRuntime={{
        storageId: "example",
        limits: { maxResources: 1, maxSaveValueBytes: 1 },
      }}
    >
      <button>Parent control</button>
      <div data-druid-canvas-root>
        <button>Child control</button>
      </div>
    </WasmRoot>,
  );
  const button = await screen.findByText("Parent control");
  const imports =
    vi.mocked(loadWasmClient).mock.calls[0]![3]!.browserInterop!.imports;
  const gamepad = imports[
    "druid:openui/gamepad"
  ] as typeof import("druid:openui/gamepad");
  gamepad.snapshot();
  expect(pads).not.toHaveBeenCalled();
  button.focus();
  gamepad.snapshot();
  expect(pads).toHaveBeenCalledOnce();
  screen.getByText("Child control").focus();
  gamepad.snapshot();
  expect(pads).toHaveBeenCalledOnce();

  const store = imports[
    "wasi:keyvalue/store"
  ] as typeof import("wasi:keyvalue/store@0.2.0-draft2");
  vi.stubGlobal("indexedDB", { open: vi.fn() });
  const bucket = store.open("default");
  vi.unstubAllGlobals();
  await expect(bucket.set("save", Uint8Array.of(1, 2))).rejects.toMatchObject({
    tag: "other",
    val: "Save value exceeds the 1 byte limit",
  });
  expect(() => store.open("default")).toThrow();
  view.unmount();
});

it("gives an embedded guest only the child imports and named tools", async () => {
  const publicImports = { "test:public/api": { read: vi.fn() } };
  const instanceImports = { ...publicImports, "test:internal/host": { account: vi.fn() } };
  const childTools = { ordinary: vi.fn() };
  const rootTools = { ...childTools, trusted: vi.fn() };
  vi.mocked(loadWasmClient).mockImplementation(async (_url, _signal, _state, options) => {
    expect(options!.additionalImports).toBe(instanceImports);
    await options!.session!.run("trusted", {});
    return { dispatch: vi.fn() };
  });
  function Child() {
    const env = useContext(RuntimeEnvironmentContext)!;
    expect(env.additionalImports).toBe(publicImports);
    expect(env.toolProvider).toBe(childTools);
    return <span>Embedded guest</span>;
  }
  render(<WasmRoot wasmUrl="/first-party.wasm" response={source} library={library}
    instanceImports={instanceImports} additionalImports={publicImports}
    instanceToolProvider={rootTools} toolProvider={childTools}><Child /></WasmRoot>);
  await screen.findByText("Embedded guest");
  expect(rootTools.trusted).toHaveBeenCalledOnce();
});

it("measures the app during init and serializes viewport changes until disposal", async () => {
  let width = 400;
  const rect = vi
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockImplementation(() => ({ width, height: 240 }) as DOMRect);
  let measure!: () => void;
  const disconnect = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        measure = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  const first = Promise.withResolvers<void>();
  const resize = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValue(undefined);
  vi.mocked(loadWasmClient).mockImplementation(
    async (_, _signal, _state, options) => {
      const viewport =
        options!.browserInterop!.imports["druid:openui/viewport"]!;
      expect((viewport.getMetrics as () => unknown)()).toEqual({
        width,
        height: 240,
        pixelRatio: 1,
      });
      return { dispatch: vi.fn(), resize };
    },
  );
  try {
    const { unmount } = render(
      <WasmRoot wasmUrl="/responsive.wasm" response={source} library={library}>
        <Renderer.Content />
      </WasmRoot>,
    );
    await waitFor(() => expect(resize).toHaveBeenCalledTimes(1));
    width = 360;
    measure();
    width = 300;
    measure();
    expect(resize).toHaveBeenCalledTimes(1);
    first.resolve();
    await waitFor(() => expect(resize).toHaveBeenCalledTimes(2));
    expect(resize).toHaveBeenLastCalledWith({
      width,
      height: 240,
      pixelRatio: 1,
    });
    unmount();
    expect(disconnect).toHaveBeenCalledOnce();
    width = 320;
    measure();
    expect(resize).toHaveBeenCalledTimes(2);
  } finally {
    rect.mockRestore();
  }
});
