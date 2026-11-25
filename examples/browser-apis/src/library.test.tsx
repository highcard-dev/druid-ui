import { cleanup, render, screen } from "@testing-library/react";
import { Renderer } from "@openuidev/react-lang";
import { afterEach, expect, it, vi } from "vitest";
import { library } from "./library";
import document from "./view.openui?raw";
afterEach(cleanup);
it("renders the gallery with seven independent canvas previews and no cross-guest controls", () => {
  const actions = vi.fn();
  render(
    <Renderer.Root library={library} response={document} onAction={actions}>
      <Renderer.Content />
    </Renderer.Root>,
  );
  expect(screen.getAllByRole("article")).toHaveLength(6);
  expect(
    screen.getAllByText("Canvas app unavailable in this preview"),
  ).toHaveLength(7);
  expect(actions).not.toHaveBeenCalled();
  expect(
    screen.queryByRole("button", { name: "Pause motion" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Space Invaders/ })).toHaveAttribute(
    "href",
    "?invaders",
  );
});
