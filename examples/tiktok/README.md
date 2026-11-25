# TikTok-style game feed

A Rust OpenUI guest hosts three full-screen canvas games. Each card carries a navigation knob. Drag it to switch games, or touch the game itself to play.

![Druid game feed](docs/mobile.jpg)

## Run

Install Node.js 24+, npm and stable Rust, then run from the repository root:

```sh
rustup target add wasm32-unknown-unknown
npm ci
npm run build
npm run dev --workspace=druid-tiktok-example
```

```sh
npm run build --workspace=druid-tiktok-example
npm run preview --workspace=druid-tiktok-example
```

Vite builds Breakout from starter-game, Invaders from browser-apis and Orbit Arena from gamepad. Each remains a separate named WASM file. The Rust parent ships its own embedded OpenUI document. Relative deployment paths are supported.

## Controls

- Drag the knob up or down. The card follows your finger. Release past the threshold to switch, or drag back to cancel.
- Use the arrow buttons, scroll over the knob, or focus it and press Arrow Up/Down or Page Up/Down. Game keys and gestures go to the selected game.
- In Breakout, drag to move the paddle. Invaders supports holding movement and fire with separate fingers. In Orbit Arena, drag to move and the game fires automatically.
- Sound starts muted. Use the sound and fullscreen buttons in the upper corner. The reload button fetches the selected game again.

## Runtime and saves

The entry point loads `feed.wasm`, a Rust OpenUI parent. Its document lays out
three full-height Viewports in a ScrollView. Each page carries an independent
CanvasApp and a knob painted by the parent. Rust receives typed pointer and
keyboard events, moves the scroll container, and updates child activity after
the transition settles. The host owns sound permission and fullscreen buttons.

On a cross-origin isolated page, each adjacent game starts silently at the
card’s actual size. Its worker parks after the first few animation frames. The
canvas stays mounted, so selecting the card wakes the same game. Scrolling
uses the game’s own pixels throughout. Audio, input and save writes are
enabled only for the selected game. Games that need a restricted capability
during startup can retry on selection.

Vite sends `Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp` in development and local preview.
Serve the same headers over HTTPS (or localhost) for live standby in production.
On other hosts the feed prepares adjacent artifacts and launches each game
on selection. A cold card shows its background until the game draws. Load
failures expose Retry and Next.

Each game checkpoints during play and when leaving the card. Returning restores its last committed save from IndexedDB on this origin.

Child WASM downloads omit credentials by default. Remote servers must allow CORS. See the [runtime guide](../../docs/canvas-runtime.md) for fetch configuration and resource budgets.

## Verification and recovery

Use a JSPI/OffscreenCanvas-capable browser. Missing GPU, controller or fullscreen capabilities are reported by the relevant game/host; no controller is required. Workers protect page responsiveness but do not provide process-level or GPU isolation.

```sh
npm run test:games
npm run test:game:browser
node scripts/verify-standby-browser.mjs rust typescript
```

The browser checks exercise worker parking, input, saves, and both hosting modes. With the pinned native toolchains installed, omit the language arguments to include C and Zig. To exercise a failed download, append `?broken` to the example URL and advance to Invaders. You can retry or skip to Arena.
