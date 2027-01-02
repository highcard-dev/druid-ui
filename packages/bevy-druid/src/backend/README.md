# druid-wgpu-wasi

A Rust custom backend for stock wgpu 30.0.2. The dispatch and conversions
derive from [wasdk-wgpu 0.7.1](https://crates.io/crates/wasdk-wgpu/0.7.1)
under the included MIT license. The Wasdk type names reflect that origin.

Druid supplies the WIT world, async executor, numeric surface handle, device
limit names for the pinned shim and a persistent render target. Presentation
acquires a fresh canvas texture immediately before copying the rendered image
because the browser may expire a swapchain texture while the component yields.
The backend binds the upstream proposal and Druid surface adapter directly.
It does not require the wasdk window system.

Use the [Sunwake build](../../../../examples/bevy/build.sh) to assemble the WIT
dependencies and build a component. Request only features supported by the
adapter. Operations with no equivalent in the pinned proposal fail explicitly
through gap.rs. The example exercises the 3D and UI paths. Other wgpu
features and device recovery require separate coverage.
