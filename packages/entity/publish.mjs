import fs from "node:fs";
import { publish } from "./src/registry.mjs";
const read = (name) => fs.readFileSync(new URL(name, import.meta.url));
const barrel = JSON.parse(read("guest/entity.json"));
const delay = {
  label: "Activation time (s)",
  min: 0.1,
  max: 10,
  step: 0.1,
  default: 0.5,
};
for (const [id, name, shape, fields, requires] of [
  ["industry.signal", "Signalling crate", "crate", {}, ["spark@1"]],
  ["industry.crate", "Shipping crate", "crate", {}, []],
  [
    "industry.shutter",
    "Automatic shutter",
    "gate",
    {
      delay,
      range: {
        label: "Sensor range (m)",
        min: 1,
        max: 10,
        step: 0.1,
        default: 3,
      },
    },
    ["gate@1", "timer@1", "spark@1"],
  ],
  [
    "industry.power",
    "Timed generator",
    "switch",
    { delay: { ...delay, default: 2 } },
    ["interact@1", "timer@1"],
  ],
]) {
  const meta = { id, name, shape, fields, requires, world: barrel.world };
  console.log(
    id,
    await publish(
      meta,
      shape !== "crate" && read("guest/target/server.wasm"),
      requires.includes("spark@1") && read("guest/target/client.wasm"),
    ),
  );
}
console.log(
  barrel.id,
  await publish(
    barrel,
    read("guest/target/server.wasm"),
    read("guest/target/client.wasm"),
  ),
);
