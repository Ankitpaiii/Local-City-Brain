# CIVIC unified device forecast

Open [Forecast](http://127.0.0.1:9201/forecast) directly or inspect Dependency impact in a device workspace. The sidebar stays unchanged.

## One edge artifact

The four gateways load the same profiles/unified.json with the Python standard library. One pooled 40-tree classifier uses alternating randomized and greedy split searches with a common vote. Device identity and validation cutoffs specialize the shared forest. The node retains nine consecutive valid ticks, normalizing against its policy (A1 critical, B2 inverted darkness, high otherwise). Invalid samples, missing ticks, transmission pause, policy and graph revisions restart the window. A simulated tick represents one second. Scores are uncalibrated.

CIVIC feeds fresh upstream alert and link counts into the forest. The training generator approximates peer alerts with previous-tick threshold crossings on the default graph. The runtime uses actual fresh link summaries. A score above its device cutoff indicates a watch for a crossing within 15 ticks. Current incidents and existing six-step simulated projections take precedence. If the model cannot load, existing projection logic remains available.

For A1 the extended advisory requires a rising four-tick trend and a six-step trajectory whose extrapolated slope reaches critical within 15 ticks. The next real sample must still be rising and the plan current before forwarding the warning through the existing dependency path. Other learned watches are advisory. The forest cannot directly issue actuator commands, change bills or send SMS. The existing 15-minute rainfall chain remains a separate city-scale calculation with different targets and time units.

## Reproduce

Run python scripts/train_unified.py with NumPy and scikit-learn (trained with scikit-learn 1.8.0). Restart gateways after replacing the artifact. The supplied notebook's synthetic generator is adapted in scripts/incident_source.py. It has no live data dependency. The seeded split is by entire episode, 300 training, 100 validation, 100 held out. Validation chooses each cutoff by F1. Only windows below threshold are scored. The trend comparator extrapolates the last eight ticks and uses its own validation cutoffs.

profiles/unified_test.json reports held-out window metrics by device and macro averages for the learned component. They do not measure the full controller, actual city performance, pump savings, latency, or causal improvements over the original CIVIC deployment. Real deployment requires labeled telemetry, alignment of threshold semantics, false-alarm review and matched control trials.
