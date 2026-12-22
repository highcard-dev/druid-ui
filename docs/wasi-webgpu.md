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
```

The browser check renders a green triangle on black for 150 frames in each execution mode. It waits for the queue and checks the center pixel. The fixture contains no pre-created JS device or pipeline.

## Scope and maintenance

The binding uses @wasi-gfx/wasi-gfx-shim 0.1.0 with local support for canvas acquisition, async pipeline creation, device loss, uncaptured errors and queue completion. The host limits tracked device allocations per session. The shim also creates transient resources such as texture views internally. Treat the proposal as experimental. The browser test covers the rendering path only. Feature support depends on the adapter. The [Sunwake component](../examples/bevy) runs Bevy in the guest through a custom wgpu backend. Druid provides the canvas and browser services. The host includes no engine, desktop window system or general WASI process environment.

JCO 0.23.0 generates a timer that can leave ready tasks waiting for the next poll. The host transpiler now schedules an earlier tick when the component receives an event. JCO still handles readiness, cancellation, locks and the fallback timer for predicates without events. The generated scheduler is version-sensitive. When changing JCO, inspect the generated code, run the async tests and repeat the browser test. The host build includes the scheduler source in its transpiler cache key.
