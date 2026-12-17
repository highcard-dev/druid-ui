import { componentFixture } from "../../../tests/component";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { openuiLibrary } from "@openuidev/react-ui";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OpenUIHost } from "./openui-host";
import { loadWasmClient } from "./wasm";

vi.mock("./wasm", () => ({ loadWasmClient: vi.fn() }));

beforeEach(() => {
  vi.mocked(loadWasmClient)
    .mockReset()
    .mockResolvedValue({ dispatch: vi.fn() });
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (url: string) =>
        new Response(
          await componentFixture(
            `root = TextContent("${
              url === "/first.wasm" ? "First" : "Updated"
            } document")`,
          ),
        ),
    ),
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("fetches private documents through the caller and refetches on reloadKey", async () => {
  const fetchResource = vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(
        await componentFixture('root = TextContent("Private document")'),
      ),
  );
  const props = {
    library: openuiLibrary,
    wasmUrl: "/private.wasm",
    fetchResource,
  };
  const { rerender } = render(<OpenUIHost {...props} reloadKey={1} />);
  expect(await screen.findByText("Private document")).toBeInTheDocument();
  const signal = fetchResource.mock.calls[0]![1]?.signal;
  expect(fetchResource).toHaveBeenCalledWith("/private.wasm", {
    signal: expect.any(AbortSignal),
  });
  expect(fetch).not.toHaveBeenCalled();
  rerender(<OpenUIHost {...props} reloadKey={2} />);
  await waitFor(() => expect(fetchResource).toHaveBeenCalledTimes(2));
  expect(signal?.aborted).toBe(true);
  expect(await screen.findByText("Private document")).toBeInTheDocument();
});

it("renders the embedded document and accepts an updated source", async () => {
  const { rerender } = render(
    <OpenUIHost
      library={openuiLibrary}

      wasmUrl="/first.wasm"
    />,
  );
  expect(screen.getByText("Loading OpenUI and WASM…")).toBeInTheDocument();
  expect(await screen.findByText("First document")).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith("/first.wasm", {
    signal: expect.any(AbortSignal),
  });
  expect(loadWasmClient).toHaveBeenCalledWith(
    expect.any(Uint8Array),
    expect.any(AbortSignal),
    { getValue: expect.any(Function), setValue: expect.any(Function) },
    expect.any(Object),
  );
  const firstSignal = vi.mocked(loadWasmClient).mock.calls.at(-1)![1];

  rerender(
    <OpenUIHost
      library={openuiLibrary}

      wasmUrl="/updated.wasm"
    />,
  );
  expect(await screen.findByText("Updated document")).toBeInTheDocument();
  expect(screen.queryByText("First document")).not.toBeInTheDocument();
  expect(firstSignal.aborted).toBe(true);
});

it("initializes exactly one new guest when reloading an unchanged document URL", async () => {
  const props = {
    library: openuiLibrary,

    wasmUrl: "/first.wasm",
  };
  const { rerender } = render(<OpenUIHost {...props} reloadKey={1} />);
  await screen.findByText("First document");
  const oldSignal = vi.mocked(loadWasmClient).mock.calls[0]![1];
  rerender(<OpenUIHost {...props} reloadKey={2} />);
  await screen.findByText("First document");
  expect(loadWasmClient).toHaveBeenCalledTimes(2);
  expect(oldSignal.aborted).toBe(true);
});

it("shows HTTP errors instead of rendering an error page as OpenUI", async () => {
  vi.mocked(fetch).mockResolvedValue(
    new Response("Not found", { status: 404 }),
  );
  render(
    <OpenUIHost
      library={openuiLibrary}

      wasmUrl="/client.wasm"
    />,
  );
  expect(
    await screen.findByText("WASM request failed (404)", { exact: false }),
  ).toBeInTheDocument();
  expect(loadWasmClient).not.toHaveBeenCalled();
});

it("surfaces WASM loading failures", async () => {
  vi.mocked(loadWasmClient).mockRejectedValueOnce(new Error("Invalid WASM"));
  render(
    <OpenUIHost
      library={openuiLibrary}

      wasmUrl="/bad.wasm"
    />,
  );
  expect(
    await screen.findByText("Invalid WASM", { exact: false }),
  ).toBeInTheDocument();
});

it("ignores late responses after URLs change and aborts on unmount", async () => {
  let resolveFirst!: (response: Response) => void;
  vi.mocked(fetch).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveFirst = resolve;
      }),
  );
  const { rerender, unmount } = render(
    <OpenUIHost
      library={openuiLibrary}

      wasmUrl="/first.wasm"
    />,
  );
  rerender(
    <OpenUIHost
      library={openuiLibrary}

      wasmUrl="/updated.wasm"
    />,
  );
  expect(await screen.findByText("Updated document")).toBeInTheDocument();
  await act(async () => {
    resolveFirst(
      new Response(
        await componentFixture('root = TextContent("Stale document")'),
      ),
    );
  });
  await waitFor(() =>
    expect(screen.queryByText("Stale document")).not.toBeInTheDocument(),
  );
  const currentSignal = vi.mocked(loadWasmClient).mock.calls.at(-1)![1];
  unmount();
  expect(currentSignal.aborted).toBe(true);
});

it("cancels a pending WASM load and blocks its state writes after a URL change", async () => {
  let resolveFirst!: (
    client: Awaited<ReturnType<typeof loadWasmClient>>,
  ) => void;
  vi.mocked(loadWasmClient).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveFirst = resolve;
      }),
  );
  const { rerender } = render(
    <OpenUIHost
      library={openuiLibrary}

      wasmUrl="/first.wasm"
    />,
  );
  await waitFor(() => expect(loadWasmClient).toHaveBeenCalledTimes(1));
  expect(screen.getByText("First document").closest("[inert]")).toBeTruthy();
  const [, signal, state] = vi.mocked(loadWasmClient).mock.calls[0]!;
  rerender(
    <OpenUIHost
      library={openuiLibrary}

      wasmUrl="/updated.wasm"
    />,
  );
  expect(await screen.findByText("Updated document")).toBeInTheDocument();
  expect(signal.aborted).toBe(true);
  expect(() => state.setValue("$previewText", '"stale"')).toThrow();
  await act(async () => {
    resolveFirst({ dispatch: vi.fn() });
  });
  expect(screen.getByText("Updated document")).toBeInTheDocument();
  expect(screen.queryByText("First document")).not.toBeInTheDocument();
});

it("reports a missing embedded document before starting the guest", async () => {
  vi.mocked(fetch).mockResolvedValue(
    new Response(new Uint8Array([0, 97, 115, 109, 13, 0, 1, 0])),
  );
  const onRuntimeError = vi.fn();
  render(
    <OpenUIHost
      library={openuiLibrary}
      wasmUrl="/bare.wasm"
      onRuntimeError={onRuntimeError}
    />,
  );
  expect(
    await screen.findByText("Missing embedded OpenUI document", { exact: false }),
  ).toBeInTheDocument();
  expect(onRuntimeError).toHaveBeenCalledTimes(1);
  expect(loadWasmClient).not.toHaveBeenCalled();
});

it("transforms the embedded document without an extra fetch", async () => {
  render(
    <OpenUIHost
      library={openuiLibrary}
      wasmUrl="/first.wasm"
      transformDocument={(source) => source.replace("First", "Localized")}
    />,
  );
  expect(await screen.findByText("Localized document")).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(1);
  const bytes = vi.mocked(loadWasmClient).mock.calls[0]![0];
  expect(bytes).toBeInstanceOf(Uint8Array);
});
