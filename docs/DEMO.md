# Demo walkthrough

1. Open the local console. Drag to orbit, right-drag to pan, scroll to zoom and reset the camera with the curved arrow. Select any device by its model or labeled button. The Devices page includes extra registered instances.
2. Select S1, sign in as operator or admin and repeat for S2 and S3 using their separate generated passwords. Open Scenarios and choose Run storm. This resets all three simulations. WAN goes offline at tick 3, A1 receives rainfall at tick 5 and A2 overload begins at tick 8.
3. Watch A1 rise through the sustained 40 cm start threshold. Modeled inflow exceeds pump capacity. A2 sheds noncritical banks. At critical water level A1 alerts A3, which restricts routing. B1 excludes the route, B2 raises illumination and B3 queues a local notification. C3 has no flood dependency. Inspect Analysis for input coverage, affected devices and forecast paths.
4. Test isolation by using the S1 admin crash control during rainfall. An already loaded console will mark the gateway unavailable. After restart sign in again. Review the local transitions spanning the outage. A stopped browser has no role in the simulation.
5. Reset all three systems. Wait for a fresh available road. Enable Congestion and Emergency request on B1. Read Events for a PIRA intent and its verification at a safe opportunity. Then enable Obstruction on A3 and wait for the road update. B1 must reject emergency priority on the excluded route.
6. Try a radio partition, packet duplication or 100% loss. Wait longer than the eight-second TTL. Clear the partition and observe new summaries. Grid outage plus battery depletion tests the independent supply feed. An isolated power-loss fault tests a single device.
7. Use Preview in Actions to freeze a forecast. No write is performed. Return to live before requesting an eligible intervention. Replay in Events steps through retained records without reissuing commands. Include decisions to see no-action results.
8. In Settings as admin, register A1X on S1. Approve the compatible power dependency. Inspect it in Devices and edit its policy separately. Reset S1 to remove the extra instance.

All times and thresholds describe this simulation. Live observations, prediction forks and measured host timings have different meanings. See the [model notes](ARCHITECTURE.md).
