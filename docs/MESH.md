# CIVIC neighbour forwarding

Open **Start CIVIC.bat**, then [Dependency Map](http://127.0.0.1:9201/map) and [Velxio](http://127.0.0.1:5178/editor?civic=cascade). Refresh existing tabs after an update.

1. In Live, select C2. Open **Nearby relays** and inspect the direct receipt. In Velxio select C2 and use the live **Fail G1** button outside the What-if section. The dashboard follows the same radio journal. Wait for a new packet and its three peer ACKs.
2. Follow each relay ID to the receiving gateway. Compare the frame digests, TX and RX interrupt flags and hop times. Pin a packet in the map or open **Full packet journey**. A radio receipt alone does not prove peer acceptance.
3. Restore G1. A new verified direct packet demonstrates recovery. Historical readings replay in batches after fresh delivery. A total outage can expire live summaries. Historical replay does not reissue their actions.
4. For a safe experiment, select **What-if** on the dashboard or **Nearby relays · What-if** in Velxio. Fail G1 and G3 for C2. Choose **Test isolated route**. A temporary Velxio chip network sends a new test frame. Check the returned hop sequence and matching digests. No live peer ACKs, actions, billing or fault changes occur. Each tab keeps its own draft. Load can change between projection and execution.
5. To compare, expand the relay details on Live. Direct and relayed p50 and p95 use publication to final ACK for packets with three acknowledgements. Counts include incomplete receipts. No-route attempts are counted separately. Dashboard history covers up to 60 publications, the editor uses the short live window. These are unpaired observations, not guarantees of lower latency.

## Boundaries

All 12 base modules are radio peers. Bellandur coordinates, the 215 m radius and six shared forwarding slots per second are simulation settings in profiles/mesh.json. Each path uses at most three distinct relays. Recent measured delay and failures, traffic, model warnings, radio settings, power and alerts affect cost. Live checks eligibility and capacity again before sending. Archive traffic reserves the last slot for live use. A direct alternate is possible when no relay is usable. The primary receiver is tried first on each new publication.

R1/R2 are local output reserves. A nearby radio can forward bytes without taking over the physical job. A completely dead transmitter cannot originate new samples. Same-profile registered sensors at the same named location can contribute advisory estimates. Otherwise the display uses a short recent median when available. Gas, emergency and structural inputs withhold estimates. Estimates never enter control or billing.

This is a software lab. A gateway process hosts the individual virtual SX1262 links. Every next transmission uses the previous receiver's buffer. The radio carries a compact state frame including a fingerprint of the signed envelope. The envelope travels over authenticated local transport. There are no physical RF range measurements or independent relay computers.

## Repeatable checks

Run from the repository root in PowerShell. The two Python drills require an idle demo and temporarily change live simulated faults. Run them one at a time.

```powershell
.\.venv\Scripts\python.exe -m pytest -q tests
npm.cmd --prefix apps/console run build
$env:CIVIC_ROLE_DEMO='1'
npm.cmd --prefix apps/console test -- map-recovery.spec.ts mesh-editor.spec.ts
.\.venv\Scripts\python.exe scripts/check_mesh.py
.\.venv\Scripts\python.exe scripts/check_gateways.py
```
