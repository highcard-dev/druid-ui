# Browser interfaces

These definitions describe the guest ABI. Import only interfaces implemented by your target host. WebSocket and Bluetooth require the platform bridge or a custom host. Check hardware and permissions at runtime.

## animation.wit

```wit
package druid:openui;

interface animation {
    /// Browser timestamp in milliseconds. Suspends without blocking the UI.
    next-frame: async func() -> result<f64, string>;
    now: func() -> f64;
}
```

## audio-capture.wit

```wit
package druid:openui;

/// SDK extension using Web Audio. No processing starts until explicitly opened.
interface audio-capture {
    use media-stream.{media-stream-track};
    record pcm-block { sample-rate: u32, samples: list<f32> }
    resource pcm-reader {
        /// Returns none when the bounded mono sample queue is empty.
        read: async func() -> result<option<pcm-block>, string>;
    }
    open: async func(track: borrow<media-stream-track>) -> result<pcm-reader, string>;
}
```

## audio.wit

```wit
package druid:openui;

/// Browser Web Audio. PCM stays binary, decoded buffers stay in the host.
interface audio {
    record point3 { x: f32, y: f32, z: f32 }
    record listener { position: point3, forward: point3, up: point3 }
    record spatial-source { position: point3, ref-distance: f32, max-distance: f32, rolloff: f32 }
    record voice-update { voice: u32, position: point3, gain: f32 }
    open: func(sample-rate: option<f32>) -> result<u32, string>;
    /// Invoke from a user gesture to satisfy browser autoplay policy.
    resume: async func(context: u32) -> result<_, string>;
    suspend: async func(context: u32) -> result<_, string>;
    time: func(context: u32) -> result<f64, string>;
    create-buffer: func(context: u32, channels: u32, frames: u32, sample-rate: f32) -> result<u32, string>;
    write-channel: func(buffer: u32, channel: u32, samples: list<f32>, offset: u32) -> result<_, string>;
    decode: async func(context: u32, encoded: list<u8>) -> result<u32, string>;
    /// Schedule on the audio clock, not a UI timer. Returns a stoppable voice.
    play: func(context: u32, buffer: u32, when: f64, gain: f32, looping: bool) -> result<u32, string>;
    /// World-space listener. Supply the same coordinate units as spatial sources.
    set-listener: func(context: u32, listener: listener) -> result<_, string>;
    /// Equal-power spatial playback with inverse-distance attenuation. Gain and
    /// panner nodes are reused; at most 64 scheduled/playing buffer voices per context.
    play-at: func(context: u32, buffer: u32, when: f64, gain: f32, looping: bool, source: spatial-source) -> result<u32, string>;
    /// Batched moving-source updates; every voice must be spatial and belong to
    /// this context. The entire batch is validated before changing any source.
    update-voices: func(context: u32, updates: list<voice-update>) -> result<_, string>;
    stop: func(voice: u32) -> result<_, string>;
    /// Load a standalone DSP WASM module in an AudioWorklet. Exports memory and
    /// process(frames, channels, sample_rate); planar f32 output starts at byte 0.
    /// Module must preallocate enough memory; no WASI, imports, allocation or growth in process.
    /// Resume the context first. Resolves only after the worklet initializes.
    start-processor: async func(context: u32, wasm: list<u8>, channels: u32) -> result<u32, string>;
    close: func(object: u32) -> result<_, string>;
}
```

## canvas-client.wit

```wit
package druid:openui;

/// A canvas application owns its state and starts background animation after init returns.
interface canvas-client {
    /// The host has mounted and measured this surface before initialization.
    init: async func(surface: u32);
}
```

## canvas.wit

```wit
package druid:openui;

/// Browser-local Canvas 2D. Handles belong to one UI instance, not the document.
interface canvas {
    record metrics { css-width: f32, css-height: f32, pixel-ratio: f32, backing-width: u32, backing-height: u32 }
    record rect { x: f32, y: f32, width: f32, height: f32 }
    record painted-rect { bounds: rect, color: string }
    record point { x: f32, y: f32 }
    record text { value: string, at: point, font: string, color: string }
    record circle { center: point, radius: f32 }
    record arc { center: point, radius: f32, start: f32, end: f32, counterclockwise: bool }
    // Begin Web IDL (scripts/web-standards.mjs)
    enum alignment { start, end, left, right, center }
    // End Web IDL
    /// Width in the current drawing coordinate system.
    measure-text: func(surface: u32, font: string, value: string) -> result<f32, string>;
    variant draw-command {
        circle(circle), arc(arc), text-align(alignment),
        clear(rect), fill-rect(painted-rect), stroke-rect(painted-rect),
        begin-path, move-to(point), line-to(point), close-path,
        fill(string), stroke(string), line-width(f32), fill-text(text), save, restore,
    }
    /// Matches a BrowserCanvas surface ID. Width/height are backing pixels.
    open: func(id: string, width: u32, height: u32) -> result<u32, string>;
    resize: func(surface: u32, width: u32, height: u32) -> result<_, string>;
    /// Read layout dimensions without changing the backing store or acquiring a context.
    get-metrics: func(surface: u32) -> result<metrics, string>;
    /// One synchronous crossing per batch; no JSON and no React state updates.
    draw: func(surface: u32, commands: list<draw-command>) -> result<_, string>;
    /// Packed x,y,width,height tuples: avoids per-command record/variant allocation.
    fill-rects: func(surface: u32, rectangles: list<f32>, color: string) -> result<_, string>;
    write-pixels: func(surface: u32, rgba: list<u8>, width: u32, height: u32, x: s32, y: s32) -> result<_, string>;
    /// Explicit readback; avoid it in a rendering loop.
    read-pixels: func(surface: u32, x: s32, y: s32, width: u32, height: u32) -> result<list<u8>, string>;
    close: func(surface: u32) -> result<_, string>;
}
```

