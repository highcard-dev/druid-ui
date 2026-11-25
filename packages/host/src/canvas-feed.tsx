import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { DruidUIHost } from "./druid-ui-host";
import { CanvasPreparationCache } from "./bridge/preparation-cache";
import type { CanvasRuntimeLimits, CanvasStatus } from "./bridge/session";
import type { AdditionalImports, PreparedWasm, ResourceFetcher } from "./wasm";
import type { ToolProvider } from "./tools";
import type { ConfirmHttpRequest } from "./bridge/browser/http";
import { fetchCanvas } from "./runtime-environment";
import { useFullscreen } from "./use-fullscreen";
import { FeedNavigation } from "./feed-navigation";
import { FeedMotion, type FeedDrag } from "./feed-motion";

export interface CanvasFeedItem {
  id: string;
  title: string;
  wasmUrl: string;
  description?: string;
  poster?: string;
  storageId?: string;
}
export interface CanvasFeedProps {
  items: readonly CanvasFeedItem[];
  initialIndex?: number;
  muted?: boolean;
  onMutedChange?: (muted: boolean) => void;
  onIndexChange?: (index: number) => void;
  fetchCanvasResource?: ResourceFetcher;
  toolProvider?: ToolProvider;
  additionalImports?: AdditionalImports;
  confirmHttpRequest?: ConfirmHttpRequest;
  limits?: CanvasRuntimeLimits;
  className?: string;
  style?: CSSProperties;
  renderOverlay?: (item: CanvasFeedItem, status: CanvasStatus) => ReactNode;
}
const control: CSSProperties = {
  border: "1px solid #ffffff35",
  borderRadius: 22,
  background: "#111c32e8",
  color: "#f5f7ff",
  width: 44,
  height: 44,
  padding: 8,
  cursor: "pointer",
  font: "inherit",
};

