import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { useGetFieldValue, useTriggerAction } from "@openuidev/react-lang";
import { openuiLibrary } from "@openuidev/react-ui";
import {
  OpenUIHost,
  createBluetoothImports,
  type BluetoothPermission,
} from "@druid-ui/host";
import "./style.css";

type Attribute = {
  id: number;
  uuid: string;
  service: string;
  read: boolean;
  write: boolean;
  notify: boolean;
  subscribed: boolean;
};
type Packet = { ms: number; role: string; uuid: string; hex: string };
type Bike = {
  supported: boolean;
  mock: boolean;
  message: string;
  control: boolean;
  waiting: boolean;
  names: Record<string, string>;
  gear: number;
  ratio: number;
  speed: number;
  watts: number | null;
  rpm: number | null;
  kph: number | null;
  load: number;
  mode: string;
  pads: { buttons: string; levers: number[] }[];
  seen: boolean[];
  recent: string[];
  chart: number[];
  auto: boolean;
  fan: number | null;
  sent: number | null;
  attributes?: Attribute[];
  log: Packet[];
  limits?: { watts: number[]; resistance: number[]; features: number };
};
const equipment = [
  ["trainer", "KICKR CORE 2"],
  ["ride", "Zwift Ride 2"],
  ["fan", "HEADWIND"],
];
const fmt = (v: number | null, digits = 0) =>
  v == null ? "—" : v.toFixed(digits);
