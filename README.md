# CIVIC · A Local City Brain

**Track 2 · Smart City IoT · PS5**

Code Rangers · CHRIST UNIVERSITY

How should a city respond when nobody is online to tell it what to do? CIVIC runs safety checks close to each sensor. A junction can enter a safe signal phase, a power controller can shed noncritical load and a home can raise a gas alarm without waiting for a cloud request.

[Run the lab](#run-the-integrated-lab) · [Try a failure](#follow-one-packet-through-a-failure) · [Model results](#prediction-and-recovery) · [Nine-slide presentation](Submission/CIVIC%20-%20Code%20Rangers%20-%20Round%202%20PS5%20-%20All%2012%20Modules.pptx)

![CIVIC dashboard showing twelve modules across four zones](docs/screens/lab-dashboard.png)

**What runs here** — The C++ rules, Python workers, gateway processes, authentication, SQLite journals, timing measurements and web console run locally. Velxio simulates the boards and radio hardware. The 3D city uses simulated incidents and motion. The default lab shares one host. A configured Traccar gateway can send **real SMS**. Keep preview mode on for demonstrations.

## Run the integrated lab

Use Windows PowerShell, Git, Python 3.12 with the Python launcher, Node.js 22+ with npm and Visual Studio 2022 C++ build tools. The initial setup downloads dependencies and a pinned Velxio checkout.

```powershell
git clone https://github.com/Ankitpaiii/Local-City-Brain.git
Set-Location Local-City-Brain
.\scripts\setup-velxio.ps1
.\velxio.ps1 -Demo
```

In another PowerShell window, run `.\scripts\editor.ps1` from the repository root. Keep both terminals open. Sign in separately in the two interfaces using the appropriate zone account from `.test-gateway/credentials.json`. Never commit this file or gateway keys.

| Open locally | What to inspect |
| --- | --- |
| [Console](http://127.0.0.1:9201/) · [Scenarios](http://127.0.0.1:9201/scenarios) | Device readings, fault controls, output feedback and events |
| [Velxio](http://127.0.0.1:5178/editor?civic=cascade) | 12 virtual boards, 4 receivers and reserve channels |
| [Dependency map](http://127.0.0.1:9201/map) · [Local Brain](http://127.0.0.1:9201/brain/S1/A1) | Prerequisites, warnings, backup selection and rollback |
| [Forecast](http://127.0.0.1:9201/forecast) · [Packet journey](http://127.0.0.1:9203/latency/S3/B1) | Risk estimates, heartbeats, sequence numbers and peer acknowledgements |
| [3D Bengaluru](http://127.0.0.1:9201/simulation) · [Billing](http://127.0.0.1:9201/billing) | Device locations, incident animations, household meters and prepaid reminders |

Stop the launchers with Ctrl+C. For the regular lab use `.\velxio.ps1` without `-Demo` and credentials in `.test-velxio/credentials.json`. Both modes use ports 9201–9204 and cannot run together. See the [Velxio setup guide](docs/VELXIO.md).

## Twelve modules

| Zone | Device | Input | Local response |
| --- | --- | --- | --- |
| S1 | A1 Drainage | Canal level and float | Run the pump when safety checks pass |
| S1 | A3 Road | Water depth and hazards | Post a warning or restrict the crossing |
| S1 | C2 Structural | Vibration and tilt | Flag an inspection |
| S2 | A2 Energy | Load and supply | Shed a noncritical bank |
| S2 | C1 Environment | Particulate concentration | Warn of exposure |
| S2 | C3 Waste | Bin fill level | Request collection |
| S3 | B1 Traffic | Queue and priority requests | Select a signal phase with clearance checks |
| S3 | B2 Streetlight | Ambient light and motion | Adjust brightness |
| S3 | B3 Emergency | Incident severity | Activate the beacon |
| S4 | D1 Electricity | Demand | Flag overload |
| S4 | D2 Water | Flow | Flag suspected leakage |
| S4 | D3 Gas | Leak index | Raise a local alarm |

**CIVIC Node** runs the [C++ policies](firmware/core/policy.hpp) and checks actuator feedback. **CIVIC Edge** manages [zone state](services/edge), forecasts, dependency checks and signed updates. **CIVIC Console** presents live events and controls in [React](apps/console). The [device profiles](profiles/manifests.json) define each sensor, output, policy and fault set.

| Velxio circuit | Dependency map |
| --- | --- |
| ![Virtual hardware and radio controls](docs/screens/lab-board.png) | ![Dependencies between affected services](docs/screens/lab-graph.png) |

## Follow one packet through a failure

1. Open [B1 in Velxio](http://127.0.0.1:5178/editor?civic=cascade&device=B1) and its [packet journey](http://127.0.0.1:9203/latency/S3/B1). Sign in as S3 operator. Pin a packet and inspect its G3 receipt and three peer results. Resume live updates.
2. Select **Fail G3**. The receiver stops while the zone worker continues. Watch the next packet try another receiver, normally G4. Inspect the peer acknowledgements separately from the radio receipt.
3. Inject **Radio loss** to test a failed transmitter. Check which reserve takes over and wait for two verified frames. Clear the fault and restore G3.
4. For a total outage, fail all four receivers using their respective zone accounts. Check the missing heartbeats and queued readings. Restore one receiver and watch live data resume before archived batches drain. Restore all receivers before leaving.

![Packet trace showing B1 delivery through G4](docs/screens/lab-journey.png)

Peers verify message authentication, age and duplicates. An old archive entry cannot issue a fresh command. A missing report indicates uncertainty. It does not prove that a road is clear or blocked. [Gateway drill](docs/GATEWAY-FAILOVER.md) · [Latency and replay](docs/LATENCY.md) · [Safety boundaries](docs/SAFETY.md)

## Prediction and recovery

The [training script](scripts/train_unified.py) builds one 40-tree classifier for 12 devices. It splits synthetic episodes into 300 for training, 100 for validation and 100 for testing. Nine consecutive valid readings and fresh upstream context support a 15-tick forecast. Missing readings reset the window. The model advises the local controller and cannot directly operate hardware, bill a household or send SMS.

| Synthetic evaluation | Macro F1 | Trend baseline | Precision | Recall |
| --- | ---: | ---: | ---: | ---: |
| [Deployed edge model](profiles/unified_test.json) | 0.698 | 0.661 | 70.3% | 70.7% |
| [Separate notebook experiment](docs/CIVIC-Training.ipynb) | 0.672 | 0.652 | 55.8% | 85.6% |

The edge model beat its trend baseline on ten modules. Electricity and water scored lower. These are synthetic results, not field guarantees. See [training and evaluation](docs/UNIFIED.md) for reproduction and limitations.

The [recovery engine](services/edge/brain.py) separately ranks reserves using previous successes and failures. It checks feedback, rejects failed transfers and escalates when no reserve is verified. A restored primary must pass checks before handback.

![A1 reserve after sensor dropout](docs/screens/lab-protected.png)

## Bengaluru and household services

The [3D map](docs/BENGALURU.md) shares fault commands with the dashboard. Select a device, compare health and latency overlays, or request a simulated ambulance while changing road conditions. Repeated map pins can represent the same board.

![Bengaluru with device locations](docs/screens/lab-city.png)

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Renderer and neighbourhood assets adapted from [Pavan Kumar’s simulation](https://github.com/PavanGowda04/civic_city_simulation). See [sources and reuse notes](docs/BENGALURU.md#sources).

S4 administrators manage households, building assignments, prepaid plans and Traccar settings. Operators have read-only billing access. The gas consumption meter is separate from the D3 leak reading. In the recorded test the gateway accepted all three utility reminders. The recipient confirmed the electricity message. [Billing guide](docs/BILLING.md)

![Anonymized gateway acknowledgements for electricity, water and gas](docs/screens/lab-sms.png)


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
