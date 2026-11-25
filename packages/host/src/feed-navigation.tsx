import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { FeedDrag } from "./feed-motion";

const button: CSSProperties = {
  width: 44,
  height: 44,
  padding: 0,
  border: "1px solid #ffffff35",
  borderRadius: "50%",
  background: "#101c2ad9",
  color: "#e4fff5",
  cursor: "pointer",
  fontSize: 18,
  touchAction: "none",
};

/** Host-owned navigation travels inside its game card, outside the WASM canvas. */
export function FeedNavigation({
  index,
  count,
  navigate,
  drag,
  active = true,
}: {
  index: number;
  count: number;
  navigate(index: number): void;
  drag: FeedDrag;
  active?: boolean;
}) {
  const gesture = useRef<{ id: number; y: number; end: number } | undefined>(
    undefined,
  );
  const [dragging, setDragging] = useState(false);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    if (!globalThis.matchMedia) return;
    const query = matchMedia("(max-height: 480px) and (min-width: 640px)");
    const update = () => setCompact(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const cancel = () => {
    const g = gesture.current;
    if (!g) return;
    gesture.current = undefined;
    setDragging(false);
    drag.release(g.end - g.y, true);
  };
  return (
    <nav
      aria-label="Game navigation"
      aria-hidden={!active}
      inert={!active}
      style={{
        position: "absolute",
        zIndex: 5,
        right: "max(12px, env(safe-area-inset-right))",
        bottom: "max(20px, env(safe-area-inset-bottom))",
        display: "flex",
        flexDirection: compact ? "row" : "column",
        alignItems: "center",
        gap: 4,
        width: compact ? 156 : 64,
      }}
    >
      <button
        aria-label="Previous game"
        disabled={index === 0}
        style={button}
        onClick={() => navigate(index - 1)}
      >
        ↑
      </button>
      <button
        aria-label="Game navigation knob"
        aria-description="Drag this game and its knob together. Swipe up for next, down for previous; release to settle. Arrow keys also navigate."
        style={{
          ...button,
          width: 60,
          height: 60,
          background: "#98f5d8",
          color: "#09221d",
          border: "2px solid #ffffff70",
          boxShadow: "0 5px 24px #0008",
          cursor: dragging ? "grabbing" : "grab",
          userSelect: "none",
          fontSize: 13,
        }}
        onPointerDown={(event) => {
          if (!active || event.button !== 0 || gesture.current) return;
          event.preventDefault();
          event.currentTarget.focus({ preventScroll: true });
          gesture.current = {
            id: event.pointerId,
            y: event.clientY,
            end: event.clientY,
          };
          setDragging(true);
          drag.begin();
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const g = gesture.current;
          if (!g || g.id !== event.pointerId) return;
          g.end = event.clientY;
          drag.drag(g.end - g.y);
        }}
        onPointerUp={(event) => {
          const g = gesture.current;
          if (!g || g.id !== event.pointerId) return;
          const delta = event.clientY - g.y;
          gesture.current = undefined;
          setDragging(false);
          drag.release(delta);
          event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        onBlur={cancel}
        onKeyDown={(event) => {
          if (event.ctrlKey || event.metaKey || event.altKey) return;
          const next = ["ArrowDown", "PageDown"].includes(event.key)
            ? index + 1
            : ["ArrowUp", "PageUp"].includes(event.key)
              ? index - 1
              : event.key === "Home"
                ? 0
                : event.key === "End"
                  ? count - 1
                  : undefined;
          if (next !== undefined) {
            event.preventDefault();
            event.stopPropagation();
            navigate(next);
          }
        }}
      >
        <span aria-hidden="true">⠿</span>
        <span style={{ display: "block", fontSize: 10 }} aria-hidden="true">
          {index + 1}/{count}
        </span>
      </button>
      <span
        aria-live="polite"
        style={{
          position: "absolute",
          width: 1,
          height: 1,
          overflow: "hidden",
          clipPath: "inset(50%)",
        }}
      >
        Game {index + 1} of {count}
      </span>
      <button
        aria-label="Next game"
        disabled={index === count - 1}
        style={button}
        onClick={() => navigate(index + 1)}
      >
        ↓
      </button>
    </nav>
  );
}