## client.wit

```wit
package druid:openui;

interface client {
    /// Called once after the host imports are ready.
    init: async func();
    /// Params contains the JSON-encoded parameters of a named OpenUI action.
    handle-action: async func(action: string, params: string);
}
```

## clipboard.wit

```wit
package druid:openui;

/// Optional Canvas capability. No ambient clipboard reads.
interface clipboard {
    /// Call once from a copy button or shortcut. May fail under browser policy.
    write-text: async func(text: string) -> result<_, string>;
    /// Enable only while editing a guest field. Disable on blur or submit.
    set-paste-enabled: async func(enabled: bool) -> result<_, string>;
}

/// Export alongside clipboard when accepting user-initiated plain-text paste.
interface clipboard-events {
    on-paste: async func(text: string);
}
```

## game.wit

```wit
package druid:openui;

/// Optional checkpoint hook. The host waits at most 500 ms before disposal.
interface game-session {
    enum suspend-reason { inactive, hidden, reload, dispose }
    suspend: async func(reason: suspend-reason);
}

/// Browser presentation remains separate from portable clocks, random and saves.
interface fullscreen {
    record status { supported: bool, active: bool }
    state: func() -> status;
    request: async func() -> result<_, string>;
    exit: async func() -> result<_, string>;
}

interface gamepad {
    record button { value: f32, pressed: bool, touched: bool }
    record state {
        index: u32,
        id: string,
        mapping: string,
        timestamp: f64,
        axes: list<f32>,
        buttons: list<button>,
    }
    /// Empty when disconnected, inactive, or outside the host's focus region.
    snapshot: func() -> list<state>;
}

/// Exclusive relative mouse input for a Pointer region in this guest.
interface pointer-lock {
    record status {
        supported: bool,
        active: bool,
        region: option<string>,
    }
    /// Worker guests receive a snapshot each animation frame.
    state: func() -> status;
    /// Requires user activation. The built-in Canvas region is "canvas".
    request: async func(region: string) -> result<_, string>;
    /// Releases only this guest's lock. Escape can also release it.
    exit: async func() -> result<_, string>;
}
```

## gpu-surface.wit

```wit
package druid:openui;

/// Acquire the browser context of an existing guest-owned canvas.
interface gpu-surface {
    use wasi:webgpu/webgpu@0.3.0-rc.2.{gpu-canvas-context};
    open: func(surface: u32) -> result<gpu-canvas-context, string>;
}
```

## host.wit

```wit
package druid:openui;

interface host {
    log: func(message: string);
    /// Await a named operation. Both successful values and errors cross as JSON/text.
    call: async func(operation: string, params: string) -> result<string, string>;
}
```

## http.wit

```wit
package druid:openui;

/// Browser HTTP, subject to customer confirmation and CORS. Credentials are omitted.
interface http {
    record request-options {
        url: string,
        method: string,
        headers: list<tuple<string, string>>,
        body: option<list<u8>>,
    }
    record response {
        status: u16,
        headers: list<tuple<string, string>>,
        body: list<u8>,
    }
    /// Every HTTP(S) request asks for approval, including retries. Non-2xx responses fail.
    /// A plain GET for druid-asset:///path reads only an exact host-approved
    /// package entry. A single Range: bytes=start-end (up to 15 MiB) returns
    /// 206 and exactly the requested bytes. Missing entries or ranges fail.
    /// GET/HEAD ignore body. Cancelled when the guest is disposed. No JSON transport.
    request: async func(options: request-options) -> result<response, string>;
}
```

## keyboard.wit

