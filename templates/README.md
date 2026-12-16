# SDK templates

Pushes to main publish the five examples to `artifacts.druid.gg` with
the commit SHA and `latest` tags. CI pins dependencies to the SDK published
on npm under `next` and uses `DRUID_REGISTRY_CI_API_KEY` for registry access.

Local `npm run build:templates` uses the checkout's SDK version.
Run `node scripts/export-agent-kit.mjs /path/to/monorepo` to refresh
the hosted workspace and guide together.
