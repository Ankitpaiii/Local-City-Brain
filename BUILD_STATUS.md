# CIVIC build status · 12 December 2026

## Delivered

Started with an empty workspace. Read all 12 sections of the supplied specification and used the supplied lab image as design guidance. Implemented the native host core, virtual profile adapters, three independent Edge services and per-zone SQLite stores, virtual radio, bounded PIRA forecasts and intent verification, React WebGL console, fault scenarios, roles, integration checks, documentation and offline packaging. All hardware is virtual. No municipal system was contacted.

The Windows launcher tried the specified 8101–8103. Other Python processes were already listening there. They were left alone. The launcher now checks for a free triplet and locks each data directory against a second supervisor. The actual workspace launch used 8201, 8202 and 8203. Check .run/ports.json after subsequent launches.

## Evidence

Windows x64, Python 3.12.11 in .venv, Visual Studio 2022 Community C++17, Node.js 24.11.0, npm 11.6.2, Playwright 1.56.1 with installed Chrome. Commands below use the workspace virtual environment for Python.

|Check|Observed result|
|---|---|
|python scripts/build.py --test|MSVC built the policy executable and test harness. Native checks passed.|
|python -m pytest -q tests/test_core.py|16 passed, 14.04 s on the last run. Includes all nine isolated reference fixtures, generated traffic sequences and pump inputs, invalid and stale frames, cycles, scoring, signed frame tamper and replay rejection, idempotency, expiration, persistence and duplicate incidents.|
|python -m pytest -q -s tests/test_lab.py|1 passed in 91.80 s on the last run. Three real Edge processes, independent Node adapters and radio on test ports 8401–8403. No browser.|
|npm.cmd --prefix apps/console run build|TypeScript and Vite passed. 2,184 modules. Vite warned about a large chunk and ignored a library use-client directive.|
|Playwright test --reporter=list in apps/console against isolated ports 8301–8303|5 passed in about one minute. Verified the overview, zoom/reset, nine unique workspaces, three tabs per device, component inspection, fault injection, preview and execute, failed-lamp gate, refresh, export, navigation, graph, policy update, replay and WebSocket resnapshot after crash.|
|.\\start.ps1 then CIVIC_LIVE=1 with Playwright test live.spec.ts|1 passed in 12.2 s. Read health on each actual port, blocked non-local page requests, picked A1 on the WebGL canvas, checked its trace and reloaded the workspace.|
|python scripts/package.py and python scripts/check_bundle.py|Created Windows x64 archive. Extracted it into a fresh Python 3.12 venv with pip registry and cache disabled. Archive integrity, absence of runtime credentials, all three systems advancing, local JS serving and stop verified.|

The isolated integration run refused anonymous and viewer mutations, unknown ownership, invalid policy and unsafe actions. It registered A1X and approved its link. WAN disconnected, S1 Edge was terminated and the pump started before gateway recovery. The test observed shedding, flood propagation, restricted routing, emergency intent and lighting, a duplicate, a partition, stale route, jam, depleted battery, supply loss, reconnection, a PIRA intent with verification, read-only preview while paused, duplicate intent suppression, expired intent rejection and packet loss. It terminated the radio process and observed A3 respond locally before transport recovery. No tested invariant failed in the final runs.

Final measured PIRA windows from the 91.80 s integration run

|Zone|Samples|p50 ms|p95 ms|
|---|---:|---:|---:|
|S1|114|2.954|5.293|
|S2|120|2.955|3.857|
|S3|105|3.3264|6.8745|

These are local planner durations on one host, measured with perf_counter. No hard real-time guarantee, physical latency or efficiency improvement is claimed.

Browser captures from the running software are available for [overview](docs/screens/overview.png), [device](docs/screens/workspace.png), [map](docs/screens/map.png), [mobile](docs/screens/mobile.png) and [mobile workspace](docs/screens/device-mobile.png). Browser tests used headless Chrome with software WebGL enabled. Normal-run assertions checked page errors, console errors and external requests. The intentional gateway outage test checks resnapshot and permits the expected connection failures while the process is down.

## Issues encountered and corrected

- Sandbox package lookup and localhost connections failed. Installed pinned dependencies and ran networked localhost tests with approved access. System Python was 3.11 and the old MinGW executable failed in the sandbox. Used local Python 3.12 and MSVC.
- The first TypeScript pass caught a missing Spark import. Early Edge startup before assets existed returned HTML for JavaScript. Fixed the import and static mount. Windows default encoding corrupted unit symbols. Explicit UTF-8 corrected them. Repositioned graph nodes after reviewing screenshots.
- An active Windows binary blocked relinking. Stopped the test instance and added incremental native build checks. The first integration harness used an invalid HTTPX header update. Corrected it and reran. A normal browser disconnect could log a WebSocketDisconnect exception during send. Added explicit handling before the live-launch check.
- The five browser cases and full failure drill ran before the final port selection and disconnect-handling adjustments. The live smoke test covers the revised launcher and browser path.

## Remaining scope and verification limits

- No ESP-IDF compile, flashing, GPIO, actuator, RF, hardware watchdog, power rail, sensor accuracy, radio compliance or physical safety validation. Firmware is a shared policy skeleton with disabled hardware ports. No production certification. Linux, macOS, systemd, reverse proxy and TLS arrangements were not run.
- Isolation is per zone on one machine. Devices in a zone share a worker. A virtual supply wire reads S2's last persisted output. Radio uses SQLite inboxes, compact JSON and simulated queue ACKs. It has no real RF link budget, packet fragmentation or independent trust stores. The optional WAN is a state switch. There is no external cloud component. The supervisor restarts exited processes. A blocked native pipe has no hard timeout.
- The model forecasts one device over six ticks with aging peer summaries. It does not integrate an entire future city or offer a second full-city baseline runtime. The comparison retains local interlocks in both branches. Most actions are local, and additional Edge requests matter only when a forecast justifies one. Cause ordering is heuristic. Model assumptions and weights are in docs/ARCHITECTURE.md. Readback and safe shutdown are simulated, with no generalized rollback engine.
- Radio animation samples the latest delivered packet per gateway. Status cards and models represent seeded hardware. Registered instances use the Devices page. Zone decorations remain in screen space when orbiting. The exploded assembly is schematic and component inspection uses adapter state. Execution-path animation indicates recent traces, without independent measured timestamps for every processing stage. History is for the primary metric. Replay steps through retained events rather than restoring the full 3D scene.
- Templates support known profiles and new local targets. There is no arbitrary graph designer, automatic network discovery or distributed graph merge. The graph accepts requires, informs and conflicts through templates. No separate mitigates rule is seeded. Full snapshots use graph versions, while peer messages send summaries. Reset retains bounded audit records. Database initialization is version 1 with WAL recovery. No upgrade from a prior product schema or corruption recovery was tested.
- Read-only access is available on trusted loopback. Demo credentials and keys are stored locally. No external identity provider, encrypted secrets vault, penetration test or public network deployment. Browser tests exercise representative faults, not every combination, and the Python reference covers threshold fixtures rather than a second full controller. No exhaustive long-duration soak, physical mobile device, cross-browser matrix or air-gapped OS test.

Next verification priorities are separate-host transport, stricter timing bounds, longer randomized fault campaigns and hardware-in-the-loop validation with a selected board.
