# CIVIC gateway failover

## Run the isolated demo

From the repository root use two PowerShell windows.

```powershell
.\velxio.ps1 -Demo
```

```powershell
.\scripts\editor.ps1
```

The demo uses .test-gateway and the usual lab uses .test-velxio. Run only one at a time. Each data directory has a private credentials.json. Stop the demo with Ctrl+C in its launcher or use the following from the project root.

```powershell
$env:CIVIC_DATA='.test-gateway'
.\.venv\Scripts\python.exe scripts/lab.py stop
```

Use .\velxio.ps1 without -Demo to return to the normal accounts and billing configuration. Leave live SMS disabled during drills. First-time Velxio setup is in [VELXIO.md](VELXIO.md).

## Demonstrate in 90 seconds

1. Open [Velxio B1](http://127.0.0.1:5178/editor?civic=cascade&device=B1) and [B1 packet journey](http://127.0.0.1:9203/latency/S3/B1). Sign in separately with the S3 operator. Use the CIVIC panel. Keep automatic transfers on.
2. Show the **Primary** transmitter, G3 receipt and three peer results. Pin an individual packet with the dropdown. Expand its timestamps, then resume live. Timestamps are UTC. The origin clock measures all displayed elapsed times, including transport delay and software work.
3. Click **Fail G3** in either view. The lab supervisor stops that local receiver process. G3 stays down until restored. The S3 control API, worker and sensors keep running. Watch B1, B2 and B3 change receivers on their next publication. In the packet journey read the attempted gateways in order and check the peer ACKs. A packet already received before failure can still finish delivery.
4. Enable **Radio loss** on B1. Watch the radio change to the selected reserve. Fail that reserve to test the other transmitter. Look for two distinct verified frames before calling it protected. Clear both faults. The primary resumes after its local stability checks.
5. **Restore G3**. After its probe succeeds, the next new packet tries G3 first. Use the packet selector to compare an earlier route with the restored one. The [dependency map](http://127.0.0.1:9201/map) shows the failed receiver and recent alternate receipts. A route change alone does not mean the service failed.
6. To test full loss, repeat Fail on each zone using its own login. All paths should show **No route**. Let the heartbeat go silent. Restore one receiver, observe fresh ACKs and inspect archive progress. Restore every other receiver before leaving. **Isolate** is different. It deliberately blocks the zone's radio traffic, including alternate routes. **Crash gateway** also stops the API in the local lab, so the dashboard can disconnect and require another login.

## What crosses each boundary

- Each gateway runs its own Python process, socket and Velxio WASM chip context. The relay tries the home receiver first and then the other three cyclically. S3 uses G3, G4, G1, G2. These are alternate receivers, not a sequence of radio hops. A failed probe, partition, socket error, invalid response or failed frame check prevents that route from delivering. Only one verified result feeds peer delivery.
- The transmitter comes from the published sample. Each device has a primary and two additional SX1262 components in the generated circuit. The host reads receiver eligibility from the project and instantiates a tuned transmitter/receiver pair per active path. ANT wiring depicts home coverage. Secondary coverage is software-configured. The chip host drives SPI. The three radios share one local sensor/control model. They do not survive loss of the entire node worker or host.
- A live TCP request carries the signed summary. The chip sends eight state bytes plus an eight-byte SHA-256 fingerprint of that envelope. A matching receive buffer, TX and RX IRQs, CRC check and authenticated response gate onward delivery. The relay checks the returned envelope. Other zones receive independent signed software inbox deliveries. Peer workers validate the signature, time and ordering. **ACK** is their committed acceptance record, not a physical return transmission. Inbox writes and peer ACKs are separate. Peer results are read from local databases.
- After fresh acceptance at the next zone, the archive worker sends actual journal data in 22-byte records through the receiver. It checks the decoded records before committing the batch. Up to ten readings fit in a 220-byte frame. Bandwidth and live delay reduce this limit. Failure leaves the cursor unchanged. Archived values cannot enter the control inbox. Missing samples during power loss cannot be recreated.
- The ledger retains about 15 minutes. The console lists the most recent 32 live attempts and the last archive batch. The editor follows the latest attempts. The per-zone GET /api/v1/journeys/B1 endpoint on S3 returns up to 60. Queued data can expire or be superseded. A failed live packet stays failed even when a later archive batch carries that reading.

## Separate receiver hosts

Use matching project versions, Python environments and Velxio dependencies on both machines. Run the lab once to provision gateway-keys.json. Only provision the chosen gateway's individual key privately to its host. Never copy the billing DB, all keys or user credentials. Synchronize both clocks within ten seconds. The example moves G4. The remote process binds loopback and accepts authenticated requests over an SSH tunnel. SSH access must already be configured.

On the receiver host set CIVIC_G4_KEY through a private environment or secret manager, then run

```powershell
$env:CIVIC_PORT='9201'
.\.venv\Scripts\python.exe -m services.edge.gateway G4
```

On the lab host keep this tunnel open, replacing user and host with your SSH destination.

```powershell
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:9214:127.0.0.1:9214 user@host
```

Start the demo in a separate lab terminal.

```powershell
$env:CIVIC_REMOTE='G4'
.\velxio.ps1 -Demo
```

CIVIC_REMOTE accepts comma-separated G1 through G4. Receiver ports default to 9211–9214. CIVIC_G4_PORT overrides G4's local endpoint. Remote failure injection excludes the endpoint locally. To demonstrate an actual remote process exit, stop the remote worker. The lab does not manage its restart. Clear CIVIC_REMOTE before returning to all-local operation.

The orchestrator, peer workers, archive databases and UIs still use the lab host. Separate laptops, physical ESP32 boards, RF propagation, simultaneous collisions and real-world timing remain unverified. This is a virtual hardware experiment.

## Repeatable tests

With only the isolated demo running, run .\.venv\Scripts\python.exe scripts/check_gateways.py. It checks B1 primary, both reserves, alternate gateways, blackout and catch-up. With the editor also running, set CIVIC_GATEWAY_TEST=1 and run the Playwright gateway.spec.ts test from apps/console. Run the two drills sequentially. The automated drills inject faults into the demo and restore the controls afterward.
