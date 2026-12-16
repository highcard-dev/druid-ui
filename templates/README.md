# SDK project templates

Run `npm run build:templates` from the repository root. This step requires
only Node and a clean source checkout. It writes five project trees to
`templates/dist/`, pins the SDK versions and bundles the guest WIT,
build helper, references and project instructions.

The Druid platform publication job runs the same script from the SDK release
tag selected by the client package's npm next tag. It publishes these sources
as OCI artifacts after checking SDK availability and reference parity.
The Druid CLI owns project naming, installation and assistant setup.

Use `npm run build && npm run verify:packages` to build every generated
template against the packed SDK. Use `node scripts/export-agent-kit.mjs
/path/to/monorepo` to refresh the pinned hosted workspace and guide together.
