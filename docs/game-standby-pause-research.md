# Generic game prewarming and standby

Research date: **2026-11-25**. Research only: no runtime changes. Scope: Druid's capability-contained WASM components in dedicated browser workers, using the existing JCO/native-async/JSPI pipeline. Recommendations below are architectural conclusions, not claims that the proposed integration has already passed interoperability tests.

## Decision

**Separate guaranteed silence, execution parking, and the preview image.** They are three different problems. Do not implement standby by setting the game's mute setting or withholding animation frames alone.

Recommended direction:

1. Make **host-enforced silent standby** unconditional, from before guest initialization.
2. Prefer **whole-worker parking with `Atomics.wait`** for the requested reliable same-instance pause when a main/worker shared control buffer is available. It freezes the calling worker agent after a safe point, including generated glue, independently of the guest language. It still cannot interrupt guest code that never reaches that point. The isolated local primitive probe below passed; full Druid integration remains unproved. [ECMAScript `Atomics.wait`](https://tc39.es/ecma262/2025/multipage/structured-data.html#sec-atomics.wait).
3. Research a **closed execution gate** for the existing JCO pipeline as the compatibility lane without shared-memory headers. Gating only animation promises does not establish quiescence; do not silently substitute this lane until its all-entry audit passes.
4. If a lane has not proved quiescence, call it preparation/prewarming rather than a paused instance. **Terminate on a missed deadline**, retain a captured preview if available, and recreate on selection. This fallback cannot promise same-instance resumption. The standard Worker interface exposes termination and messaging, but no application-controlled pause/resume method. [HTML Worker interface](https://html.spec.whatwg.org/multipage/workers.html#the-worker-interface).

There is no evidence here for a universally available browser API that safely preempts and later resumes arbitrary running WASM at any instruction. Druid can make this generic **inside its controlled runtime and import boundary**, without changing each game's source; arbitrary JavaScript games and uncontrolled custom imports require a different security assessment.

## Options

| Approach | Same instance? | What actually stops? | Deployment/support | Assessment |
| --- | --- | --- | --- | --- |
| Gate animation/input only | Yes | Those deliveries; other continuations remain possible | Existing Druid mechanisms | Insufficient as a general pause guarantee |
| Gate every guest entry/resumption through the JSPI/JCO runtime | Yes | Guest work after all paths have reached a controlled boundary | Uses the existing JSPI requirement; JCO integration must be proved | Unproved compatibility candidate; cooperative and audit-dependent |
| Synchronous worker `Atomics.wait` using main/worker shared control memory | Yes | The entire calling worker agent while waiting | Shared-memory deployment requirements; feature-test real sharing and waiting | Preferred strong-pause candidate; local primitive verified, Druid integration pending |
| Insert metering/safe points into WASM | Potentially | Instrumented execution at inserted checks | Build/transpile changes; cross-language and component-async proof needed | Later option if stronger interruption is required |
| Terminate, retain preview, recreate | No | Worker execution; separately release external media/resources | Standard Worker API | Reliable stop fallback, with restart cost |
| Hide canvas/iframe or depend on browser background throttling | No guarantee | Browser-dependent scheduling | No application pause contract | Reject for correctness |
| Native Wasmtime fuel/epoch yielding | Yes with its async configuration | Instrumented execution in Wasmtime | Native engine feature, not browser WebAssembly API | Useful reference, not a drop-in browser solution |

The distinctions follow from JSPI's stack suspension model, ECMAScript's agent suspension model, the HTML Worker surface, Binaryen's transformation, and Wasmtime's interruption mechanisms. [JSPI design](https://github.com/WebAssembly/js-promise-integration/blob/main/proposals/js-promise-integration/Overview.md), [ECMAScript waiting](https://tc39.es/ecma262/2025/multipage/structured-data.html#sec-suspendthisagent), [Workers](https://html.spec.whatwg.org/multipage/workers.html#the-worker-interface), [Binaryen Asyncify source](https://github.com/WebAssembly/binaryen/blob/main/src/passes/Asyncify.cpp), [Wasmtime interruption](https://docs.wasmtime.dev/examples-interrupting-wasm.html).

## What the current code provides

The worker currently has an activity flag and deactivation path; the animation adapter cancels pending frames and has a one-way pause. Session disposal eventually terminates the worker. These are useful disposal mechanisms, not a resumable standby protocol. WASI clocks/timers use browser time and timers. [Worker execution](../packages/host/src/bridge/worker/execution.worker.ts), [animation](../packages/host/src/bridge/capabilities/animation.ts), [session](../packages/host/src/bridge/session.ts), [WASI bindings](../packages/host/src/bridge/capabilities/wasi.ts).

Generated JCO code in the local verification artifact contains microtask scheduling, async task resumption, cancellation and callback machinery. The loader instantiates generated code normally. Consequently, a wrapper around only public lifecycle exports or only Druid WIT promises is **not yet evidence** that every internal core-WASM entry is stopped. Include resource destructors, canonical post-return functions and finalization paths in that audit. [Component loader](../packages/host/src/bridge/component.ts). The generated `.verification/p0-interop/rust.js` is local inspection evidence, not a stable public API.

## Reliable silence must belong to the host

Existing canvas audio buffer/spatial/worklet outputs pass through media focus; video elements receive focus policy before their source is assigned. The current focus path uses a connected master gain and combines focus/mute behavior; guest-facing `resume` and `play` still invoke browser playback methods. Preserve the useful routing boundary, but add a **separate, sticky standby policy** that guest calls cannot clear. [Media focus](../packages/host/src/bridge/capabilities/media-focus.ts), [audio](../packages/host/src/bridge/browser/audio.ts), [video](../packages/host/src/bridge/browser/video.ts).

Recommended invariants:

- Before initialization, keep every guest output disconnected from an audible destination; force media elements muted and paused. Include AudioWorklets, spatial audio, video audio and outputs created later. Custom imports must obey the same policy or be disallowed for silent prewarming.
- Permit audible routing only when the instance is active, sound has been unlocked, and user mute is off. A guest's own mute/resume/play requests cannot grant that permission.
- Suppress or defer playback requests during standby with bounded bookkeeping. Avoid silently scheduling an unbounded backlog that bursts on activation.
- Suspend owned AudioContexts and pause media for resource savings; disconnect/deny output independently. Await suspension before reporting resource quiescence.

Parking the game worker cannot stop a main-thread audio graph, media playback, or a separate AudioWorklet rendering thread. Web Audio explicitly allows already-processed blocks to reach the destination during `suspend()`, and stops AudioWorklet processing while the context is suspended. Thus suspension after sound starts cannot establish “silent since initialization.” Initial output denial is the essential stronger invariant. [Web Audio suspension](https://www.w3.org/TR/webaudio-1.0/#dom-audiocontext-suspend).

## Whole-worker parking

`Atomics.wait` blocks the calling agent; `Atomics.waitAsync` does not. A parked worker cannot handle a `postMessage` asking it to resume. The main thread must update and notify shared control memory itself. Keep that memory private to the trusted bridge, never expose it through guest linear memory or imports. [ECMAScript wait/notify algorithms](https://tc39.es/ecma262/2025/multipage/structured-data.html#sec-atomics.wait).

The conceptual protocol is a state/epoch checked in a loop: while the control state remains parked, wait for that exact state; activation stores a new state and notifies. State checks handle notification races. A timeout must recheck and remain parked, not grant guest execution. This is a design inference from the algorithms, requiring race tests.

Parking must happen in a trusted worker task after the allowed guest work reaches a boundary. It does not retract GPU commands, stop other workers, or preempt a WASM loop that never yields. Maintain an external termination deadline and explicit parked acknowledgment. The heartbeat watchdog must recognize a verified intentional park rather than mistake it for a hang; guest-controlled claims are insufficient.

Normal browser sharing of `SharedArrayBuffer` is gated by cross-origin isolation and agent-cluster rules. Test successful sharing between the actual controller and worker, not just existence of a constructor or shared `WebAssembly.Memory`. A worker-private shared buffer is not a replacement for a controller-writable wake channel. [HTML structured serialization](https://html.spec.whatwg.org/multipage/structured-data.html#structuredserializeinternal), [Chrome shared-buffer deployment guidance](https://developer.chrome.com/blog/enabling-shared-array-buffer/).

An isolated renderer iframe is a possible deployment boundary. **Document-Isolation-Policy** proposes per-document isolation without imposing top-level COOP/COEP; an isolated frame may communicate with a nonisolated parent through ordinary messaging while keeping its SAB inside its own worker subtree. The inspected Chrome announcement states initial desktop support in Chrome 137; that announcement does not prove current Safari/Firefox/mobile compatibility. The WICG document is a draft community report, not a W3C Standard. Treat this as a feature-detected optional deployment lane and verify embedded media, authentication and cross-origin assets. [Chrome announcement](https://developer.chrome.com/blog/document-isolation-policy), [DIP draft](https://wicg.github.io/document-isolation-policy/).

## Closed JSPI gate without shared memory

JSPI suspends a WASM invocation around a promise-returning imported operation; it does not freeze the worker event loop. Unrelated microtasks and callbacks can still run. [JSPI design](https://github.com/WebAssembly/js-promise-integration/blob/main/proposals/js-promise-integration/Overview.md).

For Druid, a generic gate is plausible because browser access is capability-mediated. Before claiming it works, prove that closing the gate prevents **every route into guest code**: exported lifecycle/input calls, completed host operations, native async callbacks, poll/resource methods, JCO's scheduler, post-return cleanup and finalizers. Track in-flight work and acknowledge standby only after no uncontrolled entry remains. Gate late HTTP/storage/tool replies with an instance epoch, and bound pending completions rather than endlessly enqueue them.

Do not replace a native async ABI with an incompatible promise wrapper. Some generated core exports have synchronous return requirements. Integrating with JCO's actual scheduling/core-entry seam, or holding completions before they reach it, needs proof across all four languages. No successful all-entry audit was completed by this research.

## First frames and a stable preview

Use the **real allocated viewport dimensions and DPR** during prewarming. A fixed landscape poster cannot faithfully preview a portrait-sized live instance. Keep preview identity tied to artifact version, CSS dimensions and DPR; invalidate it after a relevant resize. This is the recommended presentation policy, not a WASM ABI change.

Grant a bounded number of frames plus a wall-time/submission/resource budget. A draw call is not a frame: games may issue several batches and GPU submissions before completing one frame. Do not park synchronously inside the first drawing import and assume pixels appeared. OffscreenCanvas placeholder updates occur during worker event-loop rendering steps. `transferToImageBitmap()` replaces the source bitmap with a blank one, so it cannot be used as a harmless snapshot. [HTML OffscreenCanvas](https://html.spec.whatwg.org/multipage/canvas.html#the-offscreencanvas-interface).

Prefer proving a non-destructive `createImageBitmap(surface)` capture at the correct completed-frame boundary, with a separate host-owned preview layer. The API creates bitmap copies; validate the actual OffscreenCanvas/context path, origin cleanliness and capture timing rather than relying on type support alone. Keep that layer until the first resumed live frame is ready. Close discarded bitmaps. [HTML ImageBitmap creation](https://html.spec.whatwg.org/multipage/imagebitmap-and-animations.html#dom-createimagebitmap).

WebGPU has an independent queue timeline: submitted work can continue after JavaScript stops. A completion fence can establish readiness, not undo submitted work. Test WebGL buffer preservation and WebGPU completion explicitly before trusting captures; retain submission/resource limits and reject a guest that cannot produce a bounded preview. [WebGPU timelines and queue](https://www.w3.org/TR/webgpu/#programming-model).

## Time and side effects

No execution while parked does not mean the next resumed frame sees zero elapsed time. Wall clocks, absolute deadlines and already-started external operations need deliberate semantics. Keep WASI wall-clock truthful; define timer behavior and any game/presentation clock separately. Existing games that compute physics directly from real elapsed wall time may jump after resume without a compatible runtime clock policy. Do not silently redefine a standard clock as frozen time merely to hide this.

Prewarming also executes initialization. Without a host policy it may issue HTTP requests, write saves or call tools before selection. Classify permitted preload operations and hold user-visible/expensive effects; cancellation does not roll back a committed save or remote operation. These are runtime policy requirements even with a perfectly parked worker.

## Instrumentation is a separate project

Asyncify rewrites WASM to unwind/rewind its stack around selected operations; it requires runtime integration and correct instrumentation of relevant paths, including indirect calls. It does not by itself insert periodic pause checks into an import-free infinite loop. A generic instruction-budget lane would need explicit safe points at loop backedges/call paths, coverage of initialization/start functions, and tests with native async/component adapters. [Binaryen Asyncify implementation](https://github.com/WebAssembly/binaryen/blob/main/src/passes/Asyncify.cpp), [Emscripten Asyncify/JSPI documentation](https://emscripten.org/docs/porting/asyncify.html).

Wasmtime demonstrates fuel and epoch interruption with resumable async yielding, but those are features of that engine's compilation/runtime configuration. They do not add fuel/epoch control to the browser's native WebAssembly objects. [Wasmtime interruption](https://docs.wasmtime.dev/examples-interrupting-wasm.html), [Wasmtime configuration](https://docs.wasmtime.dev/api/wasmtime/struct.Config.html).

## Required proof before implementation acceptance

1. **Execution:** real Rust, TypeScript, C and Zig components through pinned JCO/JSPI; async initialization, resource methods, callbacks, pending timers, concurrent host completions and generated cleanup. Verify counters/state cannot advance after acknowledged park and the same instance continues afterward. Include finalization and cancellation while parked.
2. **Silence:** attempt playback during initialization and standby through every audio/video/worklet route, including repeated guest resume/play calls and new outputs. Verify the destination graph and measurable output, independently of autoplay restrictions. Verify context suspension and no burst on activation.
3. **Frames:** Canvas 2D, WebGL and WebGPU produce a real viewport-matched captured image; park does not leave blank pixels; no format change at selection; preserve the layer until a fresh live frame. Exercise DPR/orientation changes and capture failures.
4. **Races:** resume before the worker actually waits; repeated park/resume; queued/stale RPC replies; disposal while blocked; watchdog behavior; bounded memory/handles/queues. External termination remains possible.
5. **Hostility:** infinite loop before the first frame, endless microtasks, excessive GPU submissions, stalled imports and resource exhaustion. Missed safe-point deadlines must terminate locally without disabling feed navigation.
6. **Deployment:** actual supported desktop/mobile browsers, both isolated and nonisolated hosting, iframe embedding, CORS media, storage and authentication. Test real SAB transfer/wakeup where enabled; no browser security flags. Measure standby CPU, memory and GPU cost rather than assume “paused” means free.
7. **Time/effects:** no enormous physics delta or timer burst after activation under the documented policy; no unwanted tool/playback/save effect during prewarming. Test external completion after disposal.

Product claims must follow the invariants actually implemented and tested. The proposed baseline is **no audible route for standby instances**, bounded preparation, a frozen captured preview when available, and termination of guests that cannot enter the supported paused state; the current code does not yet implement this full baseline. Same-instance generic pause remains a capability to prove, not an existing browser guarantee.

## Local primitive experiment

Executed on **2026-11-25** through the in-app browser, reporting Chrome **157.0.0.0** on macOS. This was a standalone research fixture, not the Druid host or a compiled game. It used real core WASM, a dedicated worker, and browser APIs without browser security overrides. Local fixture/evidence files are in `.verification/standby-research/`; this report is the durable summary.

The isolated route served `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. The control route served neither header.

| Probe | Observed result | What it establishes |
| --- | --- | --- |
| Core WASM calls a synchronous host import which parks using `Atomics.wait` | For 300 ms the timer counter remained 11; a queued microtask and queued worker message both remained unprocessed. The page recorded 60 heartbeat ticks. After main-thread store/notify, the same WASM invocation returned 2 and both queued operations executed once. | This worker agent was blocked, while the page remained responsive and the WASM stack/state survived. |
| Real JSPI suspension before the park, using an async `WebAssembly.Suspending` import and `WebAssembly.promising` export | Same frozen counters; 61 page heartbeat ticks; same-instance return value 2 after notify. | The primitive coexists with this basic native JSPI suspension/resumption path. |
| Three timed Canvas 2D updates followed by `createImageBitmap` | A 390×844 bitmap reached the host before park. Source readback after capture remained opaque blue. | This simple capture preserved the source bitmap and retained the correct dimensions; it does not establish OffscreenCanvas placeholder presentation or GPU capture. |
| Constant source rendered with `OfflineAudioContext`, disconnected master output | Maximum rendered amplitude 0. | The synthetic disconnected graph produced silence without depending on autoplay. |
| Same offline graph with a connected master gain set to zero before rendering | Maximum rendered amplitude 0. | The synthetic gain gate also produced silence. This does not validate all Druid audio/video/worklet routes. |
| Nonisolated page creates a shared `WebAssembly.Memory` buffer and attempts worker sharing | `crossOriginIsolated` false; global `SharedArrayBuffer` unavailable; worker `postMessage` threw `DataCloneError`. | Obtaining a shared buffer privately does not bypass the sharing requirement in this environment. |

These observations support choosing the whole-worker primitive for the next proof. They **do not** establish complete Rust/TypeScript/C/Zig component interoperability, closed host-side resource behavior, race-free production parking, mobile/browser coverage, or a first-few-presented-frames guarantee. No production SDK/runtime code was changed by this research.

## Proposed next proof

Implement an isolated interoperability fixture before changing feed behavior: **host output denied → initialize at the real viewport size → permit a bounded preview → capture → park → select → wake**. Verify the existing four-language component fixtures, every media route and disposal races. Keep at most one warmed next instance under a resource budget. A game that misses the capture/park deadline is terminated and remains a preview/restart candidate.

This needs bridge/runtime work and deployment support, but does not require adding a pause function to every game's source. On hosts without a verified strong-pause lane, retain preparation-only prefetch or captured-preview/recreation; do not describe a still-running instance as paused.
