# bevy-druid

Run a Bevy 0.20.1 game in a Druid canvas. Use `bevy_druid::game!(configure)`
to export the canvas lifecycle. The runtime includes the WebGPU backend and
the WIT files used to generate its bindings. For World Studio editing, add
`bevy-druid-editor` at the matching version.

Build for `wasm32-unknown-unknown` with the starter’s web-time and web-task
patches and component link step. Use the starter for the platform patches.
They are separate Cargo packages and are not bundled in the runtime archive.

## License

Druid code is licensed under the [MIT License](LICENSE). The WebGPU backend
retains the [waos authors’ MIT notice](src/backend/LICENSE). Vendored WIT
definitions retain their [upstream notices](wit/deps/README.md).
