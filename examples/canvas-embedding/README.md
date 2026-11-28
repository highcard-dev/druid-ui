# OpenUI overlays over an independent canvas app

```sh
npm run dev --workspace=druid-canvas-embedding
```

The parent embeds its OpenUI document in `app.wasm`. Its `CanvasApp` loads
`game.wasm`, built from the adjacent Breakout starter's unchanged Rust guest.
The static overlay demonstrates click-through controls with no game state or
command bridge. Each artifact has its own lifecycle, resources and cancellation.

`./game.wasm` resolves against the parent's `client/app.wasm` URL. Both files are
served independently. Remote children need CORS permission; child downloads omit
credentials unless the trusted host supplies `fetchCanvasResource`. Reload the
parent or change/version the child URL when a remote child changes.
