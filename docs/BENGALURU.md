# Bengaluru 3D City

Start the standard Velxio lab and editor using the [lab guide](VELXIO.md). Open [3D City](http://127.0.0.1:9201/simulation) from the console or open the page directly in a second window. WebGL 2 is required. Drag to orbit, right-drag to pan, scroll to zoom. The former district remains at /district.

## Demonstration

1. Select Bellandur. Click A1 Drainage, sign in to S1 as operator and toggle Rainfall. The map sends the same authenticated fault command as Devices. Clear it from either interface. Leaving the map does not clear faults.
2. Open /map, /latency/S1/A1 and the Velxio editor alongside the map. The simulation uses the four live gateway streams and the same 12 boards. A repeated municipal label in another neighbourhood represents that same board. It is not an independently instrumented neighbourhood. Metro close-ups focus on the railway. Selecting a channel switches to an area view.
3. Turn on Heat map. Health uses each device's live status and fault flags. Latency uses the latest fresh delivery sample in ms from each gateway's latency API, with display bands at 250 and 1000 ms. No fresh delivery appears grey. This is a point overlay, not a measured surface between sensors.
4. Use Pause transmission to demonstrate a missing heartbeat. Use Reconnect or wait 15 seconds. For an ambulance demonstration use B3 Emergency request with A3 Obstruction or Rising water. Choose the active incident to change animation focus. Only one foreground incident is animated at a time. Vehicle motion, traffic, weather effects and travel distances are illustrative local animations. They are not observed road or transit conditions. Physical wiring, public traffic systems and real emergency services are not controlled.
5. Sign in to S4 and choose Homes or use Locate on map in Billing. The first home uses D1/D2 and the separate gas volume input. D3 is the leak sensor. Additional homes have their own virtual meters. The first placement is a deterministic demonstration location, not an address lookup or resident tracking. S4 admins can move a household by choosing a neighbourhood, selecting a building and saving. The saved assignment is shared across signed-in clients. Names and balances require S4 access. The 3D view does not create an SMS configuration. Existing live SMS settings still apply to simulated usage.

## Sources

Adapted the Three.js renderer, station network, route geometry and neighbourhood tiles from [PavanGowda04/civic_city_simulation](https://github.com/PavanGowda04/civic_city_simulation/tree/8eb5cb62414c2b54ca04ec1431aa490d2b0847ab/simulation-3d/apps/console). The upstream repository did not identify a software license. Confirm permission before redistribution. Recorded fault and sensor replay files are excluded.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The source tiles are included in apps/console/public/assets/bengaluru. The derived building catalog in profiles/buildings.json contains approximate longitude, latitude and render height for candidate map pins sampled from the building polygons. Elevations, facades, transit schedules and building uses are illustrative.
