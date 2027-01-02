# Canvas games and browser capabilities

A canvas artifact owns its simulation, drawing and input. The React host owns
layout, activity, permissions, device-local save identity and browser resources.
An OpenUI artifact can still embed independent games with `CanvasApp`; inline
`Canvas` drawing and the existing OpenUI lifecycle are unchanged.

## Build a game

```ts
import { druidUI } from "@druid-ui/build/vite";

druidUI({
  entry: "guest/Cargo.toml",
  language: "rust",
  name: "game",
});
```

Define the game in `world.wit`. Export `druid:openui/canvas-client` for
`init` and `druid:openui/viewport-client` for `resize`. Export keyboard, pointer and game-session
callbacks as needed. Import the browser and WASI interfaces the game uses.

```tsx
<DruidUIHost
  wasmUrl="/client/game.wasm"
  canvas={{ style: { height: "70dvh" } }}
  canvasRuntime={{ storageId: "my-game:v1", muted: true }}
  onCanvasStatusChange={(status) => console.log(status)}
/>
```

Allocate a nonzero height. The host measures CSS dimensions before `init`, then
the worker sets backing pixels using DPR. Resize callbacks are serialized and
coalesced. The guest uses CSS coordinates for pointer input and backing pixels
for drawing. The starter keeps its fixed-step simulation coordinates separate
from a responsive CSS-pixel layout for the play area, HUD and touch controls.

Use `export const canvasClient = createCanvasClient(setup)` for the lifecycle.
Declare the helper's host import. Export other callbacks directly from the guest entry.

## WASI contracts and their status

| Capability        | Imported contract                                | Browser implementation                              |
| ----------------- | ------------------------------------------------ | --------------------------------------------------- |
| Wall-clock time   | `wasi:clocks/wall-clock@0.2.8`                   | Unix seconds/nanoseconds from `Date.now()`          |
| Elapsed time      | `wasi:clocks/monotonic-clock@0.2.8`              | Nanoseconds from `performance.now()`                |
| Timers            | Monotonic subscriptions and `wasi:io/poll@0.2.8` | Cancellable timeouts; polling suspends through JSPI |
| Secure randomness | `wasi:random/random@0.2.8`                       | Web Crypto, with bounded chunking                   |
| Gameplay seed     | `wasi:random/insecure-seed@0.2.8`                | A Web Crypto seed scoped to the instance            |
| Binary cache      | `wasi:filesystem/{preopens,types}@0.2.8`          | Origin Private File System (OPFS)                   |
| Local saves       | `wasi:keyvalue/store@0.2.0-draft2`               | Transactional IndexedDB                             |