```wit
package druid:openui;

/// Discrete, focus-scoped input from a BrowserKeyboard region. No polling or JSON.
interface keyboard {
    enum event-kind { down, up, blur }
    record key-event {
        region: string,
        kind: event-kind,
        /// Logical key (e.g. "m") and physical code (e.g. "KeyM").
        key: string,
        code: string,
        repeat: bool,
        shift: bool,
        control: bool,
        alt: bool,
        meta: bool,
        timestamp: f64,
    }
    /// Blur has empty key/code; use it to clear any held-key state.
    handle-event: async func(event: key-event);
}
```

## media-devices.wit

```wit
package druid:openui;

/// Secure contexts only. The host asks for consent before requesting hardware.
interface media-devices {
    use media-stream.{media-stream};
    // Begin Web IDL (scripts/web-standards.mjs)
    enum media-device-kind { audioinput, audiooutput, videoinput }
    record media-device-info { device-id: string, kind: media-device-kind, label: string, group-id: string }
    // End Web IDL
    record media-track-constraints { device-id: option<string> }
    /// None disables that input. An empty constraint record selects its default.
    record media-stream-constraints { audio: option<media-track-constraints>, video: option<media-track-constraints> }
    enumerate-devices: async func() -> result<list<media-device-info>, string>;
    get-user-media: async func(constraints: media-stream-constraints) -> result<media-stream, string>;
}
```

## media-stream.wit

```wit
package druid:openui;

interface media-stream {
    // Begin Web IDL (scripts/web-standards.mjs)
    enum media-stream-track-state { live, ended }
    // End Web IDL
    enum track-kind { audio, video }
    enum track-event { mute, unmute, ended }
    resource media-stream-track {
        id: async func() -> result<string, string>;
        kind: async func() -> result<track-kind, string>;
        label: async func() -> result<string, string>;
        enabled: async func() -> result<bool, string>;
        set-enabled: async func(enabled: bool) -> result<_, string>;
        muted: async func() -> result<bool, string>;
        ready-state: async func() -> result<media-stream-track-state, string>;
        poll-event: async func() -> result<option<track-event>, string>;
        stop: async func() -> result<_, string>;
    }
    resource media-stream {
        id: async func() -> result<string, string>;
        active: async func() -> result<bool, string>;
        get-tracks: async func() -> result<list<media-stream-track>, string>;
        get-audio-tracks: async func() -> result<list<media-stream-track>, string>;
        get-video-tracks: async func() -> result<list<media-stream-track>, string>;
    }
}
```

## pointer.wit

```wit
package druid:openui;

/// Region-scoped mouse, pen and touch input. No document-wide listener or JSON tools.
interface pointer {
    enum event-kind { down, up, move, enter, leave, click, double-click, wheel, cancel, blur }
    enum device-kind { mouse, pen, touch, unknown }
    record pointer-event {
        region: string,
        kind: event-kind,
        pointer-id: u32,
        device: device-kind,
        /// Region-relative CSS pixels; may be outside the region during a captured drag.
        x: f32,
        y: f32,
        width: f32,
        height: f32,
        /// Movement accumulated since the previous delivered move. Unlocked deltas use CSS pixels.
        /// While locked, x/y stay fixed and movement uses native relative mouse units.
        movement-x: f32,
        movement-y: f32,
        /// Wheel deltas normalized to CSS pixels (line=16px, page=region dimensions).
        wheel-x: f32,
        wheel-y: f32,
        /// Changed button (-1 when none); buttons bitmask: left=1, right=2, middle=4.
        button: s16,
        buttons: u16,
        pressure: f32,
        shift: bool,
        control: bool,
        alt: bool,
        meta: bool,
        timestamp: f64,
    }
    /// Moves coalesce per pointer/frame. Down/up/click/wheel are immediate.
    /// Cancel/blur release held state, even if not listed in the region's events.
    handle-event: async func(event: pointer-event);
}
```

## scroll.wit

```wit
package druid:openui;

interface scroll {
    record view-metrics {
        width: f64, height: f64, content-width: f64, content-height: f64,
        x: f64, y: f64, reduced-motion: bool,
    }
    /// Scoped to ScrollViews in this guest's document. All distances are CSS pixels.
    metrics: func(id: string) -> result<view-metrics, string>;
    scroll-to: func(id: string, x: f64, y: f64) -> result<view-metrics, string>;
}
```

## state.wit

```wit
package druid:openui;

interface state {
    /// Read top-level state as JSON. None means absent, not JSON null.
    get-value: func(name: string) -> option<string>;
    /// Write a JSON value to top-level state, including a $variable.
    set-value: func(name: string, json: string);
}
```

## video.wit

