# Brush provider Apps

A brush App exports `druid:world-brush/provider@0.1.0` from [the brush world](wit/world-brush.wit).
Its synchronous catalog and generator run in the game sandbox. The WIT imports
the entity model for typed placements. Use game-approved entity references.

Run `bash build.sh` here to build the host, three built-in providers and the
Winter Yard example. Stage the example into a new directory with
`node stage.mjs guest/target/gallery.wasm target-app`. Publish the resulting
Scroll through the owner’s existing Druid provider App job. Each revision has a
single component and requires no Canvas lifecycle. Core validates the complete
contract. Record the App ID, published revision and SHA-256 printed by staging.

The server owner approves revisions. In Studio, connect to the game, choose
**Add brush**, and paste the App ID. Confirm the connection. A new selection
resolves the latest revision. Existing layers retain the exact approved pin.
