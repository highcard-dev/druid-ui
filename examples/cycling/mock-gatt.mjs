// Test the real WIT imports. Only the browser's peripheral boundary is faked.
export function mockGatt() {
  const view = (bytes) => new DataView(Uint8Array.from(bytes).buffer);
  const uuid = (key) =>
    key.length === 4 ? "0000" + key + "-0000-1000-8000-00805f9b34fb" : key;
  const ride = (n) => "0000000" + n + "-19ca-4651-86e5-fa29dcdd09d1";
  const fan = (n) => "a026" + n + "-0a7d-4ab3-97fa-f1500f9feb8b";
  window.commands = [];
  function characteristic(key, bytes = [], write, notify = false) {
    const c = Object.assign(new EventTarget(), {
      uuid: uuid(key),
      properties: {
        broadcast: false,
        read: !!bytes.length,
        writeWithoutResponse: false,
        write: !!write,
        notify,
        indicate: false,
        authenticatedSignedWrites: false,
        reliableWrite: false,
        writableAuxiliaries: false,
      },
      readValue: async () => view(bytes),
      writeValueWithResponse: async (data) => {
        window.commands.push([...data]);
        write(data, c);
      },
      startNotifications: async () => {
        if (key === "2ad2")
          c.timer = setInterval(
            () => c.send([68, 0, 184, 11, 166, 0, 205, 0]),
            120,
          );
      },
      stopNotifications: async () => clearInterval(c.timer),
      send(data) {
        c.value = view(data);
        c.dispatchEvent(new Event("characteristicvaluechanged"));
      },
    });
    return c;
  }
  function controller(service) {
    const pad = characteristic(ride(2), [], null, true);
    return [
      service,
      [
        pad,
        characteristic(ride(3), [], (data) => {
          if (new TextDecoder().decode(data) !== "RideOn")
            throw new Error("Unexpected controller command");
          pad.send([
            35,
            8,
            255,
            223,
            255,
            255,
            15,
            ...(service === "fc82" ? [26] : [18, 6, 10]),
            4,
            8,
            1,
            16,
            99,
          ]);
        }),
        characteristic(ride(4), [], null, true),
        characteristic(ride(6), [], null, true),
      ],
    ];
  }
  let rideSelections = 0;
  const services = [
    [
      "1826",
      [
        characteristic("2acc", [0, 0, 0, 0, 12, 32, 0, 0]),
        characteristic("2ad8", [0, 0, 244, 1, 1, 0]),
        characteristic("2ad6", [0, 0, 232, 3, 1, 0]),
        characteristic("2ad2", [], null, true),
        characteristic("2ad9", [], (b, c) => c.send([128, b[0], 1]), true),
      ],
    ],
    [
      fan("ee0c"),
      [
        characteristic(
          fan("e038"),
          [],
          (b, c) => {
            if (b[0] === 2) c.send([253, 1, b[1], 4]);
          },
          true,
        ),
      ],
    ],
  ];
  Object.defineProperty(navigator, "bluetooth", {
    value: {
      getAvailability: async () => true,
      requestDevice: async ({
        optionalServices,
        filters,
        acceptAllDevices,
      }) => {
        if (optionalServices.includes(ride(1))) {
          if (
            acceptAllDevices ||
            !filters?.some((f) => "Zwift SF2".startsWith(f.namePrefix)) ||
            ![ride(1), uuid("fc82")].every((service) =>
              filters.some((f) => f.services?.includes(service)),
            ) ||
            ![7, 8].every((side) =>
              filters.some((f) =>
                f.manufacturerData?.some(
                  (m) =>
                    m.companyIdentifier === 0x094a && m.dataPrefix[0] === side,
                ),
              ),
            )
          )
            throw new Error("Missing controller advertisement filter");
        }
        if (window.stallPicker) return new Promise(() => {});
        const [service, items] = optionalServices.includes(ride(1))
          ? controller(rideSelections++ === 0 ? "fc82" : ride(1))
          : services.find(([key]) => optionalServices.includes(uuid(key)));
        return Object.assign(new EventTarget(), {
          name: "Test " + service,
          id: service,
          gatt: {
            connect: async () => {},
            disconnect: () => items.forEach((c) => c.stopNotifications()),
            getPrimaryServices: async () => [
              { uuid: uuid(service), getCharacteristics: async () => items },
            ],
          },
        });
      },
    },
  });
}