```wit
package druid:openui;

/// Browser video playback and WebCodecs decoding into a canvas surface.
interface video {
    record info { width: u32, height: u32, time: f64, duration: f64, paused: bool, ended: bool }
    open: func(id: string, url: string, muted: bool, looping: bool) -> result<u32, string>;
    play: async func(player: u32) -> result<_, string>;
    pause: func(player: u32) -> result<_, string>;
    seek: func(player: u32, seconds: f64) -> result<_, string>;
    status: func(player: u32) -> result<info, string>;
    draw-frame: func(player: u32, surface: u32) -> result<_, string>;
    /// Decoder output is drawn directly and VideoFrames are immediately closed.
    create-decoder: async func(surface: u32, codec: string, width: u32, height: u32, description: list<u8>) -> result<u32, string>;
    /// Timestamp/duration in microseconds. Check queue-size for backpressure.
    decode: func(decoder: u32, key: bool, timestamp: f64, duration: option<f64>, data: list<u8>) -> result<_, string>;
    queue-size: func(decoder: u32) -> result<u32, string>;
    flush: async func(decoder: u32) -> result<_, string>;
    close: func(object: u32) -> result<_, string>;
}
```

## viewport.wit

```wit
package druid:openui;

/// The area allocated to this app, in CSS pixels.
interface viewport {
    record metrics { width: f32, height: f32, pixel-ratio: f32 }
    get-metrics: func() -> metrics;
}

interface viewport-client {
    use viewport.{metrics};
    /// Called after init and on size or pixel ratio changes. Intermediate sizes may be skipped.
    resize: async func(size: metrics);
}
```

## webgl.wit

```wit
package druid:openui;

/// WebGL2, with persistent GPU objects and typed bulk uploads.
interface webgl {
    record attribute { buffer: u32, location: u32, components: u32, stride: u32, offset: u32 }
    record uniform { name: string, values: list<f32> }
    record texture-binding { texture: u32, name: string, unit: u32 }
    record render-target { target: u32, texture: u32 }
    open: func(surface: u32) -> result<u32, string>;
    /// Opt-in depth buffering for 3D scenes; draw(clear) clears depth as well.
    depth-test: func(context: u32, enabled: bool) -> result<_, string>;
    /// Control depth writes independently of depth testing; restore true after transparent world passes.
    depth-mask: func(context: u32, enabled: bool) -> result<_, string>;
    /// Standard straight-alpha compositing, SRC_ALPHA / ONE_MINUS_SRC_ALPHA.
    blend: func(context: u32, enabled: bool) -> result<_, string>;
    create-program: func(context: u32, vertex: string, fragment: string) -> result<u32, string>;
    create-buffer: func(context: u32, data: list<f32>, dynamic: bool) -> result<u32, string>;
    write-buffer: func(buffer: u32, byte-offset: u32, data: list<f32>) -> result<_, string>;
    /// Upload tightly packed RGBA8 pixels once; texture handles persist until destroyed.
    create-texture: func(context: u32, width: u32, height: u32, pixels: list<u8>, mipmaps: bool) -> result<u32, string>;
    /// RGBA8 color plus DEPTH_COMPONENT16 depth. Target and returned color texture are separate persistent resources; destroy both when finished. Destroying the target does not destroy its sampled color texture.
    create-render-target: func(context: u32, width: u32, height: u32) -> result<render-target, string>;
    /// None restores the canvas. Subsequent draws use the bound target's dimensions; read-pixels reads that target. Targets and textures must belong to this context.
    bind-render-target: func(context: u32, target: option<u32>) -> result<_, string>;
    /// WebGL primitive enum (e.g. TRIANGLES=4). Uniforms support scalar/vec2/3/4, mat4 and mat4 arrays.
    draw: func(context: u32, program: u32, attributes: list<attribute>, uniforms: list<uniform>, mode: u32, first: u32, count: u32, clear: option<list<f32>>) -> result<_, string>;
    /// As draw, with explicit sampler uniforms and texture units.
    draw-textured: func(context: u32, program: u32, attributes: list<attribute>, uniforms: list<uniform>, mode: u32, first: u32, count: u32, textures: list<texture-binding>, clear: option<list<f32>>) -> result<_, string>;
    /// Draw repeated geometry using persistent per-instance buffers. Instance attributes advance once per instance; ordinary attributes advance per vertex. Divisors are reset after drawing.
    draw-instanced: func(context: u32, program: u32, attributes: list<attribute>, instance-attributes: list<attribute>, uniforms: list<uniform>, mode: u32, first: u32, count: u32, instances: u32, textures: list<texture-binding>, clear: option<list<f32>>) -> result<_, string>;
    read-pixels: func(context: u32, x: s32, y: s32, width: u32, height: u32) -> result<list<u8>, string>;
    destroy: func(object: u32) -> result<_, string>;
}
```

## webgpu.wit

