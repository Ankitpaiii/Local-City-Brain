# Local API v1

Append /api/v1 to each address in .run/ports.json. Default ports are 8101–8103. The current workspace uses 8201–8203. Each process provides its own /openapi.json, for example [S1 OpenAPI](http://127.0.0.1:8201/openapi.json) on the build host.

|Method and path|Purpose|
|---|---|
|GET /health, /systems|Process ID and tick, or complete zone snapshot|
|GET /devices, /manifests|Local inventory with runtime state, or manifest list|
|GET /devices/{id}/history, /devices/{id}/decisions|Recent sensor history and logged traces|
|GET /graph, /graph/{version}, /proposals|Active graph, retained revision, pending templates|
|GET /events, /export|Latest 100 records or retained JSON download|
|GET /transport|Live worker heartbeat, queues and delivery counters|
|POST /login, /logout|Role and password to exchange for token, or invalidate bearer|
|POST /devices/{id}/preview|Forked model without any write|
|POST /devices/{id}/execute|Operator submits an idempotency UUID as id|
|POST /devices/{id}/faults|Operator supplies manifest fault name and boolean enabled|
|POST /devices/{id}/policy/validate, /policy/update under the same device|Admin supplies a values object with the complete policy|
|POST /devices|Admin supplies profile, profile-prefixed id and location|
|POST /approve/{source}/{target}|Admin approves one existing template|
|POST /scenarios/{action}|Operator play, pause, step, storm, reset, online, offline. Admin crash and cycle|
|POST /transport|Operator replaces partition, duplicate, latency in ms, loss in percent, bandwidth in bytes/s and queue frames|
|WS /stream|Origin-checked snapshot then ordered field replacements|

Example bodies for login, fault injection and transport

```json
{"role":"operator","password":"<generated local password>"}
```

```json
{"name":"Rainfall","enabled":true}
```

```json
{"partition":false,"loss":5,"latency":400,"duplicate":false,"bandwidth":4096,"queue":48}
```

Use application/json and Authorization Bearer followed by the returned token on writes. Errors include 401 for missing or expired authorization, 403 for insufficient role, 404 for unknown ownership, 409 for a rejected request or missing observation and 422 for invalid parameters. Execution returns pending. Match the intent ID in subsequent verification or rejection events. Measurements use the unit in the manifest. Predictions are under plan.options[].model and never overwrite observed frames.

WebSocket sequence starts at zero on every connection. The first data object is complete. Each subsequent data object overwrites only supplied top-level fields, including replacement arrays. A gap or disconnect triggers resubscription and a fresh snapshot. No client-side decision engine is involved.

The radio envelope schema in shared/schemas/event.py uses version, event ID, origin, boot epoch, sequence, type, Unix milliseconds, TTL seconds, priority, payload and truncated HMAC. The simulation epoch survives worker restarts and changes on scenario reset. Peer sequence and time cursors reject duplicates. Commands are local SQLite intents and never travel over the simulated radio.
