# WASI WebGPU on Druid

The host accepts the [WASI WebGPU proposal](https://github.com/WebAssembly/wasi-webgpu/tree/6a776bada0b66d3dbf9da304a49ff2947ce4e1f8) alongside the existing batched Druid graphics API. It works in a canvas worker and in the trusted main-thread host. Existing apps keep their current WIT and frame loop.

## Build a canvas guest

Use the SDK's WIT dependencies and add these imports to the guest world.

```wit
import wasi:webgpu/webgpu@0.3.0-rc.2;
import druid:openui/gpu-surface;
```

The first import supplies WebGPU devices, queues, encoders, textures and pipelines. The second takes the canvas handle passed to the guest's init method and returns an upstream gpu-canvas-context. A compute-only guest can omit the surface import. Use one graphics backend per canvas. Device and texture handles belong to the instance that created them. Release temporary resources after each submission and destroy devices when finished.

See the [working Rust guest](../tests/wasi-gpu/src/lib.rs) for adapter acquisition, async pipeline creation, drawing and completion. Choose instancing when objects share geometry. Use bundles for commands that can be replayed. Keep Druid's batched interface available for many unrelated draws. Individual component calls incur overhead on each crossing.

## Verify

Use the repository's Node toolchain, Rust with wasm32-unknown-unknown, wasm-tools on PATH and Chrome with WebGPU and JSPI support. From the repository root run

```sh
npm ci
npm run build
npm test
bash tests/wasi-gpu/build.sh
node tests/wasi-gpu/verify.mjs
npx playwright install webkit
BROWSER=webkit node tests/wasi-gpu/verify.mjs
```

The browser check displays red, then a green triangle on black. It verifies both center pixels in order in worker and main-thread modes. WebKit snapshots can lag a frame, so the test samples each color with a bounded retry. A single blank screenshot cannot establish a presentation failure. The check also removes WebGPU from the worker while leaving it enabled on the page and verifies the error message. The fixture contains no pre-created JS device or pipeline.

JSPI and WebGPU are independent requirements. Druid checks WebAssembly JSPI before preparing the client. A failure at this stage also prevents main-thread execution. For a canvas worker, check WebGPU in the worker itself. A GPU exposed by the page does not guarantee one in the worker.

## Scope and maintenance

The binding uses @wasi-gfx/wasi-gfx-shim 0.1.0 with local support for canvas acquisition, async pipeline creation, device loss, uncaptured errors and queue completion. The host limits tracked device allocations per session. The shim also creates transient resources such as texture views internally. Treat the proposal as experimental. The browser test covers the rendering path only. Feature support depends on the adapter. The [Sunwake component](../examples/bevy) runs Bevy in the guest through a custom wgpu backend. Druid provides the canvas and browser services. The host includes no engine, desktop window system or general WASI process environment.

The host passes Jco’s generated files through unchanged. Jco owns scheduling, readiness and cancellation. The transpiler cache key includes the pinned Jco version and Druid’s worker source. Run the async and browser tests when upgrading Jco.

The Rust backend reads features and limits once per adapter and once per device. It keeps the two snapshots separate because a device can expose fewer capabilities than its adapter. Creating a replacement device reads its own capabilities.