Clocks and randomness are Phase 3 WASI proposals; key-value storage is Phase 2,
not a finalized storage standard. See the [official proposal inventory](https://github.com/WebAssembly/WASI/blob/main/docs/Proposals.md).
Vendored definitions, immutable upstream revisions and licenses live in the
client package's `wit/deps` directory.

Animation still uses `druid:openui/animation.next-frame`: a timer is not a
presentation frame. Dropping a timer's pollable or disposing the session cancels
its timeout. Long deadlines are split into browser-sized timeout chunks.

Secure random output is always fresh Web Crypto output. Deterministic replay is
an explicit guest PRNG seeded separately; it never replaces the secure import.

Rust, TypeScript, C and Zig share these contracts. The interoperability fixture
executes real components with delayed resource methods, timer waits, concurrent
async exports, host rejection and cancellation. Native pins are wit-bindgen
0.63.0, WASI SDK 34 and Zig 0.17.1. TypeScript's QuickJS runtime additionally
imports compatible WASI 0.2.12 interfaces internally. Requested portable services
remain live. Native paths, processes and sockets are inaccessible.

## Browser filesystem

Declare the imports in the guest world and regenerate bindings.

```wit
import wasi:filesystem/types@0.2.8;
import wasi:filesystem/preopens@0.2.8;
```

Find `/cache` in `get-directories()`. Each browser origin and host-assigned
`storageId` has a separate OPFS directory. Include both app and viewer identity
in the scope. A connected provider receives a separate cache partition keyed
by the embedding storage scope and the provider App ID. This partition is
isolated from both standalone Apps and persists across provider revisions.
Without a host storage scope, OPFS or Web Locks, the directory list is empty. Standby guests cannot write. This is
device-local best-effort storage. Browser eviction, site data clearing and
private browsing can remove it. Keep authoritative content on the server.

Fetch each published file with a headerless GET to `druid-asset:///path` and
verify its digest before storing it in the local cache.

Use relative paths and handle short reads and writes (up to 4 MiB per transfer).
Close descriptors, streams and iterators. The default logical quota is 4 GiB
per scope, 65,536 entries and 64 path components. Set
`canvasRuntime.limits.maxFilesystemBytes` to change the byte budget or zero to
disable it. Browser quotas can be lower. A Web Lock serializes mutations across
tabs. Individual writes finish before returning. Verify downloaded content
before reuse because an interrupted multi-write file may be incomplete.

This adapter supports regular files, directories, offset and stream I/O.
Absolute paths, parent traversal and backslashes are rejected. Links, explicit
timestamp changes, metadata hashes and integrity flags return `unsupported`.
Renaming a file requires browser support for OPFS move. Directory moves are
unavailable. The adapter never prompts for access to user folders.

## Save identity and durability

The host supplies a stable `storageId`; the guest may open only the `default`
bucket. Without a host identity, opening saves returns `access-denied`. Games
cannot choose another game's identity or enumerate other scopes.

Embedded
`CanvasApp` children receive separate identities derived from their parent's
scope, child ID and resolved artifact origin/path. Query-string versions do not
change that child identity. To preserve saves across path changes, the host can
provide a stable scope through `canvasRuntime.childStorageId`.

Each write is acknowledged after its IndexedDB transaction commits. Default
limits are 64 MiB per game, 8 MiB per value and 4 KiB per key. Quota, browser
storage denial and missing IndexedDB return errors, never a pretend save to
memory. Games should continue playing while showing the failure.

Use a versioned payload and reject unknown/corrupt formats. Save important
changes regularly. `game-session.suspend(reason)` gives the guest up to 500 ms
for a final checkpoint, but closing a tab or terminating a process may prevent
that last write. Browser eviction or clearing site data removes local saves.
There are no accounts, cloud saves or public provider adapters in this API.

## Execution, activity and cleanup

Canvas execution defaults to a dedicated worker. Drawing uses OffscreenCanvas;
WebGL and WebGPU stay worker-local. HTML video playback, Web Audio and approved
tools/HTTP calls stay on the page behind bounded, cancellable RPC. WebCodecs
decoding draws worker-local frames. No SharedArrayBuffer or cross-origin
isolation headers are required.

Hiding the tab keeps the selected game mounted and mutes its media. Returning
restores the requested mute setting and resets the watchdog baseline. Capture
and Bluetooth permissions still follow their own visibility rules. Browsers can
freeze or discard hidden tabs, and game servers may expire idle connections.

Setting `canvasRuntime.active: false` stops input/animation and mutes media
immediately, requests a bounded checkpoint, then terminates the worker. Returning
creates a fresh instance that restores its checkpoint. Page blur clears keyboard/pointer state;
gamepad snapshots are neutral outside the active focus region.

Status notifications are `loading`, `ready`, `inactive` and `error`. A trap,
failed import, failed fetch or unresponsive guest stays local to that host.

Defaults: 32 MiB downloaded WASM, 128 MiB prepared-artifact cache, 128 outstanding
RPC calls, 16 MiB RPC messages and 256 host resource handles. Worker sessions
split handle capacity between worker drawing/WASI and page media. Override
budgets with `canvasRuntime.limits`. A visible-page watchdog terminates a worker
after two seconds without an event-loop heartbeat; asynchronous host waits keep
heartbeats running. Startup has a separate ten-second responsiveness allowance.
These bounds protect page responsiveness; they are not process-level memory or
GPU isolation.

Existing trusted integrations can explicitly select
`canvasRuntime.execution: "main-thread"`. This is never an automatic fallback.
Legacy OpenUI execution remains on its existing path. Value-based custom WIT
imports use RPC and their original per-session factory signal; custom resource
constructors require the trusted compatibility backend. Host JavaScript and
custom import implementations remain trusted code.

## Fullscreen, sound and controllers

`useFullscreen(elementRef)` returns `supported`, `active`, `request`, `exit` and
`error`. Bind buttons directly to its callbacks, and pass the same target as
`canvasRuntime.fullscreenTarget` to include surrounding overlays. This preserves
browser user activation. Guest `fullscreen.request()` uses the same target but
may be rejected when no transient activation remains; show that result rather
than pretending fullscreen succeeded. Browser exits update guest-visible state.

Hosts can mute guests with `canvasRuntime.muted` and call
`controls.current?.unlockAudio()` from a trusted click. Guest mute settings
still apply. Inactive guests cannot retain audible video or audio.

`gamepad.snapshot()` supplies normalized axes/buttons and connection metadata.
The host samples it on presentation frames and clears it on disconnect or focus
loss. `deadzone` from `@druid-ui/client/game` helps normalize analog controls.
Keep keyboard/touch alternatives. Controller exposure is subject to browser
privacy and activation rules; haptics are not included.

## Finding and extending the implementation

[`packages/host/src/bridge/README.md`](../packages/host/src/bridge/README.md) maps the boundary. Component preparation,
WIT adapters, resource ownership and worker RPC live under `bridge/`. Each OpenUI definition and its React renderer share a file in
`packages/host/src/components/`. Keep lifecycle detection independent of individual capabilities.

Run `npm test`, `npm run test:games`, `npm run test:game-interop`,
`npm run test:game:browser`, existing canvas browser verification, example builds
and packed-package verification. The examples index links focused walkthroughs.

Browser checks use Chrome's native GPU backend on macOS. Linux CI uses
SwiftShader; set `DRUID_SOFTWARE_GPU=1` to force it elsewhere. On macOS, concurrent
worker WebGL initialization can stall inside SwiftShader's context creation;
the watchdog still terminates that worker rather than changing execution modes.

### Scrolling from an OpenUI guest

A document can declare an ordinary scrolling region, for example
`ScrollView("notes", "vertical", [Text("First note"), Text("Second note")])`
in a library that registers Text and the browser components. With an allocated
height the browser scrolls the content normally. Import `druid:openui/scroll`
in the guest world to read `metrics("notes")` and
call `scroll-to("notes", x, y)`. Both methods return CSS-pixel dimensions,
content extent and the actual clamped offset. IDs resolve within one guest.
A fourth argument of `true` gives each child one viewport and lets the guest
drive scrolling. A Pointer region can name a ScrollView as its final coordinate
reference so a captured drag retains stationary coordinates while its UI moves.

For example, a Rust reader can advance one screen from its Next action.
Read the dimensions when handling the action, after the document has mounted.

```rust
let view = scroll::metrics("notes")?;
let actual = scroll::scroll_to("notes", view.x, view.y + view.height)?;
let at_end = actual.y + actual.height >= actual.content_height;
```

### Child activity

`CanvasApp(id, url, width, height, label, fill, activity, statusAction)` accepts
optional trailing arguments. The host accepts `label` for compatibility. Fill
uses the allocated container. An omitted activity mounts normally. An explicit
activity of `inactive`, `standby`, or `active` releases, prepares, or runs a child.
The named action receives `{id, status}` with loading, standby-ready, ready,
inactive or error.

On cross-origin isolated pages up to two neighboring games can draw directly
into their own canvases and park their workers after a few animation frames.
The host blocks media, tools, external requests and persistent writes during
standby. Selection wakes the original worker and enables normal capabilities.
A failed standby can start fresh on selection. Without shared memory (or when
the standby budget is full), the host prepares the component and defers guest
execution until selection. The embedding document can supply its own background.

## Pinned content providers

The host sets `connections.providerBaseUrl` to the trusted Core Apps endpoint
and `connections.consumerId` to the current App ID. A game imports
`druid:apps/providers@0.1.0` and passes an approved App ID, published revision,
qualified interface and signature digest to `connect-at`. The bridge checks
the metadata again after consent, verifies the component hash and mounts its
hidden Canvas. Use `describe` for the UTF-8 envelope and `process-batch` for
a bounded entity request. Release each returned handle once.

The connection table belongs to a single session. It permits up to sixteen
distinct providers and two dependency edges below the root. Repeated placements
can share a handle. Every new edge requires confirmation. Closing the parent
cancels the mounted children and pending calls. Connected Apps still receive
only registered capability denials and a separate cache partition.

For a synchronous `druid:world-brush/provider@0.1.0` App, pass an explicit
revision or `latest` to `connect-at`. The bridge checks the revision again
after confirmation. `describe` returns JSON with `appId`, `revision` and
`pin` (component SHA-256). Release the handle after reading it. The game
verifies this identity against its own approvals and executes the brush
in its sandbox. No Canvas mounts for this connection.
