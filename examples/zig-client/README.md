# ZIG UI guest

Requires Node 24+, `wit-bindgen 0.63.0` on PATH, WASI SDK 34 with
`WASI_SDK_PATH` set to its installation directory and Zig 0.17.1 on PATH.

From the repository root, install dependencies and build SDK packages, then run:

```sh
npm run dev --workspace=druid-zig-example
```

The view is authored in `src/view.openui`. The native guest implements async
`init` and `handle-action`, awaits an `echo` host tool, and reads/writes JSON state.
The host supplies `example:native/extension.decorate` through `additionalImports`.
Use the reject button to exercise a failed host call. Header/module edits rebuild
the WASM and reload the page; compiler failures preserve the previous artifact.

`wit-bindgen` generates `druid.h`, `druid.c`, and component metadata in staging.
The builder translates `druid.h` to the `druid` Zig module, available as
`@import("druid")`. Generated C bindings and the Zig object share WASI SDK libc.

Async task state lives in `druid_context_get_0` / `druid_context_set_0`, so concurrent
actions do not share a global pending result. A task creates a waitable set,
returns `DRUID_CALLBACK_CODE_WAIT`, and finishes in its callback when the host
subtask returns. Each task owns and releases its action/parameter strings and
host result, drops its subtask and waitable set, and calls the generated task-return
function. Errors are logged and displayed as a valid JSON message.

Native filesystem, sockets and process imports are unsupported. Use Druid's
host tools or typed WIT imports for browser capabilities. This example uses one
Zig root with local Zig imports.