function Lab() {
  const get = useGetFieldValue(),
    trigger = useTriggerAction();
  const dispatch = (type: string, params: Record<string, unknown> = {}) =>
    void trigger(type, undefined, { type, params });
  const [s, set] = useState<Bike>();
  const current = useRef(get);
  current.current = get;
  useEffect(() => {
    const timer = setInterval(() => {
      const get = current.current;
      const b = get(undefined, "$bike");
      if (b?.names) {
        set(b);
      }
    }, 125);
    return () => clearInterval(timer);
  }, []);
  const [tab, select] = useState("Equipment");
  const [watts, power] = useState(150),
    [grade, slope] = useState(0),
    [speed, fan] = useState(30),
    [level, resistance] = useState(1);
  const [front, chain] = useState(42),
    [back, cog] = useState(14);
  const [services, update] = useState("1826, 1818, 1816"),
    [writes, enable] = useState(false),
    [data, edit] = useState(""),
    [format, display] = useState("Hex");
  if (!s) return <p>Loading cycling guest…</p>;
  const pairing = (role: string, label: string) => (
    <button
      key={role}
      disabled={s.mock || !s.supported}
      onClick={() =>
        dispatch(s.names[role] ? "disconnect" : "pair", {
          role,
          services,
          writes,
        })
      }
    >
      {s.names[role] ? "Disconnect" : "Pair"} {label}
    </button>
  );
  const range = (
    name: string,
    value: number,
    set: (n: number) => void,
    min: number,
    max: number,
    step: number,
    unit: string,
    op: string,
    disabled: boolean,
  ) => (
    <div className="range">
      <label>
        {name}{" "}
        <b>
          {value} {unit}
        </b>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => set(+e.target.value)}
        />
      </label>
      <button disabled={disabled} onClick={() => dispatch(op, { value })}>
        Apply {name}
      </button>
    </div>
  );
  const blocked = !s.control || s.waiting;
  const features = s.mock ? 0xffff : (s.limits?.features ?? 0);
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            { ...s, names: Object.keys(s.names), message: undefined },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    a.download = "cycling-local.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <>
      <header>
        <div>
          <small>DRUID / BLUETOOTH</small>
          <h1>Cycling Lab</h1>
        </div>
        <div className="row">
          {!s.mock && (
            <button
              disabled={!!Object.keys(s.names).length}
              onClick={() => dispatch("simulate")}
            >
              Start simulator
            </button>
          )}
          <button className="stop" onClick={() => dispatch("stop")}>
            {s.mock ? "Exit simulator" : "Stop & disconnect"}
          </button>
        </div>
      </header>
      <nav>
        {["Equipment", "GATT explorer", "Notifications"].map((t) => (
          <button key={t} aria-pressed={t === tab} onClick={() => select(t)}>
            {t}
          </button>
        ))}
      </nav>
      <p role="status">
        {s.mock
          ? "SIMULATION  /  "
          : !s.supported
            ? "Web Bluetooth unavailable. Use desktop Chrome or enable brave://flags/#brave-web-bluetooth-api in Brave and relaunch.  /  "
            : ""}
        {s.message}
      </p>
      {tab === "Equipment" ? (
        <>
          <section className="units">
            {equipment.map(([role, label]) => (
              <article key={role}>
                <h3>{label}</h3>
                <p className={s.mock || s.names[role] ? "live" : ""}>
                  {s.mock ? "Simulated" : s.names[role] || "Disconnected"}
                </p>
                {pairing(role, label)}
              </article>
            ))}
          </section>
          <article className="telemetry">
            <small>LIVE POWER · LAST 30 SECONDS</small>
            <section className="metrics">
              {[
                [fmt(s.watts), "Watts"],
                [fmt(s.rpm), "RPM"],
                [fmt(s.kph, 1), "Trainer km/h"],
                [fmt(s.speed, 1), "Virtual km/h"],
              ].map(([n, k]) => (
                <div key={k}>
                  <strong>{n}</strong>
                  <small>{k}</small>
                </div>
              ))}
            </section>
            <svg
              viewBox="0 0 600 65"
              preserveAspectRatio="none"
              aria-label="Power history"
            >
              <polyline
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                points={s.chart
                  .map((w, i) =>
                    [
                      (60 - s.chart.length + i) * 10,
                      63 - Math.min(60, Math.max(0, w) / 8),
                    ].join(","),
                  )
                  .join(" ")}
              />
            </svg>
          </article>
          <section className="controls">
            <article>
              <h2>Trainer</h2>
              <p>
                {s.waiting
                  ? "Awaiting acknowledgement"
                  : s.control
                    ? "Control active · " + s.mode
                    : "Read only"}
              </p>
              <div className="row">
                <button
                  disabled={
                    s.control || s.waiting || (!s.mock && !s.names.trainer)
                  }
                  onClick={() => dispatch("control")}
                >
                  Request control
                </button>
                <button disabled={!s.control} onClick={() => dispatch("free")}>
                  Stop trainer
                </button>
              </div>
              {range(
                "ERG",
                watts,
                power,
                30,
                500,
                5,
                "W",
                "erg",
                blocked || !(features & 8) || (!s.mock && !s.limits?.watts),
              )}
              {range(
                "Resistance",
                level,
                resistance,
                (s.limits?.resistance?.[0] ?? 0) / 10,
                (s.limits?.resistance?.[1] ?? 1000) / 10,
                (s.limits?.resistance?.[2] ?? 1) / 10,
                "",
                "resistance",
                blocked ||
                  !(features & 4) ||
                  (!s.mock && !s.limits?.resistance),
              )}
              {range(
                "Gradient",
                grade,
                slope,
                -6,
                8,
                0.5,
                "%",
                "road",
                blocked || !(features & 8192),
              )}
              <p>
                Simulated load {fmt(s.load, 1)}% · Verify gearing before
                applying gradient.
              </p>
            </article>
            <article>
              <h2>Virtual gears</h2>
              <div className="row">
                <button onClick={() => dispatch("shift", { value: -1 })}>
                  −
                </button>
                <strong>{s.gear} / 24</strong>
                <button onClick={() => dispatch("shift", { value: 1 })}>
                  +
                </button>
              </div>
              <p>Ratio {fmt(s.ratio, 2)} · Road mode only</p>
              <div className="row">
                <label>
                  Ring{" "}
                  <input
                    type="number"
                    value={front}
                    onChange={(e) => chain(+e.target.value)}
                  />
                </label>
                <label>
                  Cog{" "}
                  <input
                    type="number"
                    value={back}
                    onChange={(e) => cog(+e.target.value)}
                  />
                </label>
                <button
                  onClick={() => dispatch("setup", { value: front, cog: back })}
                >
                  Set teeth
                </button>
              </div>
              <h2>Handlebars</h2>
              {!s.mock && !s.seen[0] && (
                <p>
                  Press both Z buttons. Look for Zwift SF2 or Zwift Ride. Try
                  the left controller first, then test both shift paddles.
                </p>
              )}
              {s.pads.map((p, i) =>
                i && !s.names.second ? null : (
                  <p key={i}>
                    <b style={{ float: "none" }}>Controller {i + 1} · </b>
                    {s.seen[i]
                      ? (p.buttons || "Released") +
                        " · Left " +
                        p.levers[0] +
                        " / Right " +
                        p.levers[1]
                      : "Waiting for Ride input"}
                    {s.recent[i] && " · Last press " + s.recent[i]}
                  </p>
                ),
              )}
              {pairing("second", "second controller")}
            </article>
          </section>
          <article>
            <h2>Airflow</h2>
            <p>
              {s.auto ? "Following virtual speed" : "Manual"} · Sent{" "}
              {fmt(s.sent)}% · Reported {fmt(s.fan)}%
            </p>
            {range(
              "Fan",
              speed,
              fan,
              0,
              100,
              1,
              "%",
              "fan",
              !s.mock && !s.names.fan,
            )}
            <button
              disabled={!s.mock && !s.names.fan}
              onClick={() => dispatch("auto")}
            >
              Follow virtual speed
            </button>
          </article>
        </>
      ) : tab === "GATT explorer" ? (
        <article>
          <h2>Generic GATT explorer</h2>
          <p>
            Disconnect the equipment above before inspecting the same device.
            Only approved services are visible.
          </p>
          <label>
            Service UUIDs
            <input value={services} onChange={(e) => update(e.target.value)} />
          </label>
          <div className="row">
            <label>
              <input
                type="checkbox"
                checked={writes}
                onChange={(e) => enable(e.target.checked)}
              />{" "}
              Request write access
            </label>
            {pairing("explorer", "device")}
          </div>
          <label>
            Write bytes in hex
            <input
              placeholder="00 01 02"
              value={data}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
          {s.attributes?.map((a) => (
            <div className="line" key={a.id}>
              <code>
                {a.service} / {a.uuid}
              </code>
              <div className="row">
                {["read", "subscribe", "descriptors", "write"]
                  .filter(
                    (op) =>
                      op === "descriptors" ||
                      (op === "read" && a.read) ||
                      (op === "subscribe" && a.notify) ||
                      (op === "write" && a.write && writes),
                  )
                  .map((op) => (
                    <button
                      key={op}
                      onClick={() => {
                        if (
                          op !== "write" ||
                          confirm(
                            "Send " +
                              data +
                              " to " +
                              a.uuid +
                              "? This can change physical equipment.",
                          )
                        )
                          dispatch(op, { value: a.id, data });
                      }}
                    >
                      {op === "subscribe" && a.subscribed ? "unsubscribe" : op}
                    </button>
                  ))}
              </div>
            </div>
          ))}
        </article>
      ) : (
        <article>
          <h2>Recent packets</h2>
          <div className="row">
            <select value={format} onChange={(e) => display(e.target.value)}>
              <option>Hex</option>
              <option>Decimal</option>
              <option>UTF-8</option>
            </select>
            <button onClick={download}>Export local report</button>
          </div>
          <p>
            Includes the last 40 raw packets. Review device data before sharing.
          </p>
          {[...s.log].reverse().map((p, i) => {
            const bytes = Uint8Array.from(p.hex.split(" "), (x) =>
              parseInt(x, 16),
            );
            return (
              <div className="line" key={i}>
                <small>
                  {p.ms} ms · {p.role} / {p.uuid}
                </small>
                <code>
                  {format === "Hex"
                    ? p.hex
                    : format === "Decimal"
                      ? bytes.join(" ")
                      : new TextDecoder().decode(bytes)}
                </code>
              </div>
            );
          })}
        </article>
      )}
    </>
  );
}
function Consent({
  request,
  finish,
}: {
  request: BluetoothPermission;
  finish: (failure?: unknown) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [waiting, wait] = useState(false);
  const [copied, copy] = useState(false);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  if (waiting)
    return (
      <dialog ref={ref} onCancel={() => finish()}>
        <h2>Waiting for the Bluetooth picker</h2>
        <p role="status">
          Select a device in your browser. If no picker appears, cancel here and
          open this address in desktop Chrome.
        </p>
        <p>
          In Brave, enable Web Bluetooth API at{" "}
          <code>brave://flags/#brave-web-bluetooth-api</code> and relaunch.
        </p>
        <input
          aria-label="Cycling Lab address"
          value={location.href}
          readOnly
          onFocus={(e) => e.target.select()}
        />
        <div className="row">
          <button onClick={() => finish()}>Cancel pairing</button>
          <button
            onClick={() =>
              navigator.clipboard
                .writeText(location.href)
                .then(() => copy(true))
                .catch(() => ref.current?.querySelector("input")?.select())
            }
          >
            {copied ? "Copied" : "Copy address"}
          </button>
        </div>
      </dialog>
    );
  return (
    <dialog ref={ref} onCancel={() => finish()}>
      <h2>Choose a Bluetooth device</h2>
      <p>
        {request.writes
          ? "Cycling Lab can read data and send commands that change physical equipment."
          : "Cycling Lab will have read-only access."}
      </p>
      <details>
        <summary>Requested services</summary>
        {request.services.map((u) => (
          <div key={u}>
            <code>{u}</code>
          </div>
        ))}
      </details>
      <div className="row">
        <button onClick={() => finish()}>Cancel</button>
        <button
          onClick={() => {
            const choice = request.choose();
            wait(true);
            void choice.then(
              () => finish(),
              (e) => finish(e),
            );
          }}
        >
          Choose device
        </button>
      </div>
    </dialog>
  );
}
function App() {
  const [prompt, ask] = useState<{
    request: BluetoothPermission;
    finish: (failure?: unknown) => void;
  }>();
  const [active, set] = useState(new Map<() => void, string>());
  return (
    <main>
      <OpenUIHost
        library={openuiLibrary}
        wasmUrl={import.meta.env.BASE_URL + "client/index.wasm"}
        additionalImports={(signal) =>
          createBluetoothImports(signal, {
            confirm(request) {
              return new Promise<void>((resolve, reject) => {
                let done = false;
                const close = () => finish();
                const finish = (failure?: unknown) => {
                  if (done) return;
                  done = true;
                  signal.removeEventListener("abort", close);
                  ask(undefined);
                  if (failure) reject(failure);
                  else resolve();
                };
                signal.addEventListener("abort", close, { once: true });
                ask({ request, finish });
              });
            },
            onConnection(name, writes, stop) {
              set((old) =>
                new Map(old).set(stop, name + (writes ? " · writable" : "")),
              );
              return () =>
                set((old) => {
                  const next = new Map(old);
                  next.delete(stop);
                  return next;
                });
            },
          })
        }
      >
        <Lab />
      </OpenUIHost>
      {prompt && <Consent {...prompt} />}
      {active.size > 0 && (
        <aside>
          {Array.from(active, ([stop, name], i) => (
            <button key={i} className="stop" onClick={stop}>
              Disconnect {name}
            </button>
          ))}
        </aside>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
