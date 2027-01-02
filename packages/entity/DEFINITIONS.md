# Entity and brush contract migration

Keep the existing wit directories for 0.1.0 documents, Studio companions,
brushes and their hosts. Use wit-v2 for new definition-only integrations.
The two contracts are independently resolvable with wasm-tools. Run
`bash scripts/check-content-wit.sh` to validate both pairs.

The game resolves a definition by immutable reference. Copy reusable component
defaults, asset and behavior pins into the definition. Keep placed instance IDs,
relationships, spatial properties and overrides in the game save. Do not copy
an old instance ID into a catalog reference. Cross-instance links need the
game's own mapping and cannot be inferred from a catalog.

For 0.2.0 brush requests, pass local neighbors with resolved poses and pinned
prefabs. Brush poses are suggestions. The game validates bounds, converts units
and supplies the final Bevy transforms. The existing entity-behavior exports
retain their signatures. The original host remains compatible with 0.1.0
providers. Never silently reinterpret a pinned provider as a newer version.
