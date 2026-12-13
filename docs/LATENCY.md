# Live telemetry recovery

Open [Latency](http://127.0.0.1:9204/latency) and sign in as the S4 operator. Choose D1, wait for the baseline, then pause transmission for 15 seconds. Leave D2 and D3 running. The sender keeps sampling. The drill ends automatically even if the browser is closed. A manual reconnect is available. Use the zone picker for S1 through S3.

The graph uses signed packets accepted by the next zone's worker (S1 → S2 → S3 → S4 → S1). Each pulse represents a packet. Stable sensors normally publish every third tick, with earlier messages for transitions. An arrival within five seconds counts as heard. A missing pulse indicates communication silence. Other causes include power loss, relay failure or a paused worker. A responding sensor can report invalid data. Dependency freshness separately uses the configured link TTL, normally eight seconds.

## Measurements

- The graph covers 150 seconds. Points measure packet timestamp to signature and sequence acceptance on the same host clock. The gap has no latency samples. A packet already in flight can arrive after the pause begins.
- First fresh packet measures from scheduled restoration or manual reconnect to acceptance of a packet sent after restoration. This includes waiting for the sample. Browser refresh and actuation are separate delays.
- Normal p95 uses up to 30 packets preceding the drill. Recovery p95 uses up to 30 following restoration. Nearest-rank p95 with ten observations is the maximum. The comparison resets 150 seconds after restoration.
- Pending readings include normal in-flight samples. A return to a small fluctuating count is expected. Archive progress is independent of control readiness.

## Why old packets cannot block live decisions

Each powered virtual device records value, validity, output and time in its zone's SQLite journal. Retention is approximately 86,400 simulation ticks. A hardware power failure cannot create new readings. The live relay collapses superseded states per source, prioritizes alarms and rejects frames outside their delivery budget. The simulated uplink accounts for one radio transmission per snapshot, with separate inter-zone deliveries. Receiver workers check for packets between sensor ticks.

After fresh authenticated delivery, a background worker archives journal rows through the latest accepted tick. The destination deduplicates by device, boot and tick. The Velxio lab sends the encoded readings through a verified receiver, up to 10 per frame below 800 ms, 8 below 1,500 ms and 2 at higher delay. Bandwidth may further limit batches. The basic lab uses a local copy with limits of 32, 8 and 2. The archive never feeds the live control inbox.

SQLite, CPU and disk contention can affect timing. Real RF performance remains unmeasured. See [Gateway failover](GATEWAY-FAILOVER.md).

## Reproduction

Run `python scripts/latency_benchmark.py` in the configured project environment with ports 8501–8504 free. The isolated software lab seeds 80,000 synthetic journal entries and advances its source tick for unique IDs. It captures ten real normal and ten post-reconnect packets, with the actual packet times printed as JSON. It checks that background history makes progress and remains backlogged. It does not time a full archive drain or emulate a physical network.

For the live Velxio test, set `VELXIO=1` and run `npx playwright test latency.spec.ts` from apps/console with the four-zone Velxio lab running. This test temporarily silences the first S4 device. Do not overlap it with other network drills.
