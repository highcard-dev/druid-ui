# Pinned WASI contracts

`upstream.json` records each upstream repository, immutable revision, and selected
WIT files. Sources: https://github.com/WebAssembly/wasi-clocks,
https://github.com/WebAssembly/wasi-random, https://github.com/WebAssembly/wasi-io,
and https://github.com/WebAssembly/wasi-keyvalue.

Clocks, random, IO, and [filesystem](https://github.com/WebAssembly/wasi-filesystem) use version 0.2.8. Key-value storage uses the Phase 2
0.2.0-draft2 `store` interface; its package declaration is prepended because the
upstream declaration lives in a world file that also imports unrelated APIs.
Other interface definitions are unchanged. Preserve the upstream licenses and
notices when updating or redistributing these files. The root `LICENSE.md`
contains WASI's W3C Community Contributor License Agreement publication notice;
`license-source.json` pins its source. Random and IO include their repository
licenses. Clocks and key-value include notices recording that their pinned
repositories have no separate license file.

These are WASI proposal contracts, not finalized 1.0 standards. Browser adapters
grant only the listed capabilities, including origin-private storage without native path or socket access.

The WebGPU proposal is pinned to 0.3.0-rc.2. The file in webgpu/ is an
unmodified copy of [WebAssembly/wasi-webgpu](https://github.com/WebAssembly/wasi-webgpu/blob/6a776bada0b66d3dbf9da304a49ff2947ce4e1f8/wit/webgpu.wit).
