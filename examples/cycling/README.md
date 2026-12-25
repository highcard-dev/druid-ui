# Cycling Lab

The Rust guest uses one optional hardware import, `druid:browser/bluetooth`.
The SDK supplies GATT resources. The guest owns the trainer, fan and controller
protocols. The standalone React view includes a GATT explorer. The embedded
OpenUI document offers cycling controls for a Druid host with Bluetooth enabled.

## Run locally

Use Node 24+, npm, Rust with wasm32-unknown-unknown, and wasm-tools on PATH.
From the SDK root install the locked dependencies and build the workspace.

```sh
npm ci
npm run build
npm run dev -w druid-cycling-example
```

Open the loopback URL in desktop Chrome. **Start simulator** works without
hardware. Request control, try ERG, resistance and gradient, shift, then try
fan speed or **Follow virtual speed**. Exit simulation before pairing.
The preview uses a simulated 85 kg bike and rider, 24 virtual gears and
a 42/14 physical ratio by default. Enter the tooth counts on your setup
and press **Set teeth** before applying a gradient.

For a production build run `npm run build -w druid-cycling-example`.
The standalone site is in `examples/cycling/dist`. The component at
`dist/client/index.wasm` includes the Druid view. It requires the updated host.
The app repository supports a local SDK via VITE_DRUID_UI_LOCAL_PATH set to
the absolute SDK root. Pin the published client and host together when releasing.

## Hardware checks

1. Close competing controller apps. Turn on the KICKR CORE 2 and pedal.
   Select **Pair KICKR CORE 2**, confirm access, and choose the trainer.
   Check power, cadence and speed before requesting control. Missing values
   display as a dash. Features and supported ranges come from FTMS discovery.
2. Press both Z buttons, then select **Pair Zwift Ride 2**. Chrome can
   list two devices named Zwift Ride or Zwift SF2. A paired label means Chrome
   remembers the device. Check for **Disconnect Zwift Ride 2** to confirm
   the live connection. Press a button on each side and check **Last press**.
   If a side is missing, choose **Pair second controller** and select the other
   device. The guest supports the FC82 service observed on Ride 2 and the
   128-bit Zwift service. It decodes both repeated and grouped lever readings
   and suppresses duplicate shift events across the two links within 100 ms.
   Signed values are displayed as reported, with no assumed brake direction.
   No virtual OS gamepad is installed.
3. Pair HEADWIND and check manual speed using a low setting. Sent and reported
   values are separate. A missing report is not proof of a successful command.
   Automatic mode follows virtual speed. Switching to manual overrides it.
4. Request trainer control while pedalling. Start with a low target. Check the
   FTMS acknowledgement before making another change. Verify both shift
   directions on a flat virtual road before trying a climb. ERG ignores shifts.
   The demo limits ERG to 30–500 W within the reported range, and simulated
   grade to −6% through +8%. Those are software limits, not rider-specific advice.
5. Press **Stop trainer** before disconnecting. Loss of focus to a hidden page
   closes writable links. Re-pair to authorize control again. A disconnect
   cannot guarantee that the hardware resets its last setting. The fan may
   keep running. Check physical controls independently.
6. Confirm dropout recovery one device at a time, then ride for 60 minutes
   with the three peripherals connected. Check for missing packets, repeated
   shifts, stale measurements and unexpected control changes.

**GATT explorer** is read-only by default. Enter comma-separated service UUIDs
before choosing a device. Disconnect that device from the equipment panel first.
A new selection is required to enable writes. A raw write can change physical
equipment. Use only documented commands you understand. **Notifications**
shows the last 40 packets. Reports stay local until you share a downloaded file.
Device names are omitted, but raw bytes can still contain identifying data.

## Tests

With Playwright Chromium installed, run `npm test -w druid-cycling-example`.
The browser smoke test drives the built WASM guest through simulated
equipment and a mock navigator.bluetooth implementation. Run
`npm test -- packages/host/src/bridge/browser/bluetooth.test.ts`
for transport, ownership, permissions and lifecycle checks.

Protocol references include the [FTMS test suite](https://files.bluetooth.com/wp-content/uploads/dlm_uploads/2024/10/FTMS.TS_.p6.pdf),
[Ride message format](https://www.makinolo.com/blog/2024/07/26/zwift-ride-protocol/),
[OpenRadlr](https://github.com/Lethonium/OpenRadlr/blob/main/docs/devices.md),
[HEADWIND command observations](https://github.com/vvrnv/wahoo-headwind-controller/blob/master/WahooHeadwindController/HeadwindBLEManager.swift)
and [WearWind](https://github.com/garanj/wearwind).
