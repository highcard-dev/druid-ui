# Next release: self-contained Druid UI artifacts

This release changes UI packaging. Upgrade the build/client/host packages and
platform consumers together using the existing release workflows.

- Pass `--document=<source.openui>` to embed the view into `<name>.wasm`.
  Remove old generated `.openui` sidecars from deployment output directories.
- Use `<OpenUIHost wasmUrl="..." library={library} />`. Remove `openUiSourceUrl`.
  Loading the artifact fetches once; `transformDocument` can localize the view.
- Scroll declarations contain `ui.<scope>.wasm` and optional `buildcommand`.
  The daemon rejects legacy `openui` declarations with a rebuild instruction.
- Runtime packages expose `url`, `path`, and `updated_at`. Public listings keep
  `wasmUrl` and no longer contain `openuiUrl`; apply the Core schema migration.
- Rebuild and republish deployments and pinned public listings explicitly.
  Existing stored artifacts are not rewritten or republished automatically.

The binary remains a WASM component with one top-level custom section named
`druid:openui/v1`, containing uncompressed UTF-8 OpenUI source. Embed after all
componentization/optimization; later tools must preserve this custom section.
The guest WIT contract is unchanged. External assets remain URL references.

The TypeScript builder uses JCO's WAT parser to encode the section; standalone
Rust builds use `wasm-tools parse` with shell byte escaping and require no Node.
`@druid-ui/client/format` exports the section name and document readers. The
reader rejects malformed framing, duplicate/missing metadata, invalid UTF-8,
and empty documents. Bare guest builds remain available for `WasmRoot` callers
that provide their own document through `response`.

Release order: publish the next coordinated SDK RC through the existing tag-based
release workflow first; update the SPA and generic Scroll UI SDK pins and regenerate
their Bun/npm lockfiles to that published version before deploying consumers.
Then deploy the daemon/Core/SPA changes through their existing CI workflows,
apply the Core migration, and rebuild/reseed Scroll artifacts. No registry or
production state should be changed outside those workflows.
