# CIVIC | Failure and recovery demonstration

Start with the new [gateway failover drill](GATEWAY-FAILOVER.md). It includes an isolated profile, per-packet evidence and the hardware boundaries.

## Before the judges arrive

Run .\velxio.ps1 and .\scripts\editor.ps1 in separate PowerShell windows. Wait for the four gateways. Use a demonstration account and keep billing in SMS preview. A configured gateway can send real messages. Avoid resetting an existing lab. Sign in separately in the editor and console for the relevant zones using local credentials. Do not project credentials.

Open [Overview](http://127.0.0.1:9201/), [Velxio B1](http://127.0.0.1:5178/editor?civic=cascade&device=B1), [Local Brain](http://127.0.0.1:9201/brain/S3/B1), [A1 latency](http://127.0.0.1:9201/latency/S1/A1), [Dependency Map](http://127.0.0.1:9201/map) and [Scenarios](http://127.0.0.1:9201/scenarios). Check all four zones are running, the relevant faults are clear, radio partitions are off, Auto is active and live samples have accumulated. Do not press Run All in Velxio. The native lab runs separately. Allow about two minutes for the first readings and logins.

## Seven-minute script

### 0:00–0:45 | The problem

“If a cloud link goes down, a drain still needs to be pumped. If a detector goes silent, the system must distinguish missing information from a confirmed road hazard. CIVIC keeps decisions local and records what happens before, during and after a failure.”

Show the four zones. S1/G1 runs drainage A1, road A3 and structure C2. S2/G2 runs energy A2, environment C1 and waste C3. S3/G3 runs traffic B1, lighting B2 and emergency B3. S4/G4 runs electricity D1, water D2 and gas alarm D3. Node runs the C++ control policy, Edge manages dependencies and decisions, Console shows the live state. The four zones are software processes on one host.

### 0:45–1:30 | Follow one packet

Show B1 in Velxio and S3 in the console. A local tick reads inputs, checks fresh dependencies, runs the native policy and checks virtual actuator feedback. A powered device journals readings. It normally publishes on change, reconnection or every third tick. Show the live trace, board, gateway and age of the last received frame.

The gateway receives eight virtual state bytes and an eight-byte fingerprint of the signed packet. The receiver process checks the chip IRQs, CRC status and byte equality. Peer workers validate the signed envelope independently. Expand one trace to show the difference between radio RX, inbox insertion and peer ACK.

### 1:30–2:50 | Fail the primary, then the reserve

Select B1 in Velxio. Fail G3 and observe the attempted gateways and verified receipt. With G4 available it should receive the next new packet. Then enable Radio loss. Show the reserve transmitter ID, two distinct frame checks and three peer results.

Fail the currently active reserve using R1 failure or R2 failure. Show rollback and the other reserve. Fail both briefly. Show Escalate and watch the receiving timestamp stop advancing. A previous success badge alone is not evidence of current delivery. Clear both reserve failures and Radio loss. Watch Handback and Primary. The local controller checks stability for two ticks and verifies output. Restoration of the primary fault is an operator action in this drill.

Restore G3. Show the first new G3 receipt. Local reserves replace transmitters. Gateway failure changes receivers. These are two separate decisions.

### 2:50–4:05 | Show a 15-second communications outage

Select A1 under Latency, sign into S1, and record the latest normal packet delays. Choose 15 seconds and Pause transmission. Watch the heartbeat gap, last packet age, queued readings and dependency status. The worker remains powered and sampling. No delivery in the gap means unknown delay, not zero. Allow automatic resumption. Point out time to first accepted packet, that packet's transport delay, remaining backlog and subsequent live delays. Compare the same measures before and after.

Current state goes first. A fresh accepted packet opens the archive window. Watch the last decoded batch, receiver and pending readings. Journal data crosses the virtual chips and never replays commands. A power outage without reserve creates a sampling gap.

### 4:05–5:00 | Separate cloud, radio and process failures

In Scenarios toggle S1 WAN offline. Show continued local ticks and control, then restore WAN. The switch is simulated. In Velxio, Disconnect partitions the entire selected zone's radio relay. Show missing peer delivery while local processing continues. Reconnect before the next step. If time permits, use Crash gateway on a demonstration zone. The supervisor waits about eight seconds before restarting its local receiver and API processes. The native worker and radio relay are separate processes. This does not demonstrate a physical gateway losing power. Sign in again after restart.

### 5:00–6:00 | Demonstrate cascading risk

Use [3D City](http://127.0.0.1:9201/simulation) or Velxio to enable A1 Rainfall. Show water level, output and the A1 → A3 → B1 dependency path. Explain the difference between an advisory and a confirmed crossing. Only describe actions that the current logs show. Clear Rainfall. The water level and recovery timers may take time to settle.

Open [Forecast](http://127.0.0.1:9201/forecast). Nine valid observations and fresh upstream signals feed a shared synthetic-trained forest. Six-step local projections and current incidents take priority. A1 can forward an earlier advisory when projected and measured growth agree. Other learned watches are advisory. The 15-minute rainfall calculation has different inputs and is not a measured real-world failure probability.

### 6:00–7:00 | Evidence and close

Use Benchmark for the same device. Observe and Auto are compared on a paired local replay with 18 fault ticks in 24 total ticks. Show actual up ticks, down ticks and first service. This is not a live network SLA. If asked, show S4 household billing and the health or latency overlay as applications of the same data. The map reuses the same device identities. Additional homes are virtual meters. Do not expose residents' personal data.

“Our contribution is keeping local decisions available, verifying reserve service, exposing stale dependencies and separating live recovery from historical catch-up. Our next milestone is independent radio paths on physical boards.”

## Historical evidence before gateway rerouting

The measurements below describe the previous implementation. Use the current packet journey for the live demo.

On 13 December 2026, B1 used radio-b1 and G3 at tick 40 on primary, tick 43 on R1 and tick 49 on R2. With both reserves failed at tick 55, the latest S4 receipt was tick 51. By tick 59 primary service had returned. During an S3 partition at tick 67, S4 was still at tick 57. By tick 72 after reconnection it had received tick 71. These are sampled checkpoints, not guaranteed response times.

A1 paused at tick 40 and restarted at tick 55. Normal receipt delays at ticks 30, 33, 36 and 39 were 481, 464, 482 and 476 ms. The first restored packet took 418 ms in transport and arrived 453 ms after transmission resumed. Later samples were 442, 460 and 492 ms. All 21 journal records across ticks 40–60 matched S2 archive records by device, tick, time and value. A single local run does not establish an upper bound.

## Implementation references

- [Sampling and publication](../services/edge/node.py), [reserve state machine](../services/edge/brain.py), [virtual input substitution](../services/edge/adapters.py)
- [Chip transport](../services/edge/velxio.py), [relay and receiver](../services/edge/radio.py), [archive recovery](../services/edge/recovery.py), [supervisor](../scripts/lab.py)
- [Hardware limits](VELXIO.md), [forecast limits](UNIFIED.md), [map scope](BENGALURU.md), [billing scope](BILLING.md)
