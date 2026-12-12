# Runtime boundaries

The supervisor starts seven Python children. Each of three Node adapters has its own C++ host subprocess serving flat numeric JSON lines. Each of three FastAPI processes starts a separate native evaluator on demand for read-only forecasts. A seventh Python process handles virtual radio. No central API, internet route or browser callback drives a Node tick. A worker hosts multiple devices with separate persisted memory in one zone. Devices within a worker share a failure domain.

|System|Preferred port|Seed devices|
|---|---:|---|
|S1|8101|A1 drainage, A3 road, C2 structural|
|S2|8102|A2 energy, C1 environment, C3 waste|
|S3|8103|B1 traffic, B2 streetlight, B3 emergency|

A zone uses one SQLite WAL file. A transaction serializes sampling, safety checks, feedback, history, intent completion and the new state. Edge computes on a detached snapshot, then checks the observation ID and policy and graph revisions before committing. Schema version 1 initializes missing tables. Periodic pruning targets 3,000 samples, 4,000 events, 100 graph versions, 2,048 intents and 512 radio cursors per zone. The watchdog restarts exited workers, waiting eight seconds for gateways and radio. A gateway restart preserves the zone state and revokes its in-memory sessions. The supervisor is local orchestration. A host crash still affects the whole lab.

The simulator assumes one virtual second per tick. A monotonic clock paces ticks. Wall time dates packets, marks observations and prevents paused intents from surviving indefinitely. A pause stops local tick processing. Radio continues to age packets. Cross-zone pause and step commands are individual HTTP requests, so hardware scheduling can affect interleaving. Initial values and the radio PRNG seed are fixed. The independent supply wire samples the latest persisted S2 supply state even during a radio partition. Loss of the physical host is outside this model.

## Profiles and graph

The seed registry is in profiles/manifests.json. Each model has independent input, output and fault adapters plus a native transition in firmware/core/policy.hpp. Health includes power, sensor validity, modeled actuator faults, alerts and hard dependency freshness. A2's three banks are noncritical. The simulated battery is a bounded charge counter. Other independently powered devices have a local supply switch. B1 represents the shared junction as one phase code. NS and EW cannot be green simultaneously. Two simulated seconds of yellow and two of all-red separate routes. Only model advisories and simulated outputs exist.

Links point from prerequisite to dependent. Only a trusted profile template can produce an approval proposal. Seed links are preapproved. Newly registered target instances require explicit admin approval. Graph snapshots have local versions. Peers send a version and state summary rather than replicating an entire database. A soft link can inform a warning. A hard link blocks an Edge intervention if stale, unavailable or conflicting. An absent gateway cannot veto A1's local wet-float logic. Traversal visits each reachable ID at most once with a 64-device bound.

## PIRA

For each new observation, Edge records the sensor values, input trace, graph and policy version. The hypothesis list puts supply, validation and feedback evidence ahead of peer warnings and local threshold evidence. Confidence is the fraction of inbound links fresh, with no missing prerequisites giving 1. It is not a probability of correctness.

A fork copies the device and known inputs. It simulates six one-second steps with unchanged faults, evolving physical state, aging peer summaries and native safety logic. The baseline retains autonomous Node behavior with no additional Edge request. The intervention submits one authorized request on the first forecast tick. This avoids an unsafe comparison against a controller that disables local interlocks.

The baseline scores zero. Eligible interventions receive

```text
100 × (baseline mean burden − candidate mean burden)
− 0.5 × additional output transitions
− 0.2 × additional mean normalized duty
− 0.1 − fraction of missing inbound observations
```

These are illustrative utility weights. Duty counts the pump on fraction or lamp brightness fraction, zero for other models. Burden is a model variable, not an empirical risk. It uses tank excess over stop level relative to remaining depth, residual overload divided by capacity, an unposted restriction, queue / 200 plus unserved valid priority demand, unmet lighting demand, unacknowledged incident severity or missed anomaly warning. Unavailable inputs or feedback faults incur one unit. See burden() for exact conditions. Ties favor local control. A redundant request generally loses. B1 can advance eligible emergency priority at a safe clearance. The integration test exercises a winning candidate and readback.

Intents carry an idempotency ID, source trace, revisions and a limit of two ticks or four wall seconds. Only one wins per tick. The Node rechecks live inputs and all hard gates. It records verification, conflict or refusal. Failed pump or lamp feedback inhibits the output. No reversal of an arbitrary external command is attempted. The adapter models successful feedback as command readback unless faulted. Latencies are local software measurements from perf_counter. Dashboard percentiles use nearest ranks over up to 500 PIRA evaluations. They exclude transport, rendering and physical I/O.
