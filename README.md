# CIVIC — Local City Brain

A local virtual infrastructure lab with a native C++17 Node, three Python 3.12 Edge gateways and a React/Three.js Console. Hardware, measurements, locations, actuators, radios, WAN and incidents are simulated. The policies, planner, processes, IPC, timing measurements, storage and authorization run on this computer.

![Running CIVIC overview](docs/screens/brain-overview.png)

## Local Brain and Velxio

For the integrated Windows lab install Git, Python 3.12, Node.js with npm and a C++17 compiler. Run `./scripts/setup-velxio.ps1` once from PowerShell. Start `./velxio.ps1` and `./scripts/editor.ps1` in separate terminals. Open [Local Brain](http://127.0.0.1:9201/brain/S1/A1) and the [Velxio circuit](http://127.0.0.1:5178/editor?civic=cascade). See the [lab guide](docs/VELXIO.md) for credentials, fault injection, verification and simulation limits.

The setup script retrieves the pinned upstream simulator. The launcher installs the integration automatically. The [upstream diff](virtual-hardware/velxio.patch) is included for review.

## Start

In PowerShell, from the project folder, run

```powershell
.\start.ps1
```

On Linux or macOS, run `sh start.sh`. Keep that terminal running. Use the addresses printed by the launcher and saved in `.run/ports.json`. It tries ports 8101–8103 first. Those were occupied on the build host, so the verified workspace launch uses [S1](http://127.0.0.1:8201), [S2](http://127.0.0.1:8202) and [S3](http://127.0.0.1:8203). Every Edge serves the built console and can operate with the other browser tabs closed. Use Chrome or Edge for WebGL. Narrow screens use a 2D overview with 3D device views where supported.

- This Windows workspace already has a Python 3.12 virtual environment, native executable, node_modules and built browser assets. They are machine-local.
- A fresh source checkout needs Python 3.12 with venv and pip, Node.js 22+ and npm, plus Visual Studio 2022 C++ tools on Windows or a C++17 compiler named by CXX on Unix. Windows uses the Python launcher to create the environment. The first build downloads pinned dependencies. No network services are required afterward.
- Read-only inspection is open on loopback. The first launch generates unique per-system local passwords in `.run/credentials.json`. Keep that file and `.run/keys.json` private. Select the system in the navigation bar and use **Sign in**. Sessions expire after one hour or Edge restart. Operator can run scenarios and bounded intents. Admin can also approve links, register devices, edit policies and crash a virtual gateway.
- Open **Scenarios** after signing into each system to run the storm. One-zone tests need just that system's login. Inside a workspace use **CIVIC Console** for fault switches, **CIVIC Node** for native traces and **CIVIC Edge** for dependencies. Preview freezes a read-only comparison. Return to live to execute. The Node rechecks every request.
- Stop with `.\stop.ps1` or `sh stop.sh` from another terminal. Reset all three running simulations with `.\reset.ps1` or `sh reset.sh`. Reset clears custom instances, policy edits, queued intents, graph changes, live faults and sample history. Audit history is retained and bounded. Local credentials persist.
- Process logs, SQLite databases and the supervisor's PID list live under `.run`. Avoid running two supervisors against the same data directory. For isolated tests set CIVIC_DATA and CIVIC_PORT together, with the first port ending in 01.

## Build and verify

From a configured environment on Windows

```powershell
.\.venv\Scripts\python.exe scripts/build.py --test
npm.cmd --prefix apps/console run build
.\.venv\Scripts\python.exe -m pytest -q -s tests
```

The integration test starts and stops an isolated stack on 8401–8403. Stop the live lab before rebuilding changed Windows native code. For browser tests use Chrome and an isolated lab. In one terminal run

```powershell
$env:CIVIC_DATA='.test-browser'
$env:CIVIC_PORT='8301'
.\.venv\Scripts\python.exe scripts/lab.py
```

In a second terminal run `npm.cmd --prefix apps/console test`. The tests use temporary lab credentials, change policies and simulate a gateway crash. Use Ctrl+C in the first terminal after testing. For bundled Playwright Chromium, install it locally and set CIVIC_BROWSER to chromium. On Unix substitute .venv/bin/python and npm. See [build evidence](BUILD_STATUS.md).

## Offline distribution

After the native and web builds, run `python scripts/package.py` with a Python installation that has pip and internet access. The script gathers the host binary, static web assets, runtime sources, docs and Python 3.12 wheels for the current platform in `bundle/civic-runtime.zip`. It excludes .run, test data, credentials, Node.js dependencies and the development environment. Use a clean bundle folder for releases. Unpack on a compatible OS and CPU with Python 3.12, venv and pip installed, then run the same launcher. The presence of the wheels directory enables offline installation and skips recompilation. This package is for running the demo. Use the source workspace for development and Playwright.

## Guides

[Demo](docs/DEMO.md) · [Architecture and PIRA](docs/ARCHITECTURE.md) · [API](docs/API.md) · [Safety](docs/SAFETY.md) · [Hardware migration](docs/HARDWARE_MIGRATION.md) · [Test evidence and limits](BUILD_STATUS.md)
