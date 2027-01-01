export async function presentation(digest, signal) {
  if (!/^[a-f0-9]{64}$/.test(digest)) throw Error("Client pin");
  const res = await fetch("/api/entity-client/" + digest, { signal });
  if (!res.ok) throw Error("Missing presentation artifact");
  const bytes = await res.arrayBuffer();
  if (bytes.byteLength > 4194304)
    throw Error("Presentation artifact too large");
  signal.throwIfAborted();
  const worker = new Worker(new URL("./worker.js", import.meta.url), {
    type: "module",
  });
  let stopped = false,
    reject;
  function stop() {
    stopped = true;
    worker.terminate();
    reject?.(Error("Presentation worker stopped"));
  }
  signal.addEventListener("abort", stop, { once: true });
  worker.onerror = stop;
  function send(data, deadline) {
    if (stopped) throw Error("Worker closed");
    return new Promise((ok, fail) => {
      const timer = setTimeout(stop, deadline);
      reject = (e) => {
        clearTimeout(timer);
        fail(e);
      };
      worker.onmessage = (e) => {
        clearTimeout(timer);
        reject = null;
        ok(e.data);
      };
      worker.postMessage(data, data.bytes ? [data.bytes] : []);
    });
  }
  if (!(await send({ bytes, digest }, 5000)).ready)
    throw Error("Worker initialization");
  return async (events) => {
    if (events.length > 512) throw Error("Presentation event budget");
    const { results } = await send({ events }, 500);
    if (
      results.length !== events.length ||
      results.some(
        (r) =>
          ![16, 17].includes(r.action) ||
          !Number.isInteger(r.value) ||
          r.value < 1 ||
          r.value > 1000,
      )
    ) {
      stop();
      throw Error("Invalid presentation command");
    }
    return results;
  };
}

export function attachPresentation(socket) {
  const abort = new AbortController();
  const modules = new Map();
  socket.addEventListener("close", () => abort.abort(), { once: true });
  socket.addEventListener("message", (e) => {
    if (typeof e.data !== "string" || !e.data.startsWith("ENTITY ")) return;
    e.stopImmediatePropagation();
    const { digest, events } = JSON.parse(e.data.slice(7));
    if (!modules.has(digest)) {
      if (modules.size >= 8) return;
      const slot = { queued: 0, run: null };
      slot.queue = presentation(digest, abort.signal)
        .then((run) => {
          slot.run = run;
        })
        .catch(console.error);
      modules.set(digest, slot);
    }
    if (!events.length) return;
    const slot = modules.get(digest);
    if (slot.queued >= 8) return;
    slot.queued++;
    slot.queue = slot.queue
      .then(async () => {
        if (!slot.run || abort.signal.aborted) return;
        const commands = await slot.run(events);
        commands.forEach(({ action, value }, i) => {
          const { position } = events[i];
          if (action === 17)
            document
              .querySelector("canvas")
              ?.animate(
                [{ filter: "brightness(1.16)" }, { filter: "brightness(1)" }],
                { duration: value },
              );
          const count = Math.min(64, Math.ceil(value / 10));
          socket.dispatchEvent(
            new MessageEvent("message", {
              data: "LOCAL_CUE " + position.join(" ") + " " + count,
            }),
          );
        });
      })
      .catch((err) => {
        slot.run = null;
        console.error(err);
      })
      .finally(() => slot.queued--);
  });
}