```wit
package druid:openui;

/// Native WGSL, persistent resources, explicit passes and one submission per frame.
interface webgpu {
    enum power-preference { low-power, high-performance }
    enum device-feature { depth-clip-control, depth32float-stencil8, texture-compression-bc, texture-compression-etc2, texture-compression-astc, timestamp-query, indirect-first-instance, shader-f16, rg11b10ufloat-renderable, bgra8unorm-storage, float32-filterable, float32-blendable }
    record device-request { power: option<power-preference>, features: list<device-feature> }
    enum texture-format { rgba8unorm, rgba8unorm-srgb, bgra8unorm, bgra8unorm-srgb, rgba16float, r32float, rg32float, rgba32float, depth16unorm, depth24plus, depth32float, astc-4x4-unorm, astc-4x4-unorm-srgb, bc7-rgba-unorm, bc7-rgba-unorm-srgb, r8unorm }
    record device-info { preferred-format: texture-format, min-uniform-buffer-offset-alignment: u32, min-storage-buffer-offset-alignment: u32, max-uniform-buffer-binding-size: u32, max-storage-buffer-binding-size: u32, max-buffer-size: u32, max-texture-dimension-2d: u32, max-bind-groups: u32, max-vertex-buffers: u32, max-compute-workgroups-per-dimension: u32, features: list<device-feature> }
    record device-state { lost: option<string>, validation-error: option<string> }
    enum texture-dimension { d1, d2, d3 }
    enum view-dimension { d1, d2, d2-array, cube, cube-array, d3 }
    enum texture-aspect { all, depth-only }
    record extent { width: u32, height: u32, depth-or-array-layers: u32 }
    record origin { x: u32, y: u32, z: u32 }
    record texture-descriptor { size: extent, dimension: texture-dimension, format: texture-format, mip-level-count: u32, sample-count: u32, usage: u32 }
    record view-descriptor { dimension: view-dimension, aspect: texture-aspect, base-mip-level: u32, mip-level-count: option<u32>, base-array-layer: u32, array-layer-count: option<u32> }
    record texture-copy { texture: u32, mip-level: u32, origin: origin }
    enum address-mode { clamp-to-edge, repeat, mirror-repeat }
    enum filter-mode { nearest, linear }
    enum compare-function { never, less, equal, less-equal, greater, not-equal, greater-equal, always }
    record sampler-descriptor { address-u: address-mode, address-v: address-mode, address-w: address-mode, mag-filter: filter-mode, min-filter: filter-mode, mipmap-filter: filter-mode, lod-min-clamp: f32, lod-max-clamp: f32, compare: option<compare-function>, max-anisotropy: u16 }
    enum buffer-binding-type { uniform, storage, read-only-storage }
    enum sampler-binding-type { filtering, non-filtering, comparison }
    enum texture-sample-type { float, unfilterable-float, depth, sint, uint }
    enum storage-access { write-only, read-only, read-write }
    record buffer-layout { kind: buffer-binding-type, dynamic: bool, min-binding-size: u32 }
    record texture-layout { sample-type: texture-sample-type, dimension: view-dimension, multisampled: bool }
    record storage-texture-layout { access: storage-access, format: texture-format, dimension: view-dimension }
    variant binding-layout { buffer(buffer-layout), sampler(sampler-binding-type), texture(texture-layout), storage-texture(storage-texture-layout) }
    record layout-entry { binding: u32, visibility: u32, layout: binding-layout }
    record buffer-binding { buffer: u32, offset: u32, size: option<u32> }
    variant binding-resource { buffer(buffer-binding), texture-view(u32), sampler(u32) }
    record binding { binding: u32, %resource: binding-resource }
    record shader-stage { shader: u32, entry: string }
    enum vertex-format { float32, float32x2, float32x3, float32x4, uint32, uint32x2, uint32x3, uint32x4, sint32, sint32x2, sint32x3, sint32x4, uint16x2, uint16x4, sint16x2, sint16x4, unorm8x2, unorm8x4, snorm8x2, snorm8x4, float16x2, float16x4 }
    enum vertex-step { vertex, instance }
    record vertex-attribute { format: vertex-format, offset: u32, location: u32 }
    record vertex-buffer-layout { stride: u32, step: vertex-step, attributes: list<vertex-attribute> }
    enum primitive-topology { point-list, line-list, line-strip, triangle-list, triangle-strip }
    enum front-face { ccw, cw }
    enum cull-mode { none, front, back }
    enum index-format { uint16, uint32 }
    record primitive-state { topology: primitive-topology, front: front-face, cull: cull-mode, strip-index-format: option<index-format> }
    record depth-state { format: texture-format, write: bool, compare: compare-function, bias: s32, bias-slope-scale: f32, bias-clamp: f32 }
    enum blend-factor { zero, one, src, one-minus-src, src-alpha, one-minus-src-alpha, dst, one-minus-dst, dst-alpha, one-minus-dst-alpha, src-alpha-saturated, constant, one-minus-constant }
    enum blend-operation { add, subtract, reverse-subtract, min, max }
    record blend-component { src: blend-factor, dst: blend-factor, operation: blend-operation }
    record blend-state { color: blend-component, alpha: blend-component }
    record color-target { format: texture-format, blend: option<blend-state>, write-mask: u32 }
    record render-pipeline-descriptor { vertex: shader-stage, fragment: option<shader-stage>, layouts: list<u32>, vertex-buffers: list<vertex-buffer-layout>, primitive: primitive-state, depth: option<depth-state>, colors: list<color-target>, sample-count: u32, alpha-to-coverage: bool }
    record compute-pipeline-descriptor { stage: shader-stage, layouts: list<u32> }
    enum alpha-mode { opaque, premultiplied }
    record surface-configuration { format: texture-format, alpha: alpha-mode, width: u32, height: u32 }
    enum load-op { load, clear }
    enum store-op { store, discard }
    record color { r: f32, g: f32, b: f32, a: f32 }
    variant attachment-target { surface(u32), view(u32) }
    record color-attachment { target: attachment-target, resolve: option<u32>, load: load-op, store: store-op, clear: color }
    record depth-attachment { view: u32, load: load-op, store: store-op, clear: f32, read-only: bool }
    record timestamp-writes { queries: u32, beginning: option<u32>, end: option<u32> }
    record render-pass-descriptor { colors: list<color-attachment>, depth: option<depth-attachment>, timestamps: option<timestamp-writes> }
    record compute-pass-descriptor { timestamps: option<timestamp-writes> }
    /// Dynamic offsets follow increasing dynamic binding number.
    record group-command { index: u32, group: u32, dynamic-offsets: list<u32> }
    record vertex-command { slot: u32, buffer: u32, offset: u32, size: option<u32> }
    record index-command { buffer: u32, format: index-format, offset: u32, size: option<u32> }
    record viewport { x: f32, y: f32, width: f32, height: f32, min-depth: f32, max-depth: f32 }
    record scissor { x: u32, y: u32, width: u32, height: u32 }
    record draw-command { vertices: u32, instances: u32, first-vertex: u32, first-instance: u32 }
    record indexed-command { indices: u32, instances: u32, first-index: u32, base-vertex: s32, first-instance: u32 }
    record indirect-command { buffer: u32, offset: u32 }
    variant render-command { pipeline(u32), group(group-command), vertex-buffer(vertex-command), index-buffer(index-command), viewport(viewport), scissor(scissor), blend-constant(color), draw(draw-command), draw-indexed(indexed-command), draw-indirect(indirect-command), draw-indexed-indirect(indirect-command) }
    record dispatch-command { x: u32, y: u32, z: u32 }
    variant compute-command { pipeline(u32), group(group-command), dispatch(dispatch-command), dispatch-indirect(indirect-command) }
    available: func() -> bool;
    /// Optional features are enabled only when advertised; get-device-info reports enabled ones.
    request-device: async func(options: option<device-request>) -> result<u32, string>;
    get-device-info: func(device: u32) -> result<device-info, string>;
    get-device-state: func(device: u32) -> result<device-state, string>;
    /// Native GPUBufferUsage; upload/size ranges must be4-byte aligned.
    create-buffer: func(device: u32, size: u32, usage: u32) -> result<u32, string>;
    write-buffer: func(buffer: u32, offset: u32, data: list<u8>) -> result<_, string>;
    create-texture: func(device: u32, descriptor: texture-descriptor) -> result<u32, string>;
    create-texture-view: func(texture: u32, descriptor: view-descriptor) -> result<u32, string>;
    /// Compressed uploads use block-aligned origin and physical mip extent
    /// (rounded up to 4x4), 16 bytes/block. rows-per-image counts block rows.
    /// queue.writeTexture does not require 256-byte row alignment.
    write-texture: func(destination: texture-copy, size: extent, data: list<u8>, bytes-per-row: u32, rows-per-image: u32) -> result<_, string>;
    create-sampler: func(device: u32, descriptor: sampler-descriptor) -> result<u32, string>;
    create-shader: async func(device: u32, wgsl: string) -> result<u32, string>;
    create-bind-group-layout: func(device: u32, entries: list<layout-entry>) -> result<u32, string>;
    create-bind-group: func(layout: u32, entries: list<binding>) -> result<u32, string>;
    create-render-pipeline: async func(device: u32, descriptor: render-pipeline-descriptor) -> result<u32, string>;
    create-compute-pipeline: async func(device: u32, descriptor: compute-pipeline-descriptor) -> result<u32, string>;
    configure-surface: func(device: u32, surface: u32, configuration: surface-configuration) -> result<_, string>;
    begin-frame: func(device: u32) -> result<u32, string>;
    create-timestamp-query-set: func(device: u32, count: u32) -> result<u32, string>;
    /// Records and closes a pass on the shared frame encoder; never submits.
    encode-render-pass: func(frame: u32, descriptor: render-pass-descriptor, commands: list<render-command>) -> result<_, string>;
    encode-compute-pass: func(frame: u32, descriptor: compute-pass-descriptor, commands: list<compute-command>) -> result<_, string>;
    resolve-timestamps: func(frame: u32, queries: u32, first: u32, count: u32, destination: u32, offset: u32) -> result<_, string>;
    copy-buffer: func(frame: u32, source: u32, source-offset: u32, destination: u32, destination-offset: u32, size: u32) -> result<_, string>;
    copy-texture: func(frame: u32, source: texture-copy, destination: texture-copy, size: extent) -> result<_, string>;
    /// Consumes frame, exactly one queue.submit. Destroy(frame) discards instead.
    submit-frame: func(frame: u32) -> result<_, string>;
    /// Explicit diagnostic readback/synchronization only, never normal rendering.
    read-buffer: async func(buffer: u32, offset: u32, size: u32) -> result<list<u8>, string>;
    completed: async func(device: u32) -> result<_, string>;
    destroy: func(object: u32) -> result<_, string>;
}
```

