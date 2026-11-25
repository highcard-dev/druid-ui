import { createRoot } from "react-dom/client";
import { useRef, useState, useLayoutEffect } from "react";
import {
  createLibrary,
  defineAction,
  defineComponent,
  action,
  useTriggerAction,
} from "@openuidev/react-lang";
import { DruidUIHost, browserComponents, useFullscreen } from "@druid-ui/host";
import { z } from "zod";
import "./style.css";
const library = createLibrary({
  actions: ["Previous", "Next", "Retry"].map((name) =>
    defineAction({ name, description: name, params: z.object({}) }),
  ),
  components: [
    ...browserComponents,
    defineComponent({
      name: "Button",
      description: "Named guest action",
      props: z.object({
        label: z.string(),
        action: action(),
        disabled: z.boolean().optional(),
      }),
      component: ({ props }) => {
        const trigger = useTriggerAction();
        return (
          <button
            disabled={props.disabled}
            aria-label={props.label}
            onClick={() => void trigger(props.label, undefined, props.action)}
          >
            {props.label === "Previous game"
              ? "↑"
              : props.label === "Next game"
                ? "↓"
                : "↻"}
          </button>
        );
      },
    }),
    defineComponent({
      name: "Controls",
      description: "Accessible controls inside this card",
      props: z.object({
        selected: z.boolean(),
        status: z.string(),
        children: z.array(z.unknown()),
      }),
      component: ({ props, renderNode }) => {
        const nav = useRef<HTMLElement>(null);
        useLayoutEffect(() => {
          if (
            props.selected &&
            document.activeElement?.closest("nav[aria-label='Game navigation']")
          )
            nav.current
              ?.querySelector<HTMLElement>("[data-druid-keyboard]")
              ?.focus({ preventScroll: true });
        }, [props.selected]);
        return (
          <nav
            ref={nav}
            aria-label="Game navigation"
            aria-hidden={!props.selected}
            inert={!props.selected}
          >
            {props.status === "error" && (
              <span role="status">Game unavailable</span>
            )}
            {renderNode(props.children)}
          </nav>
        );
      },
    }),
  ],
});
function App() {
  const root = useRef<HTMLDivElement>(null),
    controls = useRef<{ unlockAudio(): Promise<unknown> } | null>(null);
  const [muted, setMuted] = useState(true);
  const fullscreen = useFullscreen(root);
  return (
    <div ref={root} className="feed">
      <DruidUIHost
        wasmUrl={import.meta.env.BASE_URL + "client/feed.wasm"}
        library={library}
        transformDocument={(doc) =>
          new URLSearchParams(location.search).has("broken")
            ? doc.replace("$broken = false", "$broken = true")
            : doc
        }
        canvasRuntime={{
          execution: "worker",
          storageId: "tiktok",
          childStorageId: (id, url) => {
            const expected = new URL(
              import.meta.env.BASE_URL + "client/" + id + ".wasm",
              document.baseURI,
            );
            const actual = new URL(url);
            if (
              actual.origin === expected.origin &&
              actual.pathname === expected.pathname &&
              ["breakout", "invaders", "arena"].includes(id)
            )
              return "tiktok:" + id;
          },
          muted,
          controls,
          fullscreenTarget: root,
        }}
      />
      <aside>
        <button
          aria-label={muted ? "Enable sound" : "Mute"}
          onClick={() => {
            if (muted) void controls.current?.unlockAudio();
            setMuted(!muted);
          }}
        >
          {muted ? "♪̸" : "♪"}
        </button>
        {fullscreen.supported && (
          <button
            aria-label="Fullscreen"
            onClick={fullscreen.active ? fullscreen.exit : fullscreen.request}
          >
            ⛶
          </button>
        )}
      </aside>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
