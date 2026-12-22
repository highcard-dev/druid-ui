---
"@druid-ui/host": major
---

Replace the package asset map with `canvasRuntime.bundleBaseUrl`. Supply the trusted publication directory ending in a slash. All files under it are readable by the canvas. The host now trusts versioned storage instead of checking individual file hashes.
