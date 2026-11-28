# Browser bridge

This directory owns the boundary between a WASM component and its host. `DruidUIHost`
selects the lifecycle and `CanvasSession` mounts the surface. Embedded guests
receive their requested activity from the parent document.

- `component.ts` handles component preparation, validation, and instantiation.
- `transpile.worker.ts` generates component bindings outside the page thread.
- `browser/` implements the existing drawing, media, HTTP, and resource WIT APIs.
- `capabilities/` implements portable WASI services and browser input/display APIs.
- `worker/` owns guest execution, bounded RPC, cancellation, and termination.

Use `session.ts` from React to start, suspend, and dispose a canvas guest.
Browser adapters own resources for the guest’s lifetime. Place new WIT bindings
in `capabilities/` or `browser/` and register them in the worker or the page
according to where the browser API is available.

Deactivation pauses animation/input before invoking the checkpoint callback.
The session keeps storage and timers available for up to 500 ms while the
checkpoint completes, then releases its resources.