/** Each full-screen card carries its own host-owned knob and game canvas. */
export function CanvasFeed({
  items,
  initialIndex = 0,
  muted: controlledMute,
  onMutedChange,
  onIndexChange,
  fetchCanvasResource = fetchCanvas,
  toolProvider,
  additionalImports,
  confirmHttpRequest,
  limits,
  className,
  style,
  renderOverlay,
}: CanvasFeedProps) {
  const root = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const restoreNavigationFocus = useRef(false);
  const controls = useRef<{ unlockAudio(): Promise<unknown> } | null>(null);
  const group = useRef({});
  const [index, setIndex] = useState(
    Math.max(0, Math.min(items.length - 1, initialIndex)),
  );
  const [visible, setVisible] = useState(true);
  const motion = useRef<FeedMotion | null>(null);
  const feedState = useRef({ index, onIndexChange });
  feedState.current = { index, onIndexChange };
  const drag = useMemo<FeedDrag>(
    () => ({
      begin: () => motion.current?.begin(),
      drag: (delta) => motion.current?.drag(delta),
      release: (delta, cancelled) => motion.current?.release(delta, cancelled),
    }),
    [],
  );
  const [localMute, setLocalMute] = useState(true);
  const muted = controlledMute ?? localMute;
  const [status, setStatus] = useState<CanvasStatus>("loading");
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState<{
    url: string;
    prepared: PreparedWasm;
  }>();
  const [error, setError] = useState<string>();
  const fullscreen = useFullscreen(root);
  useEffect(() => {
    if (!root.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) setVisible(entry.isIntersecting);
    });
    observer.observe(root.current);
    return () => observer.disconnect();
  }, [items.length > 0]);
  const cache = useMemo(
    () =>
      new CanvasPreparationCache(
        fetchCanvasResource,
        limits?.maxCacheBytes,
        limits?.maxArtifactBytes,
      ),
    [fetchCanvasResource, limits?.maxCacheBytes, limits?.maxArtifactBytes],
  );
  useEffect(() => () => cache.dispose(), [cache]);
  const current = items[index];
  const identity = items.map((item) => item.id).join("\u0000");
  if (new Set(items.map((item) => item.id)).size !== items.length)
    throw new Error("CanvasFeed item IDs must be unique");
  useEffect(() => {
    if (index >= items.length) setIndex(Math.max(0, items.length - 1));
  }, [identity, index, items.length]);
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const next = new FeedMotion(
      element,
      items.length,
      feedState.current.index,
      (index) => {
        const focused = document.activeElement;
        restoreNavigationFocus.current =
          !!focused &&
          !!root.current?.contains(focused) &&
          !!focused.closest('[aria-label="Game navigation"]');
        setIndex(index);
        setError(undefined);
        feedState.current.onIndexChange?.(index);
      },
      globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ??
        false,
    );
    motion.current = next;
    return () => {
      next.dispose();
      if (motion.current === next) motion.current = null;
    };
  }, [identity]);
  useEffect(() => {
    if (!restoreNavigationFocus.current) return;
    restoreNavigationFocus.current = false;
    root.current
      ?.querySelector<HTMLButtonElement>(
        `[data-feed-index="${index}"] [aria-label="Game navigation knob"]`,
      )
      ?.focus({ preventScroll: true });
  }, [index]);
  useEffect(() => {
    const controller = new AbortController();
    setLoaded(undefined);
    setError(undefined);
    setStatus("loading");
    if (current)
      void cache
        .load(current.wasmUrl, controller.signal)
        .then((prepared) => {
          if (controller.signal.aborted) return;
          setLoaded({ url: current.wasmUrl, prepared });
          const next = items[index + 1];
          if (next)
            void cache.load(next.wasmUrl, controller.signal).catch(() => {});
        })
        .catch((cause) => {
          if (!controller.signal.aborted) {
            setStatus("error");
            setError(cause instanceof Error ? cause.message : String(cause));
          }
        });
    return () => controller.abort();
  }, [cache, current?.wasmUrl, index, revision, identity]);
  const navigate = (next: number, smooth = true) =>
    motion.current?.goTo(next, smooth);
  const latest = useRef({ index, navigate });
  latest.current = { index, navigate };
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      motion.current?.resize();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [items.length > 0]);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    let lastWheel = 0;
    let lastEvent = 0;
    let wheelDistance = 0;
    const wheel = (event: WheelEvent) => {
      if (
        (event.target as Element).closest("[data-feed-game]") ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        !event.deltaY
      )
        return;
      event.preventDefault();
      const now = performance.now();
      if (now - lastEvent > 200) wheelDistance = 0;
      lastEvent = now;
      if (now - lastWheel < 350) {
        wheelDistance = 0;
        return;
      }
      wheelDistance +=
        event.deltaY *
        (event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? (viewport.current?.clientHeight ?? 800)
            : 1);
      if (Math.abs(wheelDistance) < 48) return;
      lastWheel = now;
      latest.current.navigate(latest.current.index + Math.sign(wheelDistance));
      wheelDistance = 0;
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [items.length > 0]);
  if (!current) return <p role="status">No games available</p>;
  const ready = loaded?.url === current.wasmUrl ? loaded.prepared : undefined;
  return (
    <div
      ref={root}
      className={className}
      aria-label="Game feed"
      style={{
        position: "relative",
        height: "100dvh",
        width: "100%",
        overflow: "hidden",
        background: "#070c18",
        color: "#f5f7ff",
        fontFamily: "system-ui, sans-serif",
        ...style,
      }}
      onKeyDown={(event) => {
        if (
          (event.target as Element).closest("[data-feed-game]") ||
          event.ctrlKey ||
          event.altKey ||
          event.metaKey ||
          event.target instanceof HTMLInputElement
        )
          return;
        if (
          ["ArrowDown", "PageDown", "ArrowUp", "PageUp"].includes(event.key)
        ) {
          event.preventDefault();
          navigate(
            index + (["ArrowDown", "PageDown"].includes(event.key) ? 1 : -1),
          );
        }
      }}
    >
      <div
        ref={viewport}
        data-feed-viewport
        style={{
          height: "100%",
          overflowY: "hidden",
          scrollbarWidth: "none",
          overscrollBehavior: "contain",
        }}
      >
        {items.map((item, position) => (
          <section
            key={item.id}
            data-feed-index={position}
            aria-label={item.title}
            style={{
              position: "relative",
              height: "100%",
              padding: 0,
              boxSizing: "border-box",
            }}
          >
            <header
              style={{
                position: "absolute",
                width: 1,
                height: 1,
                overflow: "hidden",
                clipPath: "inset(50%)",
              }}
            >
              <h2 style={{ margin: 0, fontSize: 22 }}>{item.title}</h2>
              <p style={{ color: "#a9b8d2", margin: "8px 0" }}>
                {item.description}
              </p>
            </header>
            <div
              data-feed-game
              style={{
                position: "absolute",
                inset: 0,
                overflow: "hidden",
                background: "#10182c",
              }}
            >
              {position === index && ready ? (
                <DruidUIHost
                  key={`${item.id}:${revision}`}
                  wasmUrl={item.wasmUrl}
                  prepared={ready}
                  canvasOnly
                  canvas={{ label: item.title }}
                  canvasRuntime={{
                    execution: "worker",
                    active: visible,
                    muted,
                    storageId: item.storageId ?? `feed:${item.id}`,
                    fullscreenTarget: root,
                    controls,
                    group: group.current,
                    limits,
                  }}
                  toolProvider={toolProvider}
                  additionalImports={additionalImports}
                  confirmHttpRequest={confirmHttpRequest}
                  onCanvasStatusChange={setStatus}
                  onRuntimeError={() => {
                    setStatus("error");
                  }}
                />
              ) : item.poster ? (
                <img
                  alt={`${item.title} preview`}
                  src={item.poster}
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                  }}
                />
              ) : (
                <div
                  role="img"
                  aria-label={`${item.title} preview`}
                  style={{
                    height: "100%",
                    display: "grid",
                    placeItems: "center",
                    fontSize: 32,
                    background:
                      "radial-gradient(circle at 35% 30%, #274b73, #10182c 65%)",
                  }}
                >
                  {item.title}
                </div>
              )}
            </div>
            {position === index && (
              <div
                aria-live="polite"
                style={{
                  position: "absolute",
                  inset: 0,
                  pointerEvents: "none",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <div
                  style={{
                    maxWidth: "calc(100% - 32px)",
                    pointerEvents: "auto",
                    background: status === "ready" ? undefined : "#08101bf0",
                    borderRadius: 16,
                    padding: status === "ready" ? 0 : 20,
                  }}
                >
                  {error || status === "error" ? (
                    <>
                      <span role={error ? "alert" : undefined}>
                        {error ?? "Game stopped — retry or choose another game"}
                      </span>{" "}
                      <button
                        style={control}
                        onClick={() => {
                          cache.invalidate(item.wasmUrl);
                          setRevision((value) => value + 1);
                        }}
                      >
                        Retry
                      </button>
                    </>
                  ) : status === "loading" ? (
                    "Loading game…"
                  ) : status === "inactive" ? (
                    "Game suspended — saves remain on this device"
                  ) : null}
                  {renderOverlay?.(item, status)}
                </div>
              </div>
            )}
            <FeedNavigation
              index={position}
              count={items.length}
              navigate={navigate}
              drag={drag}
              active={position === index}
            />
          </section>
        ))}
      </div>
      <div
        style={{
          position: "absolute",
          top: "max(12px, env(safe-area-inset-top))",
          right: "max(12px, env(safe-area-inset-right))",
          zIndex: 6,
          display: "flex",
          gap: 8,
        }}
      >
        <button
          style={control}
          aria-label={muted ? "Enable sound" : "Mute"}
          title={muted ? "Enable sound" : "Mute"}
          aria-pressed={!muted}
          onClick={() => {
            if (muted) void controls.current?.unlockAudio();
            setLocalMute(!muted);
            onMutedChange?.(!muted);
          }}
        >
          <span aria-hidden="true">{muted ? "♪̸" : "♪"}</span>
        </button>
        {fullscreen.supported && (
          <button
            style={control}
            aria-label={fullscreen.active ? "Exit fullscreen" : "Fullscreen"}
            title={fullscreen.active ? "Exit fullscreen" : "Fullscreen"}
            onClick={fullscreen.active ? fullscreen.exit : fullscreen.request}
          >
            <span aria-hidden="true">⛶</span>
          </button>
        )}
        <button
          style={control}
          aria-label="Reload game"
          title="Reload game"
          onClick={() => {
            cache.invalidate(current.wasmUrl);
            setRevision((value) => value + 1);
          }}
        >
          <span aria-hidden="true">↻</span>
        </button>
        {fullscreen.error && <span role="alert">{fullscreen.error}</span>}
      </div>
    </div>
  );
}