## webrtc.wit

```wit
package druid:openui;

/// W3C WebRTC subset. The application supplies its own signaling channel.
interface webrtc {
    use media-stream.{media-stream-track};
    // Begin Web IDL (scripts/web-standards.mjs)
    enum rtc-sdp-type { offer, pranswer, answer, rollback }
    enum rtc-peer-connection-state { closed, failed, disconnected, new, connecting, connected }
    enum rtc-data-channel-state { connecting, open, closing, closed }
    enum rtc-signaling-state { stable, have-local-offer, have-remote-offer, have-local-pranswer, have-remote-pranswer, closed }
    enum rtc-ice-connection-state { closed, failed, disconnected, new, checking, completed, connected }
    record rtc-session-description-init { %type: rtc-sdp-type, sdp: string }
    record rtc-ice-candidate-init { candidate: string, sdp-mid: option<string>, sdp-m-line-index: option<u16>, username-fragment: option<string> }
    // End Web IDL
    variant data { text(string), binary(list<u8>) }
    variant channel-event { open, message(data), close, error(string) }
    resource rtc-data-channel {
        label: async func() -> result<string, string>;
        ready-state: async func() -> result<rtc-data-channel-state, string>;
        buffered-amount: async func() -> result<u32, string>;
        send: async func(data: data) -> result<_, string>;
        poll-event: async func() -> result<option<channel-event>, string>;
        close: async func() -> result<_, string>;
    }
    variant peer-event {
        connection-state-change(rtc-peer-connection-state),
        ice-candidate(option<rtc-ice-candidate-init>),
        data-channel(rtc-data-channel),
        track(media-stream-track),
        negotiation-needed,
        error(string),
    }
    resource rtc-rtp-sender {
        replace-track: async func(track: option<borrow<media-stream-track>>) -> result<_, string>;
    }
    resource rtc-peer-connection {
        connection-state: async func() -> result<rtc-peer-connection-state, string>;
        signaling-state: async func() -> result<rtc-signaling-state, string>;
        ice-connection-state: async func() -> result<rtc-ice-connection-state, string>;
        create-offer: async func() -> result<rtc-session-description-init, string>;
        create-answer: async func() -> result<rtc-session-description-init, string>;
        set-local-description: async func(description: rtc-session-description-init) -> result<_, string>;
        set-remote-description: async func(description: rtc-session-description-init) -> result<_, string>;
        add-ice-candidate: async func(candidate: option<rtc-ice-candidate-init>) -> result<_, string>;
        add-track: async func(track: borrow<media-stream-track>) -> result<rtc-rtp-sender, string>;
        remove-track: async func(sender: borrow<rtc-rtp-sender>) -> result<_, string>;
        create-data-channel: async func(label: string) -> result<rtc-data-channel, string>;
        poll-event: async func() -> result<option<peer-event>, string>;
        close: async func() -> result<_, string>;
    }
    create-peer-connection: async func() -> result<rtc-peer-connection, string>;
}
```

