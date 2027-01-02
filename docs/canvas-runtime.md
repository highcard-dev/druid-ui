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
