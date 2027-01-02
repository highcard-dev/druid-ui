# Portable entity components

The canonical contract is [entity.wit](wit/entity.wit). A component's stable type ID and version describe its properties. A transform is an optional spatial property. The game adapter sets translation, orientation and scale for a placed object. Non-spatial entities such as mission stages can carry links and settings without a transform. Runtime Bevy handles stay in the game.

## Build and publish locally

Run `bash build.sh` after installing the SDK workspace dependencies, Rust with the wasm32-unknown-unknown target and wasm-tools. The build creates a Wasmtime host, a generic Studio controller, a headless document component, a reference behavior and local example revisions. The build checks in no generated binaries. Set DRUID_ENTITY_ROOT to use a separate writable catalog directory.

A trusted local developer can publish a behavior independently of either game.

```sh
node publish-package.mjs guest/entity.json guest/target/server.wasm guest/target/client.wasm
node publish-package.mjs guest/entity.json guest/target/fast.wasm guest/target/client.wasm
```

Use a dash for an absent artifact. Each command returns an immutable hash. The fast example halves the requested ignition time in simulation. Existing placements retain the previous hash. The first matching entry in the local catalog supplies the default for new placements. Rebuilding the examples selects the standard version again.

## Ownership and execution

- The Studio controller imports authoring and viewport, forwards transactions and sends committed changes to the viewport. The browser prepares game companions on workers after checking their SHA-256 digests. Both records must identify the same game and revision. Only trusted application companions should be loaded. Their synchronous calls run in the host process.
- The document component checks links and IDs, maintains revision counters and supports preview, idempotent retry, undo and redo. Games supply their own schema adapters, capability limits, simulation and presentation.
- An entity behavior implements describe and process. Describe returns 1 for simulation or 2 for presentation. The reducer receives four unsigned 32-bit values for state, event, amount and configuration. It returns state in bits 0–31, a command in bits 32–39 and a parameter in bits 40–63. This initial ABI supports the example timer and damage workflow.
- Simulation uses an import-free WASM component. The host owns per-instance state and timers, validates emitted commands and commits effects after evaluating the batch. Wasmtime limits memory and fuel. An independent process deadline bounds stalls. The client runs the lowered core in a separate worker with no guest imports. The host accepts only bounded local cues.
- The developer catalog has no public upload endpoint. Package review, ownership, remote publication and revocation are outside this local registry. Digest checks verify byte identity and do not establish authorship.

## Headless reference App

After the entity build, run `bash provider/build.sh`. The output under
`provider/target/app` contains a Scroll, the invisible component, the
manifest and both downloadable behaviors. The provider exports
`druid:content/entity-provider@0.1.0`. Use the host connection for a pinned
App revision. Compare the returned descriptor hash to the expected catalog
pin and verify both artifacts against the descriptor before execution.

Each batch accepts up to 512 little-endian records of four u32 values
(state, event, amount, setting). Each result is one little-endian u64 in
the reducer format above. Client cues share the reference presentation
reducer. The authoritative server module remains separate.

Build the procedural brush examples with `bash ../brush/build.sh`. The
brush WIT references the canonical entity WIT in this checkout.
