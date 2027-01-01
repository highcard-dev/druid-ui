---
"@druid-ui/client": minor
"@druid-ui/host": minor
---

Expose WASI filesystem and stream bindings for large binary caches in scoped browser storage. Upgrade the host before loading components that import filesystem interfaces.

Each storage scope defaults to 4 GiB for OPFS and 64 MiB for IndexedDB saves with 8 MiB per value. Raise the disk transpilation cache to 512 MiB and the in-memory preparation budgets to 128 MiB each.
