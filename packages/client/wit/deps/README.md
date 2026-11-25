# Pinned WASI contracts

`upstream.json` records each upstream repository, immutable revision, and selected
WIT files. Sources: https://github.com/WebAssembly/wasi-clocks,
https://github.com/WebAssembly/wasi-random, https://github.com/WebAssembly/wasi-io,
and https://github.com/WebAssembly/wasi-keyvalue.

Clocks, random, and poll use version 0.2.8. Key-value storage uses the Phase 2
0.2.0-draft2 `store` interface; its package declaration is prepended because the
upstream declaration lives in a world file that also imports unrelated APIs.
Other interface definitions are unchanged. Preserve the upstream licenses and
notices when updating or redistributing these files. The root `LICENSE.md`
contains WASI's W3C Community Contributor License Agreement publication notice;
`license-source.json` pins its source. Random and IO include their repository
licenses. Clocks and key-value include notices recording that their pinned
repositories have no separate license file.

These are WASI proposal contracts, not finalized 1.0 standards. Browser adapters
grant only the listed capabilities, never filesystem or native socket access.
