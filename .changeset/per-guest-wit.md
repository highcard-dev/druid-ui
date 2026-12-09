---
"@druid-ui/build": major
"@druid-ui/client": major
"@druid-ui/platform": major
"create-druid-ui": major
---

Require an explicit WIT world for each guest build. Add a `world.wit` at the project root and declare the host interfaces and lifecycle the guest uses. Replace the build tool's `worldName` and `witFiles` options with the guest world path when it differs from the default. New projects include a guest world.
