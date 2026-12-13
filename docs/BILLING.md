# S4 prepaid billing lab

Open [Billing](http://127.0.0.1:9201/billing) and sign in to S4. The Velxio lab generates role credentials in `.test-velxio/credentials.json`. Restarting the gateways invalidates previous sign-ins. Refresh the page if the old dashboard is cached.

## Households and permissions

S4 operators have read-only billing access. Select a household to see its house number, owner, current readings, usage since recharge, total consumption, spending and remaining balance. The operator billing API omits mobile numbers, SMS history and gateway details. Separate lab and Velxio controls retain their existing permissions.

Sign in as S4 admin to register the first household or choose **+ Add household** to register another. Give each home a unique house number. Select the home and choose Electricity, Water or Gas to set its individual prepaid plan and recharge it. Each house has its own credit, alert thresholds, activity history and SMS settings. New homes start in preview. Configure live SMS separately for each consenting recipient.

Only the first registered home uses S4's D1 and D2 readings. Additional homes have independent software meters starting at zero. After the first virtual recharge, use **Apply reading** to set consumption in W, L/min or m3/h. These readings continue until changed, even when another house is selected. The house number is a label. Editing it does not reassign the hardware.

## Demonstration

1. As admin, register Home 01 with an owner and an international phone number including the plus sign. The three S4 meters represent one household. Editing the owner preserves its existing ledger. A changed number disables live SMS.
2. Select Electricity. For an illustrative tariff, enter ₹7 per kWh, 2 kWh usage limit, ₹40 spend limit, ₹100 suggested recharge and 4 days. Save the plan and recharge ₹100 virtual credit. Configure Water and Gas independently.
3. Leave SMS in Preview. Add 2 kWh using Instant usage. Inspect Activity & SMS. The reading includes any consumption since recharge. The alert shows units, balance, suggested recharge and the calendar date calculated on the gateway.
4. To repeat, recharge again. A recharge carries unused credit forward, resets cycle counters and arms one new alert. Changing a plan applies to future readings. The next positive reading checks the updated thresholds.
5. For continuous measurements use Apply reading. For the first household, D1 and D2 use their Velxio virtual ADCs, so values are quantized and fault overrides may take precedence. Restore automatic returns control to the simulator. Set gas flow to zero to stop simulated gas use.

## Measurement and credit

Each running tick represents one simulation second. Electricity uses watts divided by 3,600,000 for kWh. Water uses L/min divided by 60 for litres. Gas uses a separate simulated m³/h input divided by 3,600. D3's leak index is never used to calculate volume. Invalid or unpowered electrical and water readings are skipped. Radio loss does not stop local metering. Pausing stops automatic sampling. Manual usage posts directly to the ledger.

Billing starts with the first recharge. At the first usage limit, spend limit or depleted balance in each cycle, S4 records an alert in the same transaction as the debit. Costs are capped at the available prepaid balance. Consumption still records at zero credit. This lab processes no real payments, debt or service cutoffs.

## Live SMS

Use the S4 admin account to open SMS. Follow the [Traccar HTTP SMS API](https://www.traccar.org/http-sms-api/). Use the cloud URL and cloud token or the phone's private IPv4 endpoint and local API key. Enter the raw credential in the dashboard. Confirm recipient permission before enabling. Live mode includes simulated usage and faults and can incur SMS charges. Cloud service requires internet. Use unencrypted local HTTP only on a trusted private network.

S4 stores the recipient and gateway key in the local SQLite database, without application-level encryption. Protect the lab directory and its backups. The API does not return the token. Disable SMS to remove the active configuration and cancel queued messages. Requests already in flight may complete. Preview records are never sent retroactively.

The sender polls the durable queue every 150 ms outside the meter transaction. Accepted indicates an HTTP success response. Rejected and Unconfirmed require review. There is no automatic retry after ambiguous delivery. Displayed milliseconds cover the HTTP request, excluding queue time and carrier delivery. The dashboard shows the latest 50 activity records. Meter balances and SMS settings survive simulator resets.
