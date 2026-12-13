# CIVIC Velxio lab

The integration uses [Velxio](https://github.com/davidmonterocrespo24/velxio/tree/8132e1058608fe00058e926bd7c6018023191578) checked out locally in .tools/velxio. The original four-board file is preserved in virtual-hardware/CIVIC-LoRa.vlx. The extended circuit has twelve device boards, four zone gateways, 259 components and 549 wires.

## Run in this workspace

Run .\velxio.ps1 and .\scripts\editor.ps1 in separate PowerShell terminals. Use [CIVIC](http://127.0.0.1:9201/scenarios), [original](http://127.0.0.1:5178/editor?civic=pilot) or [extended circuit](http://127.0.0.1:5178/editor?civic=cascade). Ports 9201–9204 are separate from the earlier lab. Use .test-velxio/credentials.json for per-zone operator access. Stop with Ctrl+C in each launcher. The earlier offline bundle and public viewer do not include this extension.

Choose S1, sign in, then enable Rainfall. Watch the projected threshold time, downstream paths, A3 caution, B1 route exclusion and B2 light response. The forecast assumes the current faults persist. Edge projects six ticks and sends a predictive advisory through the owning worker. A3 acts only on a fresh advisory and uses existing dwell logic to clear. B1 excludes caution and restriction. B2 and B3 consume A3 warnings. Other profiles expose paths, safety results and current decisions. Forecasting does not implement a predictive intervention for every possible fault. No actual route, pump or emergency system is commanded.

## Live fault controls

Open the extended circuit and the [overview](http://127.0.0.1:9201/) side by side. Select a device from the lower-right panel and sign in with its zone's operator password. The editor has separate in-memory sessions for S1, S2, S3 and S4. Click a fault to enable it. Click again to clear it. Orange buttons show active faults reported by Edge. The overview badge shows the active names. Open the device to inspect its decision and dependencies. Clearing a fault removes the input immediately, but the modeled conditions and recovery timers may persist.

The two pushbuttons on each device board also toggle named inputs. Zoom out or pan to locate them. Dragging a component, turning a non-home potentiometer, editing code and rewiring are outside this binding. Run All is unnecessary. The original pilot is unchanged.

| Device | Button 0 | Button 1 |
| --- | --- | --- |
| A1 | Rainfall | Pump jam |
| A2 | Grid outage | Stale meter |
| A3 | Rising water | Obstruction |
| B1 | Congestion | Detector fault |
| B2 | Motion | Lamp fault |
| B3 | Emergency request | Radio loss |
| C1 | Pollution | Sensor dropout |
| C2 | Vibration | Tilt |
| C3 | Overflow | Sensor dropout |
| D1 | Overload | Sensor dropout |
| D2 | Water leak | Sensor dropout |
| D3 | Gas leak | Sensor dropout |

Open [Home electricity in Velxio](http://127.0.0.1:5178/editor?civic=cascade&device=D1) and [the console](http://127.0.0.1:9204/devices). Readback connects automatically. Sign in as S4 operator to change the virtual input. D1 scales 0–1023 to 0–4000 W, D2 to 0–30 L/min and D3 to a simulated 0–100% leak index. A named local hazard overrides the manual reading until cleared. Automatic releases the override. The device workspace can also release it. WebSockets carry the complete readings. The radio verifies a compact state summary. Run home-velxio.spec.ts with VELXIO=1 to test the three board buttons and analog controls.

The editor launcher installs civicProxy.ts for local login, logout and fault requests. The Edge API authenticates writes and publishes state over WebSockets. For the browser test, start both launchers, then run `$env:VELXIO='1'` and `.\node_modules\.bin\playwright.cmd test velxio.spec.ts -g sync` from apps/console in PowerShell. The test temporarily injects Pump jam, Stale meter, Lamp fault and Radio loss in the running lab. Start with those faults cleared.

## Local Brain

Open [A1 in CIVIC](http://127.0.0.1:9201/brain/S1/A1) and [A1 in Velxio](http://127.0.0.1:5178/editor?civic=cascade&device=A1). Select a device to center its board or press **Locate board**. Click a miniature in the CIVIC overview to inspect its node. Each pair is ordered R1 then R2. Blue indicates standby, green indicates the selected channel and orange indicates an unavailable or rejected channel.

1. Enable Pump jam. The controller selects a reserve and checks two consecutive output samples. The primary remains faulted even when service is protected.
2. Enable the active channel's failure. Observe rollback and transfer to the next eligible channel. Enable Backup feedback loss to reject both channels and escalate. Clear all injected failures to restore normal operation.
3. Try Rainfall to see the A1 forecast and dependent services. Inspect the PIRA decision to see the effect of local constraints. A2 Grid outage also triggers preemptive transfer when the modeled battery has six ticks of supply remaining. Local loads A1, B1 and B2 can use independent backup power after a supply interruption.
4. Use **Isolate** to partition just one gateway's transport. Local policies continue. Reconnect to resume delivery. **Pause transfers** applies to the whole selected zone and returns devices to primary control. Native interlocks and PIRA remain on.
5. Run **Benchmark** on a selected device. Two isolated 24-tick copies start from the same current state with a fixed sample clock, healthy external supply, identical peer observations and a single profile-specific failure for 18 ticks. Only automatic transfer differs. The counts measure valid simulated input and output feedback, including idle outputs. They do not measure equipment life, useful workload, real elapsed recovery time, citywide availability or radio performance.

The worker stores the last 16 transitions per device, the most recent benchmark and channel outcome counts in zone SQLite state. A reserve's preference is (successful transfers + 1) / (successful transfers + failures + 2). Only eligible channels are considered. Ties prefer R1. A working reserve is held until failure or primary handback. Resetting a zone clears its history. Tests on the live lab also contribute to its history.

| Network | Devices |
| --- | --- |
| S1 / G1 | A1, A3, C2 |
| S2 / G2 | A2, C1, C3 |
| S3 / G3 | B1, B2, B3 |

Reserves are simulated alternate I/O channels sharing the same environment and native policy. The circuit represents them with wired indicators on GPIO4 and GPIO5. They do not have independent ESP32 guests, physical power budgets or separate radio chips. A transfer can restore the modeled I/O path while the original fault remains. It cannot remove an environmental hazard, repair a component, or prove network delivery. For a Radio loss transfer, the node waits for a new matching gateway receipt before counting valid samples. Missing receipts trigger rollback and a bounded retry delay. The four SX1262 networks share a host transport process. The relay between zones uses signed local IPC.

## Execution boundary

The imported SX1262 source compiled to virtual-hardware/sx1262.wasm with Zig 0.13.0 and the Velxio SDK. Wasmtime 36.0.0 runs the chip via the upstream Python WasmChipRuntime and SPI fixture. The transport checks connected ANT wiring and board attributes, uses four independent virtual antenna nets, each with one persistent gateway receiver and three transmitters, and requires TX_DONE, RX_DONE, no CRC error and matching eight-byte state before accepting a cross-zone delivery. Frame fields are marker, profile number, sequence modulo 256, output, alarm, validity, availability and advisory. The signed metadata stays in local IPC. This is a compact bridge protocol separate from the pilot's six-byte demonstration cycle. Local same-zone policies keep executing without the gateway. No simultaneous multicircuit contention or RF physics is modeled.

The editor loads the .vlx through importVlxFile and subscribes to the four Edge WebSockets. The readback panel links to the owning console. The native C++ policies drive the lab. The editor controls and monitors the running lab. ESP32 guest code does not run in QEMU here. The original sketch remains an independent demo and the nine additional sketches are standalone indicator examples. No ESP32 guest build, Arduino toolchain, physical board or RF test was completed. Docker Desktop was unavailable. The editor's separate compile service on 8001 is not running. Do not use Run All as evidence of the integrated tests.

## Reproduction notes

For a new checkout, clone the linked upstream revision to .tools/velxio, run npm install --ignore-scripts --legacy-peer-deps in its frontend and run node scripts/copy-monaco.mjs there. Install wasmtime==36.0.0 under .tools/wasm with pip --target. The compiled chip is included. Run python scripts/velxio_project.py to regenerate the circuit. The editor launcher installs the projects, the local panel, the restricted Vite proxy and the focus hook from virtual-hardware into that checkout. No upstream repository changes were published.

Tests run with CIVIC_VELXIO=1 and the node-velxio build. The native harness and 16 core tests passed. tests/test_velxio.py exercises profile faults, including no feedback when unpowered, and forced a dropped chip frame. This matrix checks trace consistency and frame transport, not exhaustive policy correctness. With both launchers running set VELXIO=1 and run Playwright test velxio.spec.ts from apps/console. Chrome verified both imports, B2 decoded frame and workspace link, and the early flood cascade from the Rainfall button. The initial editor dependency install had a native canvas build failure and the initial root redirect lost the pilot query. The repaired browser installation and direct /editor routes passed.