## deps/druid-browser/websocket.wit

```wit
package druid:browser;

/// WHATWG WebSocket subset. The host asks for consent before opening.
interface websocket {
    // Begin Web IDL (scripts/web-standards.mjs)
    enum ready-state { connecting, open, closing, closed }
    record close-event { was-clean: bool, code: u16, reason: string }
    // End Web IDL
    variant frame { text(string), binary(list<u8>) }
    variant event { message(frame), close(close-event) }
    resource web-socket {
        url: async func() -> result<string, string>;
        protocol: async func() -> result<string, string>;
        ready-state: async func() -> result<ready-state, string>;
        buffered-amount: async func() -> result<u64, string>;
        send: async func(data: frame) -> result<_, string>;
        /// Pull one message or close event. Only one receive may wait per socket.
        receive: async func() -> result<event, string>;
        close: async func(code: option<u16>, reason: option<string>) -> result<_, string>;
    }
    /// Resolves on open. Dropping the owned resource closes the socket.
    connect: async func(url: string, protocols: list<string>) -> result<web-socket, string>;
}
```

## deps/druid-browser/bluetooth.wit

```wit
package druid:browser;

/// Web Bluetooth GATT. UUIDs are hexadecimal aliases or canonical UUIDs.
/// A grant belongs to one guest. Disconnect invalidates every child handle.
interface bluetooth {
    type uuid = string;
    enum error-code {
        unsupported, unavailable, permission-denied, cancelled, not-found,
        disconnected, invalid-state, invalid-argument, not-supported, busy,
        timeout, overflow, operation-failed,
    }
    record bluetooth-error { code: error-code, message: string }
    record availability { supported: bool, secure-context: bool, adapter-available: option<bool> }
    record manufacturer-data-filter {
        company-identifier: u16,
        data-prefix: list<u8>,
        mask: option<list<u8>>,
    }
    record service-data-filter {
        service: uuid,
        data-prefix: list<u8>,
        mask: option<list<u8>>,
    }
    record device-filter {
        name: option<string>,
        name-prefix: option<string>,
        services: list<uuid>,
        manufacturer-data: list<manufacturer-data-filter>,
        service-data: list<service-data-filter>,
    }
    record request-options {
        filters: list<device-filter>,
        exclusion-filters: list<device-filter>,
        optional-services: list<uuid>,
        accept-all-devices: bool,
        allow-writes: bool,
    }
    record characteristic-properties {
        broadcast: bool, read: bool, write-without-response: bool, write: bool,
        notify: bool, indicate: bool, authenticated-signed-writes: bool,
        reliable-write: bool, writable-auxiliaries: bool,
    }
    record notification { characteristic-id: u32, timestamp-ms: f64, value: list<u8> }
    variant device-event {
        value-changed(notification),
        disconnected,
        failure(bluetooth-error),
    }
    resource descriptor {
        uuid: async func() -> result<uuid, bluetooth-error>;
        read-value: async func() -> result<list<u8>, bluetooth-error>;
        write-value: async func(value: list<u8>) -> result<_, bluetooth-error>;
    }
    resource characteristic {
        id: async func() -> result<u32, bluetooth-error>;
        uuid: async func() -> result<uuid, bluetooth-error>;
        properties: async func() -> result<characteristic-properties, bluetooth-error>;
        read-value: async func() -> result<list<u8>, bluetooth-error>;
        write-value-with-response: async func(value: list<u8>) -> result<_, bluetooth-error>;
        write-value-without-response: async func(value: list<u8>) -> result<_, bluetooth-error>;
        start-notifications: async func() -> result<_, bluetooth-error>;
        stop-notifications: async func() -> result<_, bluetooth-error>;
        get-descriptor: async func(descriptor-uuid: uuid) -> result<descriptor, bluetooth-error>;
        get-descriptors: async func(descriptor-uuid: option<uuid>) -> result<list<descriptor>, bluetooth-error>;
    }
    resource service {
        uuid: async func() -> result<uuid, bluetooth-error>;
        is-primary: async func() -> result<bool, bluetooth-error>;
        get-characteristic: async func(characteristic-uuid: uuid) -> result<characteristic, bluetooth-error>;
        get-characteristics: async func(characteristic-uuid: option<uuid>) -> result<list<characteristic>, bluetooth-error>;
        get-included-service: async func(service-uuid: uuid) -> result<service, bluetooth-error>;
        get-included-services: async func(service-uuid: option<uuid>) -> result<list<service>, bluetooth-error>;
    }
    resource device {
        id: async func() -> result<string, bluetooth-error>;
        name: async func() -> result<option<string>, bluetooth-error>;
        connected: async func() -> result<bool, bluetooth-error>;
        connect: async func() -> result<_, bluetooth-error>;
        disconnect: async func() -> result<_, bluetooth-error>;
        get-primary-service: async func(service-uuid: uuid) -> result<service, bluetooth-error>;
        get-primary-services: async func(service-uuid: option<uuid>) -> result<list<service>, bluetooth-error>;
        /// One waiting receiver per device. Events are ordered across characteristics.
        receive: async func() -> result<device-event, bluetooth-error>;
        poll-event: async func() -> result<option<device-event>, bluetooth-error>;
    }
    get-availability: async func() -> availability;
    request-device: async func(options: request-options) -> result<device, bluetooth-error>;
    get-devices: async func() -> result<list<device>, bluetooth-error>;
}
```
