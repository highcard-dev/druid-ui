import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { openuiLibrary } from "@openuidev/react-ui";
import { afterEach, expect, it, vi } from "vitest";
import { componentFixture } from "../../../tests/component";
import { DruidUIHost } from "./druid-ui-host";
import { loadWasmClient } from "./wasm";

vi.mock("./wasm", async (original) => ({
  ...(await original<typeof import("./wasm")>()),
  loadWasmClient: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shows the document while transpiling and activates it in place after init", async () => {
  const worker = {
    postMessage: vi.fn(),
    terminate: vi.fn(),
    onmessage: null as null | ((event: MessageEvent) => void),
  };
  vi.stubGlobal(
    "Worker",
    class {
      constructor() {
        return worker;
      }
    },
  );
  const bytes = await componentFixture('root = TextContent("Early document")');
  const fetchResource = vi.fn(async () => new Response(bytes));
  const init =
    Promise.withResolvers<Awaited<ReturnType<typeof loadWasmClient>>>();
  vi.mocked(loadWasmClient).mockReturnValue(init.promise);
  render(
    <DruidUIHost
      library={openuiLibrary}
      wasmUrl="/early.wasm"
      fetchResource={fetchResource}
    />,
  );
  const text = await screen.findByText("Early document");
  expect(text.closest("[inert]")).toBeTruthy();
  expect(loadWasmClient).not.toHaveBeenCalled();
  await act(async () => {
    worker.onmessage!(
      new MessageEvent("message", {
        data: {
          files: [["client.js", new Uint8Array()]],
          exports: [["druid:openui/client", "instance"]],
        },
      }),
    );
  });
  expect(loadWasmClient).toHaveBeenCalledOnce();
  expect(text.closest("[inert]")).toBeTruthy();
  await act(async () => init.resolve({ dispatch: vi.fn() }));
  await waitFor(() => expect(text.closest("[inert]")).toBeNull());
  expect(screen.getByText("Early document")).toBe(text);
  expect(fetchResource).toHaveBeenCalledOnce();
  expect(worker.postMessage).toHaveBeenCalledOnce();
});

it("retries with a fresh lifetime and never puts raw failures into screen props", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(new Error("https://private.example/?token=secret"))
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  const failed = vi.fn();
  render(
    <DruidUIHost
      wasmUrl="/app.wasm"
      fetchResource={request}
      onRuntimeError={failed}
      loadingScreen={({ attempt, error, retry, ...context }) => (
        <button onClick={retry}>
          {attempt}-{error?.kind ?? "loading"} {JSON.stringify(context)}
        </button>
      )}
    />,
  );
  const button = await screen.findByText(/1-runtime/);
  expect(button.textContent).not.toContain("secret");
  const signal = request.mock.calls[0][1]!.signal!;
  await act(async () => button.click());
  expect(signal.aborted).toBe(true);
  await screen.findByText(/2-download/);
  expect(request).toHaveBeenCalledTimes(2);
  expect(failed).toHaveBeenCalledTimes(2);
});
