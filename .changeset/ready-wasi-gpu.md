---
"@druid-ui/client": minor
"@druid-ui/host": minor
---

Support the WASI WebGPU 0.3.0-rc.2 proposal alongside Druid's batched API. Cache GPU capabilities per device and adapter, use stock Jco bindings, reuse WebGL state and avoid redundant idle input messages.

Allow canvas hosts to supply a versioned package asset manifest. Typed HTTP can read its integrity-pinned assets without prompting. Direct HTTP(S) requests retain their approval policy.
