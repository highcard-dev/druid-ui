import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ScreenHost, type ContentProps } from "./loading-screen";
import type { Library } from "@openuidev/react-lang";

afterEach(cleanup);

it("keeps an initialized WebGPU guest mounted under the screen until submission", () => {
  let guest!: ContentProps<Library<any>>;
  render(
    <ScreenHost
      host={{ wasmUrl: "/x" }}
      attempt={1}
      retry={vi.fn()}
      Content={(props) => {
        guest = props;
        return <canvas data-testid="surface" />;
      }}
      Screen={({ stage, steps, error }) => (
        <output>
          {stage}-{steps.length}-{error?.kind}
        </output>
      )}
    />,
  );
  const surface = screen.getByTestId("surface");
  act(() => {
    guest.progress!({ stage: "wasm", artifactBytes: 1024 });
    guest.progress!({ stage: "init", mode: "canvas" });
    guest.progress!({ stage: "graphics" });
    guest.progress!({ stage: "configured" });
    guest.onCanvasStatusChange!("ready");
  });
  expect(screen.getByText("configured-5-")).toBeTruthy();
  act(() => guest.progress!({ stage: "submitted" }));
  expect(screen.queryByRole("status")).toBeNull();
  expect(screen.getByTestId("surface")).toBe(surface);
  act(() =>
    guest.onRuntimeError!(new Error("Canvas worker stopped responding")),
  );
  expect(screen.getByText("ready-6-watchdog")).toBeTruthy();
  expect(screen.queryByTestId("surface")).toBeNull();
});
