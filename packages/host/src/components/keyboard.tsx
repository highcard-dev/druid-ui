import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import {
  useContext,
  useEffect,
  useRef,
  type ReactNode,
  type KeyboardEvent,
  type CSSProperties,
} from "react";
import type { KeyEvent } from "@druid-ui/client/types";
import { interactive } from "../browser/input-target";
import { KeyboardContext } from "../browser/keyboard";

export const Keyboard = defineComponent({
  name: "Keyboard",
  description:
    "A focus-scoped keyboard region. Send only the listed physical codes to the guest's exported keyboard.handle-event. Native controls and typing remain unaffected. Inert without a running keyboard-enabled guest.",
  props: z.object({
    id: z.string(),
    codes: z.array(z.string()),
    children: z.array(z.unknown()),
    label: z.string().optional(),
  }),
  component: ({ props, renderNode }) => (
    <BrowserKeyboard {...props}>
      {renderNode(props.children)}
    </BrowserKeyboard>
  ),
});

const blurEvent = (region: string, timestamp: number): KeyEvent => ({
  region,
  kind: "blur",
  key: "",
  code: "",
  repeat: false,
  shift: false,
  control: false,
  alt: false,
  meta: false,
  timestamp,
});

/** Opt-in keyboard scope. Register in an OpenUI library alongside BrowserCanvas. */
export function BrowserKeyboard({
  id,
  codes,
  children,
  label,
  style,
}: {
  id: string;
  codes?: readonly string[];
  style?: CSSProperties;
  label?: string;
  children: ReactNode;
}) {
  const dispatch = useContext(KeyboardContext);
  const region = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!dispatch) return;
    const blur = (event: Event) => {
      if (region.current?.contains(document.activeElement))
        dispatch(blurEvent(id, event.timeStamp));
    };
    window.addEventListener("blur", blur);
    return () => window.removeEventListener("blur", blur);
  }, [dispatch, id]);
  const key = (kind: "down" | "up", event: KeyboardEvent<HTMLDivElement>) => {
    if (
      !dispatch ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      interactive(event.target) ||
      (codes && !codes.includes(event.code))
    )
      return;
    // Unmodified bound keys (e.g. Space) belong to this region, not page scrolling.
    // Modified browser/OS shortcuts keep their native behavior.
    if (
      event.code !== "Tab" &&
      !/^F\d+$/.test(event.code) &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.metaKey
    )
      event.preventDefault();
    event.stopPropagation();
    dispatch({
      region: id,
      kind,
      key: event.key,
      code: event.code,
      repeat: event.repeat,
      shift: event.shiftKey,
      control: event.ctrlKey,
      alt: event.altKey,
      meta: event.metaKey,
      timestamp: event.timeStamp,
    });
  };
  return (
    <div
      ref={region}
      role={label ? "group" : undefined}
      aria-label={label}
      data-druid-keyboard={id}
      tabIndex={dispatch ? 0 : undefined}
      onKeyDown={(event) => key("down", event)}
      onKeyUp={(event) => key("up", event)}
      style={style}
      onPointerDownCapture={(event) => {
        if (
          dispatch &&
          !event.defaultPrevented &&
          !interactive(event.target) &&
          event.target instanceof Element &&
          event.target.closest("[data-druid-keyboard]") === event.currentTarget
        ) {
          event.currentTarget.focus({ preventScroll: true });
        }
      }}
      onBlur={(event) => {
        if (
          dispatch &&
          (!event.currentTarget.contains(event.relatedTarget) ||
            interactive(event.relatedTarget))
        )
          dispatch(blurEvent(id, event.timeStamp));
      }}
    >
      {children}
    </div>
  );
}
