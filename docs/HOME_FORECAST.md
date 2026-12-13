# S4 and the Koramangala forecast

Use the lab's first port for /forecast and /map. The fourth port opens the same console with S4 selected. In the Velxio lab these are 9201 and 9204. Existing lab credentials are retained during upgrade. The new S4 credentials are generated in the lab data directory's credentials.json. Keep that file private.

## Running locally

In a configured Windows checkout with the existing Python environment, compiler and Velxio simulator dependencies, run the following PowerShell commands from the project root after stopping any previous supervisor for this data directory.

```powershell
$env:CIVIC_DATA='.test-velxio'
$env:CIVIC_PORT='9201'
$env:CIVIC_VELXIO='1'
.\.venv\Scripts\python.exe scripts/build.py --test
npm.cmd --prefix apps/console run build
.\.venv\Scripts\python.exe scripts/lab.py
```

For a standalone software lab without Velxio, use a different data directory and set CIVIC_VELXIO to 0 before building and launching. The reserve-channel Local Brain UI is specific to Velxio mode.

## Home monitoring

Select S4 and sign in as operator. Open D1 Electricity, D2 Water or D3 Gas in Devices. Toggle Overload, Water leak or Gas leak and observe the local alarm after the debounce interval. Clear the fault to watch recovery. The gas index is a synthetic unitless percentage with demonstration limits. These alarms cannot determine whether a real home is safe.

S2 energy supplies D1. S1 drainage warnings inform D2. S2 environment and S3 emergency alerts inform D3. Incoming warnings are labelled separately from local threshold violations. In Velxio mode G4 verifies the three home boards through an independent simulated SX1262 network. The standalone software lab uses signed packet transport. The dependency map includes all four gateways. What-if and replay remain read-only.

## Rainfall and risk

S1 polls Open-Meteo for the Koramangala coordinate every five minutes when WAN is enabled. A reading is modelled precipitation over a 15-minute interval. Samples older than 30 minutes are excluded. A1 Rainfall injection takes precedence and selects the heavy rain category. Clear it to resume weather input. Stale, invalid or unpowered city inputs suspend scoring. The monitor records changes in rain category or advisory state in S1 Events even when the page is closed.

The 15-minute model samples 4,000 paths from a two-slice Bayesian network with a fixed random seed for repeatability. Rain categories are dry, positive below 2.5 mm, and 2.5 mm or higher. The conditional chain is overflow, waterlogging, congestion, ambulance delay. Each step also uses a persistence term based on the current simulated condition. Delay starts clear because no live dispatch observations are connected. The model's chain is fixed. The separate exposure list traverses configured dependencies. A 40% estimate prompts an advisory check. Probabilities do not command emergency dispatch or close roads.

## Historical evaluation

Place incidents.csv in the active data directory. It is reloaded on modification. The header must be

```csv
unix,rain_mm,overflow,waterlogging,congestion,delay
```

Use increasing Unix seconds at 900-second spacing and rain totals for the preceding interval. The last four fields are independently observed 0 or 1 outcomes during that interval for the same area. Exclude intervals with unknown outcomes. Pairs across gaps are excluded. Use at least ten adjacent pairs for the software check. This minimum does not establish statistical reliability.

The first 80% of eligible pairs update conditional Beta priors with four effective observations per context. The final 20% are scored chronologically using Brier scores, then included in the running fit. Lower scores indicate smaller squared probability errors. Confirm label definitions, coverage, event prevalence and performance against local baselines before interpreting these estimates. No verified Bengaluru incident series is bundled. Synthetic tests prove mechanics only.

Weather source [Open-Meteo](https://open-meteo.com/en/docs).
