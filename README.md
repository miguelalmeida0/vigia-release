# Vigia

Vigia is a crisis monitor for Europe built on public feeds. It shows earthquakes, satellite heat detections, weather warnings and Portuguese fire reports on a 3D globe, and it says exactly how fresh each source is and what is missing. Two results go beyond displaying supplier data:

- **Care coverage** compares two candidate care sites by the residents each leaves within road distance. In the retained Kyiv sample, a net gain of 171,366 residents hides 128,635 people who fall out of range. Run `python3 verify_coverage.py coverage-sample.json` to recount it.
- **Daily extremes** finds Iberian stations with three or more consecutive daily lows outside their local seasonal range, and says which stations are too incomplete to answer.

Python standard-library server and vanilla JavaScript, no framework or build step.

    python3 serve.py                    # http://127.0.0.1:3000
    python3 -m pip install pytest playwright cryptography numpy pillow
    python3 -m pytest -q tests          # browser tests use Chrome or Chromium

Imagery engine tests also need `pip install -r engine/requirements.txt` (rasterio); without it they are skipped. The portable `Vigia.html` and `Vigia.zip` are built by `package_release.py`, and the tests build them when missing.

## Hosting

The free Render service ([Deploy to Render](https://render.com/deploy?repo=https://github.com/miguelalmeida0/vigia-release), [notes](HOSTING.md)) sleeps after 15 idle minutes and takes about a minute to wake. To make the public link open instantly, publish the static app separately and point it at the server:

1. On Render, set `VIGIA_ALLOWED_ORIGINS=https://miguelalmeida0.github.io`.
2. In GitHub, set the repository variable `VIGIA_API_URL` to the Render URL and choose Settings → Pages → Source: GitHub Actions. `.github/workflows/pages.yml` publishes on every push to `main`.
3. To try it locally: `python3 build_static.py --api http://127.0.0.1:3000 --out site`, then serve `site/` and start the server with `VIGIA_ALLOWED_ORIGINS` set to that origin.

The globe and saved views appear at once; live feeds fill in when the server is awake, through the client's normal retry.

## Feeds and workspaces

**[Warm nights](http://127.0.0.1:3000/#forecast)** in Weather records three days of experimental forecasts across 41 stations in 30 European countries. Run `python3 serve.py` and keep the server running for automatic verification. See [methods and results](FORECAST.md) for forecast sources, limits and storage.

**[Daily extremes](http://127.0.0.1:3000/#extremes)** is a retrospective Weather workspace for 12 Iberian stations. Run `python3 serve.py`, choose Weather and select Daily extremes. Widest overlap selects the most stations with a three-day warm or cold streak in the past year. Latest reading can have large gaps. Each result depends on local seasonal thresholds and requires consecutive quality-screened observations. NOAA records may be delayed or revised. Changes in how minima are sampled can affect close calls. Use the result for historical review only.

Read the [intelligence audit](Intelligence-Audit.html) and inspect [benchmark inputs and counts](audit/results.json). Run `python3 audit/benchmark.py` for current files or pass a directory of saved .dly files. Run `python3 audit/crosscheck.py` to independently check the Lisbon example against the CSV distribution. The Python server is required for archive acquisition. No climate data is fabricated on failure.

Country-aware record search uses reported country codes and otherwise tests approximate land polygons from [Natural Earth 1:50m](https://www.naturalearthdata.com/about/terms-of-use/). The engine directory includes these public-domain polygons. Coastal, disputed and offshore results require manual review. Numeric magnitude bounds and explicit flood title matches operate in the browser's semantic search. Ordinary offline search is still text filtering.

**Monitor** opens on an interactive globe. Press **G** for the flat map. The [globe and search guide](GLOBE.md) covers local model setup, orbit predictions, smoke and wave replays, satellite comparisons and Consequences. Download model weights separately for semantic search.

**[Imagery](http://127.0.0.1:3000/#imagery)** opens a satellite mosaic. Click a location to compare Sentinel-2 passes and measure changes in vegetation, water and burn index. [Set up location inspection](GLOBE.md#inspect-a-location) with NumPy, rasterio and Pillow. No model or API key is required.

**[Sensors](http://127.0.0.1:3000/#sensors)** checks possible satellite passes, observed flooding, lightning and fire danger, navigation integrity and radar change at a European point. Start the server with NumPy and Pillow installed. See [the guide](GLOBE.md) for spatial limits and how to interpret each result.

**Operations** tests whether a group could reach enough care places during a simulated road closure. Open [Operations](http://127.0.0.1:3000/#operations), compare **Start** with **+30 min**, then choose **How it works** for the calculation. [Read the decision guide](COMMAND.md#read-the-decision).

**Care coverage** compares pairs of care sites using a sampled road network and resident estimates. Choose **Care coverage** in the top bar (**Care** on a phone). Start the server below and open [Kyiv](http://127.0.0.1:3000/?city=Kyiv#coverage) or [Lisbon](http://127.0.0.1:3000/?city=Lisbon#coverage). Use **Change area** to run a different city. From **Operations → Decision**, choose **Compare population coverage**. Current geolocated reports can open the same tool. No shared case, drill, pairing code or manual capacity entry is required.

- [Watch the London comparison](coverage.mp4) or [audit the separate Kyiv result](coverage-sample.json)
- [Vigia design rules for loading and labelling comparisons](DESIGN.md)
- [How the model works and what it leaves unknown](COVERAGE.md)
- [Translated names, original records and multilingual briefs](LOCALIZATION.md)
- [Operations, exercises and case sharing](COMMAND.md)
- [Optional blackout drill](BREAKTHROUGH.md) and [two-desk exercise video](blackout.mp4). Signed shared drills require the Python cryptography package.

Vigia is a portfolio build for exploring crises, reviewing historical evidence and writing a short case brief. It is unsuitable for emergency dispatch, navigation or safety decisions.

## Run

Run the included Python 3.10+ server with internet access for the current feeds and Care coverage. The portable Vigia.html can open saved reference views. It cannot run the European road, directory and population queries on its own.

    python3 serve.py

Visit http://127.0.0.1:3000 in a browser. Use #fires or #weather for direct entry. Case data is stored per browser and origin. Export a report before switching devices or clearing storage. Shared Operations rooms use a server-side SQLite event log. A second tab can overwrite local edits.

To connect an existing VIGIA v10 server running on 127.0.0.1 port 4173, use the following local-only option.

    python3 serve.py --core

Sources also accepts an exported v10 events response. This inspection view performs no writes and never places v10 events onto the scenario map. No private API keys are bundled.

## Current coverage

Opening the app, returning to the tab, reconnecting and pressing Refresh all request fresh public products. Vigia also polls every two minutes while visible in a current view. An in-progress check is shared between views. Up to five requests run concurrently, prioritizing the current section. After transport failures the client retries after one minute. The server coalesces requests and reuses successful responses for 35 seconds. Individual providers can have longer update periods. All times are UTC. Monitor starts with the latest 24 hours of earthquakes and heat detections, active warnings and active Portuguese fire reports if available.

- EMSC SeismicPortal supplies up to 500 records within 34–72° N and 25° W–44° E. Vigia displays events classified as earthquakes. Revisions and reporting delays are possible.
- NASA FIRMS supplies NOAA-20, NOAA-21 and MODIS Europe detections. Heat can come from industry or multiple satellite observations of one event. Detection counts cannot establish a wildfire count. Acquisition time can be hours earlier than retrieval.
- MeteoAlarm and IPMA supply warnings by area. Weather includes NOAA airport readings and Open-Meteo city estimates. If all the Open-Meteo city requests fail, the 90 configured points use [MET Norway Locationforecast](https://api.met.no/weatherapi/locationforecast/2.0/documentation) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The forecast update time and provider are visible on the record. Wind is converted to km/h. Only hours returned by the provider are included. Historical model comparisons can be sparse during fallback. Monitor lists warnings in force. Weather includes upcoming warnings and the latest available mainland station observations within three hours. Areas are listed without assumed coordinates.
- PTData supplies active civil-protection occurrences. If it fails, the server checks [Fogos.pt](https://api.fogos.pt/v2/incidents/active) and identifies it as a backup. Zero listed fires is not an all-clear. The fire category is inferred from the provider's description. Membership in the active feed can include incidents that started before the selected time window.
- Sources shows check times, available publication metadata and provider links. On refresh errors the last successful response may stay visible until its original five-minute retrieval limit or an earlier provider-specific expiry. Sources marks it as Last good. Stale products drop out. A dash indicates missing coverage and a plus indicates partial satellite coverage. Upstream omissions and delays can still occur. The host clock must be accurate.

## Cyber intelligence

Start the included server with curl installed. Open [Cyber](http://127.0.0.1:3000/#cyber) for evidence changes, disclosures, the Portugal and Europe view, measured activity and local investigations. Read [Cyber setup, privacy, limits and data rights](CYBER.md) before use. The standalone file cannot run the collectors.

Cyber includes a searchable CISA advisory catalogue, local review states, a watchlist and downloadable briefs. Exact CVE mentions connect reports to catalogue entries. Shared topic labels indicate a research lead only.

Select Reports in Cyber. The view requests the latest RSS editions of BleepingComputer, The Record and The Hacker News. Each publisher limits the number of available stories. Only matching reports published in the past 24 hours are shown. Publishers with no valid article in the last day are marked stale.

Choose 6, 12 or 24 hours, then select an incident, ransomware or campaign row to filter the list. Each cell represents an hour of publication activity. Search titles and summaries or narrow coverage to one publisher. Open the source article to verify details before adding evidence to Cases.

Categories use headline keywords. This can miss relevant reports or include unrelated coverage. Duplicate links within a feed are collapsed. Multiple articles may refer to a single event. Publication times cannot establish when an attack happened or whether it is ongoing. The view does not infer geography or attribute attacks.

## Training and saved evidence

Sources offers an isolated simulation (#exercise) and historical fire replay (#archive). The simulated exercise supports watches and playback. No synthetic observations enter the current views. The basemap's night lights are illustrative.

Cases can combine timestamped evidence from these views. The text export marks each item's origin and includes notes and source details. A case keeps the first saved snapshot of each record. Remove and add it again to replace that snapshot.

In the exercise, use J and K to cycle hotspots, Escape to return, / or Command/Ctrl K to search, 0 to fit Europe and Space on the map for playback. Mobile navigation is in the three-dot menu.

## Data lineage

- Map geometry and place data come from the supplied data.json, attributed to Natural Earth in the original app.
- The Portugal archive uses the 2024 ICNF reference archive in miguelalmeida0/vigia-crisis, commit 241e0f6fb6756735650c3ff8b440120591f77a04, under data/replay/raw/ptdata/fires-2024-all. The provider returned 6,255 rows, 6,253 unique by ID. The included 1,035 unique alerts have alert times from 14 September inclusive to 24 September exclusive, UTC. No performance-based sampling. Individual items link to the PTData API.
- IPMA normalizers and area labels in ipma.js are adapted from the same VIGIA revision. See feeds.json for direct feeds and OPERATIONS.md for European provider coverage.
- Review provider terms before redistribution. The recording shows London. The separate coverage-sample.json preserves the Kyiv analysis. The app never uses the sample as a live result.

## Development

Edit index.html, workspace.css and monitor.js. Run python3 package_release.py to rebuild the portable app and ZIP. The core server uses the standard library. For the NOAA fallback, install [GDAL](https://gdal.org/) with gdal_translate on PATH and GRIB and ENVI driver support. The cloud preview has this installed. For example, on macOS run `brew install gdal`. On Debian or Ubuntu use `sudo apt install gdal-bin`. Without it, an Open-Meteo outage can leave the wind and cloud layers unavailable.

    python3 -m pip install pytest playwright cryptography numpy pillow
    python3 -m playwright install chromium
    python3 -m pytest -q tests

For an additional online Playwright check, run the server and use `python3 tests/live_check.py`. This opens nine routes at desktop and mobile widths and reports provider gaps, request failures, page exceptions and horizontal overflow. External availability can change between runs.

Tests prefer a system Chromium or Chrome when available. Set VIGIA_CHROME to choose a browser. Set VIGIA_FORCE_ANGLE=1 for the original forced ANGLE/SwiftShader launch configuration. Timing budgets are machine-dependent. The camera test records the actual canvas transforms during six flights. The investigation tests cover replay, keyboard focus, mixed evidence, exports, source switching, degraded weather, narrow displays and imported data.

## Motion and interaction review

Open review.html for the eight-view walkthrough, captured screens, controls and next steps. It is an offline design document. Use the main app for current data.

The optional 3D view is an orthographic projection of observations over the planar basemap. The pitch slider ranges from 15° to 60°. Columns encode the labeled values, independent of terrain. Taller columns can obscure nearby observations. Choose a list entry or return to 2D for a crowded area. When a report is open, use the left and right arrow keys to step between matching records. Escape returns to the list. A second Escape clears a selected time interval. Playback skips empty intervals and pauses when the tab is hidden.

## Explore

Use Explore from the main toolbar, open it from a current report, or choose Explore terrain here from map layers. Direct links use #terrain, #connections and #compare. Use the Python server and an internet connection for the complete experience. The portable HTML has no local API, so historical and cloud-model requests require the served app.

### Terrain

The scene is a 256 × 256 mesh decoded from an AWS Terrain Tiles Terrarium PNG. Drag or use arrow keys to orbit, scroll to zoom, double-click a location to refine it or use the region controls for levels 5–11. The tile changes at each level. The span is approximate, the grid maximum depends on sampling and the relief control exaggerates elevation. Below-sea-level elevation is flattened in the mesh. The cloud volume integrates three hourly model cloud-cover fields from 25 sample locations. The volume uses illustrative vertical bands and interpolated opacity. Do not infer cloud-base altitude, flight conditions or precise cloud boundaries. The time slider controls the model only. Point observations remain separately timestamped.

- [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) and [Tilezen elevation data credits](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). Data sources vary by location and resolution.
- [NOAA Global Forecast System](https://registry.opendata.aws/noaa-gfs-bdp-pds/) provides a second source for atmospheric winds and terrain cloud layers. If the primary request fails, the server retrieves the required fields by byte range from the 1° GRIB2 product. Vigia interpolates the 3-hour fields to hourly values and samples the displayed points. Wind components are interpolated before calculating speed and direction. This is a coarse regional estimate. The terrain mesh can show much finer detail than the weather model supports. The live layer identifies GFS when active. These fields are distinct from the MET Norway city forecasts.
- Weather data by [Open-Meteo](https://open-meteo.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The public API has usage limits. Review the provider terms for commercial hosting.
- Three.js 0.160.0, MIT license, included with three.LICENSE. WebGL is required for terrain.

### Access assessment

Click terrain to set a search origin, or select a mapped report. Choose a radius, inspect a hospital or road and export a time-stamped brief. From a current point report you can attach an infrastructure reference to your case. OpenStreetMap objects are reference data. Distances are approximate straight-line measurements to a hospital node or bounding-box center and to the closest segment of a named road. Road sections are grouped by reference or name. Road geometry on the terrain is limited to the selected tile. Care searches the full radius using the indexes described in OPERATIONS.md. A blank area does not imply absence of infrastructure. This tool cannot verify road access, emergency department operations, bed capacity or travel times.

The served app reads hospital tags and motorway, trunk and primary roads through Overpass France. Secondary roads are included at levels 9–11. The server caches successful tile responses for up to 30 minutes and the browser reuses them for up to 10 minutes. A public provider can throttle requests. No incident ID, case notes or report text are sent to the map provider. © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.

### Connections

Select a report or keep a terrain point as the search origin. Compare nearby reports by great-circle distance and time, or follow shared terms in cyber headlines. Check each source before connecting incidents. The default distance is 25 km. You can compare two records and save both to a case. Geographic proximity and shared metadata do not establish responsibility or causality. Save reports to the current case to add your own organization or infrastructure labels. Reusing the same label and type connects those items. Links remain local and are marked as analyst annotations in the export. Current case scope excludes training data. A saved item that has left the live feeds appears as a snapshot.

### Compare

Choose two hours within the current UTC hour and preceding 23 hours. The shared maps show EMSC earthquakes, NASA FIRMS observations and available hourly city models alongside IPMA hourly measurements for mainland stations with recent coordinates. Each count covers the visible extent. Heat and earthquake totals are limited by current feed coverage. Bars skip missing values, and the most recent hour can be incomplete. Choose a paired station to see its trace. Playback preserves the time gap. The historical feed is https://api.ipma.pt/open-data/observation/meteorology/stations/observations.json.

Use Station changes to rank measurements available at both hours. Export downloads the paired values and their UTC timestamps as JSON.

See [Operations](OPERATIONS.md) for the access workflow, public benchmarks, data sources and verification limits.

## Monitor environment

Run python3 serve.py, then open the printed address at #live. Select 3D for camera pitch and Atmosphere for relief, sunlight, wind pressure levels, Meteosat imagery, model cloud bands and event motion. The camera loads higher resolution terrain when it settles in a tilted close-up. Select a timeline interval to change the environmental time. Selecting an earthquake opens its depth replay. Select a satellite heat report for its neighbourhood history. WebGL 2 enables elevation and atmospheric shading. The ordinary map and reports remain usable if WebGL is unavailable.

The standalone HTML embeds the continental relief. Live sources, infrared imagery and local refinement require the server. Provider access and usage limits apply. See OPERATIONS.md before using or publishing the project.

## Observation and time controls

In Monitor or Fire & heat, choose **Observe** next to Atmosphere. The tour starts above Europe and visits up to six mapped locations from the visible report set. Recency, intensity, category diversity and geographic separation guide selection. These choices do not establish priority or severity. Locations within 65 km of a previous stop are skipped. The tour rebuilds on each loop.

- Use Space to pause or continue and the arrow keys to change scenes. The seconds control cycles through 12, 18 and 8 seconds of viewing time after the camera arrives. Full screen depends on browser support.
- Exit or press Escape to return to the original view. Some browsers consume the first Escape to leave native full screen. Select the map to take control at the current location. Open report continues into the relevant evidence. Switching tabs pauses the tour.
- Hover a mapped report or its list entry to see the other mapped reports within 50 km. Proximity alone does not establish a connection.
- Drag across the activity chart to select a time range. Step through events or play populated intervals at 0.5× to 4×. Live clears the range. More tracks adds warning starts and Portuguese fire updates. Roads near map centre requests a snapshot of available notices starting in the last day within 100 km of that centre. Remove and add the track again to check a different location or refresh. Coverage varies by provider. The timeline samples the current feeds and cannot reconstruct a complete historical archive.
- New and changed reports are marked on refresh. When reading further down the list, use the update count to jump to the beginning.

The camera uses the existing map projection throughout a flight. Software rendering reduces mesh density and pixel resolution while travelling and holds the camera steady on arrival. Hardware acceleration enables a slow push toward the subject. Reduced motion skips interpolated flights. Network access is required for current reports and terrain refinement.

See AUDIT.md for release limits, incident exercises, testing commands and the engineering roadmap. The packaged verification.txt records the run and its live provider status. Compare shares valid IPMA history responses for 35 seconds and retries one transient failure. The original observation hours remain unchanged.
