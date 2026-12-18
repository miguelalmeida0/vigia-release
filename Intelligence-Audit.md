# Vigia | What can we establish without an alert?

**Investment review · 18 December 2026 UTC · Iberian pilot**

## 01 / Verdict

A skeptical buyer would call Vigia a European incident search and mapping product with a road-access planning tool. The broad intelligence claim outruns the evidence because most of the incident facts come directly from suppliers. The strongest existing computation is the care-site comparison, which makes the residents a different choice would leave outside a road-distance limit visible. A convincing flyover, a similar-looking satellite image and a plausible route can each make a weak conclusion look certain. Fund one bounded experiment in detecting persistent local extremes from measurements and withhold the live-alert claim until timeliness and independent validation earn it.

**Investment decision · Conditional go for retrospective analysis. Stop the forecast pitch.** A retrospective review can help a municipal climate analyst decide which stations and dates to investigate. The experiment below missed 2,287 of 2,894 next-day warm extremes in the Spanish sample. Selling the same logic as an early warning system would be indefensible.

## 02 / Which product was inspected?

The running portfolio build is plain JavaScript with a Python server on port 3000, a separate local engine on 3900 and a public-data collector. It has no Git metadata. The pre-change ZIP fingerprint was `4d519b4aa4f7d22b784863a0840679059aaa4157826daa04b3306fe83d616d8b`. There was no v10 server on 4173. The code only proxies v10 if started with `--core`. No switch was enabled for this investigation.

The [public main revision](https://github.com/miguelalmeida0/vigia-crisis/tree/241e0f6fb6756735650c3ff8b440120591f77a04) resolved to 17 September 2026. Its [repository map][start], [release][release], [data contract][contract] and [capability map][cap] describe a different application. They describe native-band checks, PostGIS, stable events, observation lineage and evidence needs. Its own [limitations][limits], [CEO review][ceo] and [product critique][theatre] qualify deployment and physical acquisition. The [historical baseline][base], [activation report][activation] and [earlier detectors][old] describe earlier work. They do not measure this build. No public backend deployment or database was changed or certified here.

### What works and where the evidence ends

**LIVE-VERIFIED** means an actual provider or running service returned data in this review. A retrieved archive can be old. **LOCAL-VERIFIED** means a local calculation, retained export or controlled test ran. **IMPLEMENTED-UNPROVEN** means code exists and the consequential claim remains unmeasured. **ABSENT/BLOCKED** means the required path or evidence was unavailable. The last row is a post-audit addition. The rest describes the starting point unless marked otherwise.

| Surface and status | Source → code → result | Decision boundary |
|---|---|---|
| Monitor, Fire & heat · LIVE-VERIFIED | EMSC, FIRMS, Portuguese reports and weather warnings → `serve.py` source cache → `monitor.js` normalizes, filters and bins. At 13:09 UTC the live view showed 766 records, a largest M3.9 earthquake and a 1.87 MW heat signal near Reykjavík. The Portuguese fallback displayed Fogos.pt. | Choose a report to inspect. Satellite heat may have industrial causes. Totals count records across sources. |
| Weather, comparison and 3D · LOCAL-VERIFIED | Airport and IPMA reports plus city models → `monitor.js / weatherMesh` compact distance weighting. `analysis.js / compare` pairs hourly values. Browser controls and history logic have tests. | Compare like stations. Elevation encodes the displayed quantity. Interpolation accuracy in sparse regions is unmeasured. |
| Globe, timeline, autonomous camera · LOCAL-VERIFIED | `globe.js`, `orbits.js`, `smoke.js`, `quakes.js` render dated records, orbit solutions and models. Camera playback changes framing. | Inspect sequence and location. A computed path cannot establish a plume observation or a sensor acquisition. |
| Search · LIVE-VERIFIED | Browser sends active IDs to `engine/server.py`. `planner.py` parses the question, `records.py` combines lexical and vector rank. Health exposed e5-small, ms-clip, 3,776 indexed records and 36 imagery chips. | Find evidence. Indexed history exceeds the current window. Similarity alone failed explicit constraints in the baseline. |
| Satellite looks and change · IMPLEMENTED-UNPROVEN | `engine/imagery.py` and `chips.py` cache Sentinel-2 samples. `change.py` pairs clear observations, ranks one minus embedding cosine and reports NDVI, NDWI, NBR and brightness differences. Italy search returned no indexed looks there. | Prioritize visual checks. No labelled change precision or transferable damage classification was established. |
| Sensors · LOCAL-VERIFIED | `sensors.py` and `sensors.js` sample flood, lightning, aircraft integrity, orbital and radar products. Prior `verification.txt` recorded six of seven flood dates and a same-orbit 81-cell VV comparison. No new positive flood detection was verified here. | Inspect footprints and return changes. Non-detection in partial imagery cannot clear an area. |
| Terrain, Connections, consequences · IMPLEMENTED-UNPROVEN | `analysis.js / terrain, access, connections`, `operations.py / exposure, journey` and `foresight.js` combine elevation, nearby facilities, OSRM, wind and resident estimates. | Examine possible access constraints. Neither proximity nor shared timing establishes causation, route safety or casualties. |
| Care coverage · LOCAL-VERIFIED | Source directory, sampled roads and GHSL → `reach.js / distances, reachRank` reverse shortest paths and enumerate pairs → `coverage.js / solve`. A retained Kyiv export reproduced 1,128 pairs in its metadata and the counts below. | Evaluate the geographic trade-off between two site choices. Service, intake and clinical suitability require independent checks. |
| Operations · LOCAL-VERIFIED | `model.js / reachable` removes edges within 90 metres of a specified cut, then traverses inbound roads. `command.js / decision` presents scenario assumptions and recorded checks. | Explore a proposed closure. The initial London example was hypothetical. “Emergency” denoted a requested care service. There was no verified emergency behind that example. |
| Team, Exchange, translated briefs, drills · IMPLEMENTED-UNPROVEN | `rooms.py`, `command.js`, `names.js` and `drill.js` provide local records, optional shared state, translated labels and exercise flows. | A saved entry or translated label gives no assurance of acceptance by a real hospital or authority. No operational partner trial was demonstrated. |
| Cyber · LIVE-VERIFIED | `scripts/cyber/sources.py` → `collect.py / project` → `/backend/api/cyber` → `cyber.js`. Snapshot 13:09:56 UTC returned 12 feed entries, 4,062 rows and 30 network samples. Catalog diffs and watch matches add review context. | Prioritize a vendor or disclosure review. These rows have different units. A KEV match does not establish local compromise. |
| Sources, local evidence and export · LOCAL-VERIFIED | `monitor.js` displays supplier and refresh states. Client exports and the optional v10 inspector carry public references or local selections. | Trace an assertion. Retrieval time and measurement time differ. |
| Verified European bed inventory, universal closures, authoritative outcomes · ABSENT/BLOCKED | No continent-wide service acceptance feed, independently verified response outcomes or operational feedback benchmark was demonstrated. | No dispatch, automatic evacuation or guaranteed coverage claim. |
| Daily extremes · LIVE-VERIFIED archive / LOCAL-VERIFIED inference | NOAA station files → `extremes.py` → `/api/extremes` → `extremes.js`. All 12 histories returned. The latest available date had only two classifiable stations. | Review sustained unusual lows and export evidence. No current warning is implied. |

### The most useful existing result

Run `python3 verify_coverage.py coverage-sample.json`. The 17 December Kyiv sample contains 137 cells with 1,136,134 matched residents. At 5 km, at least one of the selected sites was in range for 597,881 residents versus 426,515 for the pair nearest the origin. A net increase of **171,366** conceals 300,001 newly in range and **128,635 who would fall outside range**. Access to both sites dropped from 73,146 to 35,344. The export lists 20,404 unmatched residents and partial facility coverage. The verifier independently recounts cells from exported distances. It does not validate those distances against field journeys.

That trade-off is a decision a buyer can interrogate. Most of the rest of the product earns its value through discovery. Workflow outcomes are the least proven part.

## 03 / What competitors already do

The cells summarize the cited public interfaces. “Unknown” means the reviewed evidence does not establish performance. The investment interpretation is mine.

| Dimension | [Palantir Ontology][p0], [apps][p1], [functions][p2] | [Lattice concepts][and], [API][andapi] | [CEMS][cems], [EFFIS][effis], [ECA&D][ecad] | Vigia running build |
|---|---|---|---|---|
| State | Typed objects, properties and links | Entities and components | Mapped products, station series, indices | Feed records, sampled graphs, local checks |
| Observations | Maps connected data to objects | Published entities, tracks and streams | Weather inputs, satellite mapping, blended station data | Supplier records plus selected imagery |
| Inference | Functions can implement domain logic | Public API shows integration. Fusion accuracy unknown | Fire weather indices and climate thresholds | Road reach, similarity and local thresholds |
| Time | Object edits through actions | Entity updates and task status | Forecast cycles and historical calendars | Rolling feed windows, archived series, scenario horizons |
| Evaluation | No Iberian detection score identified | No comparable civilian benchmark established | Published index definitions allow replication | Small retrospective benchmark below |
| Interoperability | Shared object and function interfaces | Entity and task APIs | Product metadata and institutional distribution | JSON, exports and limited CAP intake |
| Decisions | Actions connect applications to state changes | Create and track tasks | Analyst interpretation and mapping activations | Review, select, compare, export |
| Feedback | Workflows can capture outcomes | Status updates can return to consumers | Product revisions differ from operator outcomes | Local notes and checks, no outcome study |

The closest competitor is an analyst using [IPMA climate monitoring][ipma], [AEMET seasonal analysis][aemet] and the [ECA&D algorithm handbook, pp. 31–33][handbook]. They can already examine local temperatures and percentile extremes. A warm-day percentile has little defensibility. The potential advantage is a repeatable comparison across the border that exposes which dates were actually comparable and what drove each result. That advantage has yet to win a timed user test.

[Copernicus Data Space STAC][stac] enables discovery. A [Sentinel-2 L2A collection response][s2] does not prove any particular usable acquisition. [APEx][apex] already distinguishes radar geometry and evaluates backscatter changes. [USGS LCMAP][lcmap] documents continuous land-change methods. [EDO][edo] already combines precipitation, soil moisture and vegetation anomalies on a ten-day scale. [EFFIS][effis] uses forecasts including ECMWF inputs. The [EFAS page][efas] returned a client shell, so service skill, lead times and access entitlements remain unverified. [The US wildfire benchmark][wildfire] gives no European performance estimate. [GHSL][ghsl] supplies population products, while [INSPIRE][inspire] and [OGC SensorThings][ogc] offer interoperability references. None validates local access, affected residents or forecast skill for Vigia.

**Repository cross-check.** At the pinned revision the [web entry][web] gates startup on release compatibility. The [operator app][opapp] imports its own route renderer and API client. The [HTTP service][api], [detection endpoints][routes] and [detection service][det] contain timestamp checks, deduplication and accepted field evidence paths. [Fusion][fusion] groups evidence by independence or source family. [Raster checks][geo] inspect native spatial metadata. The [migration][migration] separates API availability and UI first-seen time. A [thermal evaluation script][eval] and [validation plan][plan] exist. [Configuration][env] references a database and supplier credentials. Reading these paths establishes implementation intent. It cannot certify an active connector, applied migration or measured skill. The Python build cannot inherit those claims.

## 04 / Six attempts to falsify the idea

### A · Remove finished feeds

Run `python3 audit/benchmark.py` from the extracted Vigia folder. For fixed bytes use `python3 audit/benchmark.py /path/to/dly-directory` with files named by station ID. Compare SHA-256 values with [the input manifest and counts](audit/results.json). The only network inputs to that script are the 13 named [NOAA station histories][noaa]. The benchmark never requests alerts, incident records, Vigia search or models. A warning-list baseline has no rows when its supplier is disconnected. The measurement computation still identified nine warm runs on 23 June 2026. **Pass for computation.** It does not show that nobody else detected the event.

### B · Derive a fact absent from a single input

Lisbon Geofísica, [PO000008535][lis], had the following values. The last column requires both historical and consecutive measurements.

| Station date | Daily low | Local 90th percentile | Consecutive days above |
|---|---:|---:|---:|
| 21 June 2026 | 20.8 °C | 20.6 °C | 1 |
| 22 June | 21.7 °C | 20.6 °C | 2 |
| 23 June | 20.6 °C | 20.5 °C | 3 |

The last comparison rests on 445 measurements across 30 years. **One tenth of a degree** separated the last observation and the threshold. A revised reading could reverse this result. Run `python3 audit/crosscheck.py` to repeat the example from the [alternative CSV distribution][csv]. On the reviewed file (SHA-256 `58905e0c1ee80e28e48ae098be104e6ab206d0d2a15d42adba4aa264be8529ac`), this independent parser reproduced all three readings, thresholds and reference counts. The underlying instrument is the same. All three recent lows have NOAA measurement flag H (lowest hourly value), while none of the 445 historical lows for 23 June carried that flag. Differences in sampling or instrumentation could affect this marginal classification. No homogenization was attempted. The signal concerns a published daily minimum, with no guaranteed time of night.

The cross-station result is the largest simultaneous count among the 365 examined dates, choosing the latest on ties. Nine warm, zero cold, two classifiable without a sustained extreme and one unknown. The search for the largest count makes this a deliberately selected example. It is not a random performance sample or a fraction of Iberian residents.

**Separate instrument check.** Madrid Retiro recorded 24.0, 24.8 and 24.1 °C against 21.5, 21.6 and 21.6 °C thresholds. [Madrid Barajas][bar], withheld from all 12 displayed stations, recorded 21.7, 22.4 and 20.1 °C against 19.2, 19.3 and 19.4 °C. Both qualify on 23 June. They share NOAA distribution and regional weather. Neither independently validates the Lisbon instrument. Over 1,682 comparable dates in the earlier evaluation, 98 of 137 Retiro warm-run flags coincided with a warm extreme at Barajas. There were 39 disagreements and 187 missed Barajas positives. This tests spatial agreement. It cannot certify instrument accuracy.

### C · Try replacing Vigia with the incumbent

A spreadsheet with station histories, date columns and percentiles can reproduce this calculation. [ECA&D][handbook] already defines tropical nights above 20 °C and TN90p with a centred five-day 1961–1990 baseline. ECA&D documents blended series. The benchmark approximates its threshold using unblended NOAA input, nearest ranks and at least 100 historical values. It cannot claim an official ECA&D score.

Use the same script and inspect `SPcommon`. On 15,873 Spanish comparisons with both baselines available, 2,862 next-day minima exceeded the modern local P90. Treating the older threshold as a next-day signal produced 2,066 hits and 2,799 false positives. One day above the modern P90 yielded 1,587 and 1,265. Three consecutive days yielded 600 and 339. The endpoint favors the modern definition. This tests whether an index can serve a different purpose. It leaves forecast service performance unmeasured. For Portugal the common sample fell to 251 with 25 positives. The three-day rule caught **none** and had one false positive.

**No demonstrated replacement advantage.** Neither analyst completion time nor commercial demand was measured. A fair trial gives analysts the same station list, date range and a gold-standard worksheet prepared independently. Randomize tool order. Require the exact qualifying stations, dates, exclusions and citations. Record elapsed time, mistakes and repeat requests with each method. Stop if the incumbent is equally fast at equal correctness.

### D · Hide the future

Freeze reference distributions at 31 December 2020. Score 1 January 2021 through 30 December 2025, using only observations through each issue date to compute the signal. The following day supplies the label. The final target is 31 December 2025. All rules share eligibility within each row. Unknown windows are excluded, then counted separately. The prediction challenge asks whether a minimum will again exceed its own daily P90 or fall below P10, evaluated separately. A hit is one station-day, so long spells contribute repeatedly.

| Region and tail | Eligible / positive | Single day hits / false positives | Three days hits / false positives | Three-day precision / recall |
|---|---:|---:|---:|---:|
| Spain warm | 16,164 / 2,894 | 1,604 / 1,282 | 607 / 345 | 63.8% / 21.0% |
| Spain cold | 16,164 / 865 | 402 / 464 | 119 / 87 | 57.8% / 13.8% |
| Portugal warm | 403 / 47 | 24 / 12 | 4 / 4 | 50.0% / 8.5% |
| Portugal cold | 403 / 23 | 7 / 17 | 2 / 3 | 40.0% / 8.7% |

The simple 20 °C rule yielded 905 hits and 1,294 false positives for Spanish warm minima, 18 and 19 in Portugal. In Spain, warm precision moved from 55.6% for a single day to 63.8% after three, while recall fell from 55.4% to 21.0%. The smaller false-positive count comes partly from flagging much less often. There is no evidence for a useful advance warning advantage. The test respects observation dates but uses today's revised archive. Original publication vintages and as-issued forecasts were unavailable. Real-time lead time remains **blocked**.

### E · Transfer the same rules without refitting

There are 1,825 possible issue dates per station. Spain had 261 unavailable comparisons out of 16,425. Portugal had 5,072 unavailable out of 5,475. All three Portuguese series had no usable lows for 2023 in the retrieved files. Even the historical support rule passed only 114 of 366 calendar positions for Porto and 133 for Castelo Branco. The data cannot support a representative national score. No spatial interpolation filled the holes.

The 13 histories totaled 11,659,680 bytes. The summed local decode and primary-series measurement was 0.7414 seconds in the recorded run, excluding the comparator, network transfer, startup and UI. Delivered data ended on 31 October, 7 December or 13 December 2026 depending on the station, five to 48 days before review. No reliable end-to-end percentile latency or uptime was established. The [format][format] and [public directory][dir] were accessible without a key. The tested Meteostat station URL and one GSOD station URL returned 404. Those failures concern specific URLs. Network-wide availability remains unknown. Download rights and supplier terms for commercial redistribution still need review. The ZIP omits the raw station histories.

### F · Remove the LLM

The same command uses Python's standard library. The station thresholds, streaks and withheld comparisons survived without a model, search server or generated prose. The existing care recount also runs independently. **Pass.** A language model adds no information to the threshold calculation.

## 05 / Delete, keep, rebuild

1. **Delete from the sales demonstration** the optional blackout and drill journeys in `drill.js`, and the default hypothetical closure in `command.js`. Keep them isolated for existing users. They cannot answer what actually happened. Retire claims that movement or additional feeds improve detection.
2. **Keep** `reach.js`, `verify_coverage.py`, raw evidence links, temporal pairing and `engine/change.py` as a review aid. The care export demonstrates why the net number alone can mislead. Keep search as an entry point.
3. **Rebuild the trust boundary first.** The baseline browser returned unrelated Italian warnings for “floods in Italy today” and sub-threshold records for “earthquakes above magnitude 5 in Europe”. The first correction produced zero eligible report matches for both questions on the tested snapshot. An empty result means no qualifying available evidence. Flood titles can omit relevant translations. Search syntax is bounded. Numeric filters precede ranking in the browser, and a bare engine API call is not equivalent to that client.
4. **Replace rectangle membership.** The follow-up search still called Swiss events French and returned French stations for Germany. Country queries now prioritize explicit country codes and test otherwise untagged coordinates against [Natural Earth][ne] 1:50m land polygons. These generalized polygons can exclude nearshore points. Radius queries and image search have different semantics. Do not treat them as jurisdiction determinations. In the 13:23 UTC live browser recheck, “earthquakes in France” returned four French records. “weather in Germany” returned a capped 30, with no French station titles. Both previous false-positive questions returned zero matches. These observations refer to the current feed subset and can change on refresh.
5. **Replace absolute confidence with specific missingness.** An expired warning, missing station window, unavailable source and confirmed zero have different meanings. The updated client restricts search to available records in the stated time windows, labels future starts, and identifies results capped at 30. Full multilingual hazard interpretation remains unproven.

## 06 / Six competing investments

**Ranking policy.** Give double weight to usable acquisition cadence, a recurring decision, independent validation and survival without a finished incident feed. Give single weight to how much computation is indispensable, defensibility and solo engineering cost. Any missing legal route to the input, untestable output or dependence on a fabricated ground truth blocks production. The bands are judgments about what one engineer can prove. Only the first has a working pilot in this release.

| Order | Output | Access ×2 | Decision ×2 | Validation ×2 | Survives ×2 | Computation | Defensibility today | Cost |
|---|---|---|---|---|---|---|---|---|
| 1 | Persistent local extremes | Good for archive | Plausible | Direct | Yes | Essential | Low | Low |
| 2 | Change in residents within observed flood coverage | Mixed | Strong | Partial | Conditional | Essential | Moderate | Moderate |
| 3 | Independent surface-water onset | Mixed | Strong | Labels needed | Yes | Essential | Moderate | Higher |
| 4 | Next-day minimum threshold transition | Short archive | Strong | Prospective only | Yes | Essential | Low so far | Moderate |
| 5 | Station outage reconstruction | Mixed | Unproven | Masked holdout | Yes | Essential | Low | Moderate |
| 6 | Acquisition selection by uncertainty reduction | Mixed | Internal | Replay needed | Yes | Essential | Low at this scale | Higher |

These are alternative experiments. Do not schedule six builds. The time estimates below start only if a candidate is selected. Each assumes an existing computer, a small study area and no new paid service. Pause any experiment that needs commercial imagery, a subscription or rights beyond public evaluation.

### 1 · Local extremes with explicit gaps — select

**User and repeat decision.** A municipal climate analyst preparing a weekly review needs a shortlist of sustained unusual days and the stations too incomplete to use. The artifact is a date-by-station table with reproducible thresholds. Lisbon on 23 June is the first example. A mild absolute reading can still be unusual at a particular station.

**Method and access.** Daily [GHCN-Daily TMIN][format], point support, observed Iberian lag of 5–48 days. Public files worked without login. Raw redistribution remains outside the tested scope. The 13-file budget was under 12 MB. Start with the ranked calendar window. A challenger fits cyclic quantile regression with station-specific trends and rolling-origin training. Keep `extremes.py` separate from `monitor.js`. Avoid a new incident database. ECA&D and the national portals make the basic index easy to copy.

**Proof and kill rule.** Compare against one-day anomalies, the fixed 20 °C rule and an independently implemented worksheet. Hold out another basin and an untouched season. Kill the analyst product if it cannot reduce review time at equal correctness. Kill any alert use while input lag exceeds the decision window. In two weeks reproduce the calculations and interview users. In eight, measure correction rates and time to answer. In six months expand only where a comparable source and repeat demand exist.

### 2 · Change in population intersecting observed floodwater — reserve

**User and repeat decision.** Regional civil-protection planners need to know which municipalities to reassess after the next valid observation. Return a table of newly intersected, no longer intersected and still unknown resident estimates. Try the actual seven-date Serra da Estrela GFM search described in `verification.txt`. A missing date would be excluded. There was no confirmed positive in that sample.

**Method and access.** Intersect two valid water masks on common observed support, remove persistent water, and apply fractional area weights to [GHSL population][ghsl]. Report bounds under alternative allocations within mixed cells. A challenger uses building-weighted allocation with registered change uncertainty. The local WMS is display evidence only. Obtain scientific GFM masks and exclusions, or derive independent masks from Sentinel-1. Confirm product grid, permitted use, observation time and latency before computing any total. A 100 × 100 km trial at 20 m needs 25 million cells per layer, about 25 MB per byte mask. Population epoch is a structural estimate. Use `operations.py / exposure` for population handling and discard the circular footprint assumption. [CEMS mapping][cems] is the comparator.

**Proof and kill rule.** Within two weeks reproduce one independent equal-area GIS overlay. By eight weeks compare deltas on an unseen basin against independent mapping and quantify noise on unchanged control areas. At six months recheck another national boundary. Stop if apparent growth follows cloud, acquisition or grid changes, or if the workflow cannot beat a GIS analyst. This fails the strongest subtraction test until primary masks can be derived independently.

### 3 · Persistent surface-water onset directly from radar

**User and repeat decision.** A watershed analyst deciding which lowland change to verify after each pass needs a dated polygon and an observation interval. Use the retained 6 and 12 December ascending relative-orbit 147 example as an acquisition check. It demonstrates comparable inputs only.

**Method and access.** Build seasonal same-orbit reference distributions of linear VV and VH from [Sentinel-1 RTC][rtc]. Compare log changes, mask steep slopes, shadow, known water and invalid pixels, and require spatial coherence. Compare with a probabilistic change-point model if enough looks exist. Reuse `sensors.py / radar` for scene selection. The existing 9 × 9 display grid is too coarse. A 20 km square at a proposed 20 m grid uses about 8 MB for two float bands per scene before masks. Revisit and publication depend on acquisitions. Public STAC metadata does not guarantee signed asset access or redistribution. [APEx][apex] already offers dual-polarization change detection. The proposed distinction is persistence with explicit unknown intervals.

**Proof and kill rule.** In two weeks establish comparable downloads. In eight compare against a single-scene threshold using withheld optical evidence and independent flood maps. Report intersection over union, missed events, false area on dry dates and fraction masked. Kill if the baseline matches performance or agricultural change dominates. Six months would fund a second catchment only with credible independent labels.

### 4 · Next-day local threshold transitions

**User and repeat decision.** An analyst preparing the next day's temperature review needs a calibrated probability that tomorrow's low crosses the local P90. The 2021–2025 replay already shows why persisting the previous flag misses most onsets.

**Method and access.** Pair archived issue times from [ECMWF open data][ecmwf] with station minima on matching reporting intervals. Use a bias-corrected ensemble exceedance fraction. Compare with an out-of-sample logistic calibration using recent station residuals. The open service describes four cycles a day, a short rolling archive, 0.25° products and CC BY 4.0 with terms. Confirm minimum-temperature fields and time steps. A grid value and a point observation differ. Budget tens of MB daily for a bounded extracted series, subject to GRIB access. Keep the date/threshold functions. Store issue-time forecasts separately from subsequent observations. Do not repurpose the 3D interpolator.

**Proof and kill rule.** In two weeks capture a prospective series. At eight weeks check alignment and only report preliminary scores. Test on a held-out season and territory against raw ECMWF, local climatology and persistence using Brier skill, reliability, onset recall and a fixed false-alarm budget. Stop if no improvement survives a block bootstrap over independent spells. Six months may still be too short to observe enough extremes. No paid archive was purchased.

### 5 · Reconstruct missing local readings with uncertainty

**User and repeat decision.** A climate-network quality reviewer needs to know which gaps can support a regional summary. Return an interval and abstention reason for each missing date, always separate from measurements. Portugal’s 2023 gap is the hardest example. A simultaneous regional gap should trigger refusal.

**Method and access.** Start with neighboring-station deviations from their seasonal medians and leave-one-station-out residual quantiles. Challenge with a state-space model accounting for elevation and correlated station errors. Use the same public daily histories, provenance limitations and delays as thesis 1. Test the separate [IPMA observations endpoint][ipmaobs] only after verifying variable equivalence, station matching, rights and daily windows. Its request succeeded, but it does not supply the missing multi-year history in this review. A small point series needs MB, without imagery. Reuse `extremes.decode`. ECA&D already blends nearby records. Distinguish the result by publishing verified refusal behavior under simultaneous outages.

**Proof and kill rule.** In two weeks mask real observed days. In eight withhold contiguous station-months and whole stations. Measure absolute error, nominal interval coverage, width and abstentions against nearest-station and seasonal-median estimates. Stop if the uncertainty interval is too broad to change a decision or fails in extremes. Six months requires a demonstrated paying quality-control workflow. Never feed an imputed value into the observed streak count.

### 6 · Select the next observation by expected information gained

**User and repeat decision.** An imagery analyst with a small download budget needs to decide which already published scene to read next. Return the best eligible item, expected valid area per MB and the realized result. Start with [Sentinel-2 L2A][s2] metadata and the existing 36-chip index. The index alone cannot establish efficiency.

**Method and access.** For a fixed study region, rank items by previously unknown overlap times estimated valid fraction divided by transfer cost. Compare against a model of cloud-mask correlation and expected posterior variance reduction. Reuse `engine/imagery.py` and `engine/chips.py`. Use actual scene masks after acquisition. A 10 km square at 10 m is one million pixels. Four 16-bit bands require roughly 8 MB before masks and resampling. Native bands differ in resolution. Schedule by published item time. Theoretical revisit is insufficient. CDSE catalogue access worked. Confirm asset authentication, quotas, licenses and allowed caching. Existing v10 observation opportunities and STAC sorting make a generic ranked queue redundant.

**Proof and kill rule.** In two weeks log actual download cost and usable area for a bounded set. At eight weeks replay held-out regions and dates against newest-first and least-cloudy-first with identical byte budgets. Kill if verified usable area per byte and time to adequate support do not improve together. A six-month multi-region policy is worthwhile only if costs are material and another validated computation consumes the result.

## 07 / The smallest credible core

**Question.** Which Iberian stations had at least three consecutive daily lows outside their local seasonal range, and where do the records stop us from answering?

**Observation contract.** Key each value by GHCN-Daily station ID, station date and TMIN. Keep minimum temperature in degrees Celsius, source URL, file digest, retrieval time and latest accepted observation date. Station dates retain their provider meaning. They are not synchronized hourly observations. The physical unit is a single instrument's reported daily minimum. The 12 stations form a fixed convenience sample.

**Calculation.** The server reads fixed-width station files, converts tenths of degrees and excludes missing, out-of-range and quality-flagged values. Using 2000 as a leap-year calendar, pool the same date ±7 days around a circular calendar across 1991–2020. Require at least 300 accepted days and 20 distinct years. For each of 10%, 50% and 90%, take the one-based order statistic at the ceiling of that fraction times the count. Strict inequality makes a threshold tie ordinary. This is a versioned screening rule. Neither normality nor independence of consecutive days is assumed.

```text
for each station in date order
    missing reading or insufficient history → reset and return unknown
    direction ← +1 above P90, −1 below P10, otherwise 0
    run ← run + direction if the sign continues, otherwise direction
    fewer than 3 valid consecutive dates → unknown
    absolute run ≥ 3 → sustained in that direction
    count classified stations separately from all unknowns
```

**Implementation after the baseline review.** `extremes.py / decode → baseline → series → snapshot` returns the method version, row schema and dated station values to `extremes.js`. An explicit visit starts at most four concurrent station workers. Requests share jobs. Successful results can be reused for six hours. Failed requests retry on a subsequent check after five minutes. A retained same-window result is labelled cached. A new UTC day shifts the window. The client presents 365 days ending yesterday, plus two context dates, so the first streak length is a lower bound. Counts beyond three are reported conservatively. This is an on-demand in-memory cache. Closing the page does not create an unattended monitoring service.

**What to do in the product.** Open Weather → Daily extremes → Widest overlap. Read the observation date, number classifiable and unknown count first. Pick Lisbon, inspect the three lows and their three different thresholds, then select Latest reading. The audited version moves from nine warm streaks in June to just two assessable stations in December. Export evidence produces JSON for the selected station with up to 30 dates, thresholds, run, sample counts, method and station file digest. That sequence takes a few actions after the archive loads. A published time-to-answer claim requires a user study. The widest date can change as the window rolls.

**Boundaries.** No area interpolation, overnight duration, climate attribution, health outcome, validated forecast or emergency recommendation. A measured temperature on a day without a valid baseline can appear as a number while its classification stays unknown. NOAA can revise files, so hashes identify which bytes were used without guaranteeing their future availability. The current version has no immutable as-of archive. If migrated to v10, use its existing observation identifiers, acquisition store and knowledge-time fields after verifying the deployed schema. Avoid a second event graph.

## 08 / Stop and go gates

| Horizon | Smallest experiment | Stop or narrow the claim when… |
|---|---|---|
| First 72 hours | Already executed the fixed sample, raw-input replay, comparison and web slice. The separate Lisbon CSV implementation agreed on all three thresholds. Check the effect of the measurement change before interpreting trends. | A quality flag, missing day or leap boundary creates a false streak, or station identity fails. Suspend operational alerts immediately on the observed lag. |
| Two weeks | Freeze manifests under permitted terms. Record first-seen time and later corrections. Have a climate analyst check a blind worksheet covering extremes, ordinary days, ties and gaps. Compare with IPMA, AEMET and ECA&D. | The same answer is as easy with existing tools, errors persist, or analysts will not repeat the task. |
| Weeks 3–8 | Measure retrieval latency by station and actual missed station-days. Cross-check an untouched basin with a separate national observation chain. Compare task time and correctness in randomized order. Log all exclusions. | Delay exceeds the analyst's review window, matched series have incompatible definitions, or any speed gain requires hiding missing evidence. |
| Months 3–6 | Extend to a second region only after independent agreement, repeat use and licensing clearance. Collect prospective forecast vintages only for a separately approved evaluation. | Sites move or are revised without traceability, or results degrade materially under a withheld season. A health-service claim additionally needs a partner and a real outcome study. |

The approved spend ceiling is unknown. The pilot used existing hardware and public endpoints. Set incremental spend to zero pending approval. New licensing, data retention obligations or around-the-clock service require a separate decision.

## 09 / Founder briefing

**Miguel, sell the question before expanding the map.** Ask a regional analyst to show the last time they had to reconstruct a prolonged temperature anomaly across the Spanish–Portuguese border. Ask for the actual worksheet, deadline and consequence of missing a station. If that work does not recur, stop this product direction.

**Show two results.** First show how the Kyiv site comparison improves total reach while dropping previously covered areas. Then show Lisbon's three measured lows, the 0.1 °C margin on day three and why only two stations could answer the latest-date question. The impressive part is being able to explain exactly which observation would reverse a conclusion.

**Spend the next engineering week on one risk.** The archive is too slow and incomplete for an operational warning. Measure first availability and corrections with a second source, starting with the Portuguese gaps. Do not patch missing observed dates with model estimates. Do not buy imagery to fix a temperature-history problem.

**Protect one product boundary.** Public intelligence can prompt a review. Acceptance of patients, access to a road, a cyber compromise or an emergency declaration each needs separate evidence. Put the evidence needed to change the decision next to the result.

**Defensibility today is weak.** A competitor can reproduce the thresholds quickly. An earned advantage would be a lawful history of exactly what was known at each decision time, independent error measurements across jurisdictions and evidence that analysts consistently make the correct call sooner. None has been established at scale. Stop adding sensor tabs, hypothetical emergencies and executive demos until the first buyer can verify an advantage.

## Release checks and remaining risk

The archive can be reached from Weather or directly at `/#extremes`. A browser opened both routes against the running server, selected Madrid Retiro, exported 24.1 °C against a 21.6 °C upper threshold for 23 June and navigated back to Weather. The latest-date control displayed 13 December, with two classifiable stations and ten unknown. The report's six tables and three anchor links were checked in Chromium, including a 390 px viewport. No page exceptions occurred during that sequence.

The first integrated run found a 67 ms main-thread task during high-density panning and flight. The software renderer now reuses a padded image during suitable flights while the overlay follows the current camera. The engine now respects available CPUs and its thread limit. In the browser test the five warmed search calls took 36–94 ms each. A cold direct request during indexing took 9.215 seconds. These are isolated samples, not latency guarantees. The client's eight-second default timeout can still lead to text fallback during a cold start. Server and browser query clocks, record scopes and caches differ.

See `verification.txt` in the release for the automated run and its scope. Real-provider checks are separate from controlled outage and regression tests.

## Reproduction and sources

Run the server with `python3 serve.py`, visit `/#extremes` and use the benchmark command in section 04. The optional local semantic service has separate dependencies documented in `GLOBE.md`. The [recorded result file](audit/results.json) lists all 13 input URLs and digests. The [station inventory][inventory], [station directory][stations], [format description][format] and [release notes][status] document the upstream structure. The comparison uses the [ECA&D handbook][handbook] as a methodological reference. The [Natural Earth vector source][nefile] is generalized to five decimal places for the gazetteer's countries. No raw station history, model weights, user notes or private operational data is bundled with this report.

[p0]: https://www.palantir.com/docs/foundry/ontology/overview
[p1]: https://www.palantir.com/docs/foundry/app-building/operational-apps
[p2]: https://www.palantir.com/docs/foundry/functions/overview
[and]: https://developer.anduril.com/guides/concepts/overview
[andnews]: https://www.anduril.com/news/anduril-s-lattice-a-trusted-dual-use-commercial-and-military-platform-for-public-safety-security
[cems]: https://mapping.emergency.copernicus.eu/about/
[efas]: https://european-flood.emergency.copernicus.eu/european-flood-awareness-system-efas
[effis]: https://forest-fire.emergency.copernicus.eu/about-effis/technical-background/fire-danger-forecast
[stac]: https://documentation.dataspace.copernicus.eu/APIs/STAC.html
[esa]: https://www.esa.int/articles/about-us/directorates/earth-observation-programmes/copernicus/emergency-services
[ghsl]: https://publications.jrc.ec.europa.eu/repository/handle/JRC133256
[inspire]: https://knowledge-base.inspire.ec.europa.eu/overview/use_en
[ogc]: https://www.ogc.org/standards/sensorthings/
[lcmap]: https://www.usgs.gov/special-topics/lcmap/lcmap-did-you-know
[apex]: https://algorithm-catalogue.apex.esa.int/apps/sentinel1_changedetection
[edo]: https://drought.emergency.copernicus.eu/data/factsheets/factsheet_combinedDroughtIndicator_v4.pdf
[deste]: https://digital-strategy.ec.europa.eu/en/policies/destination-earth
[wildfire]: https://arxiv.org/abs/2112.02447
[status]: https://www.ncei.noaa.gov/pub/data/ghcn/daily/status.txt
[dir]: https://www.ncei.noaa.gov/pub/data/ghcn/daily/
[countries]: https://www.ncei.noaa.gov/pub/data/ghcn/daily/ghcnd-countries.txt
[ecad]: https://www.ecad.eu/indicesextremes/indicesdictionary.php
[climdex]: https://climdex.org/learn/indices/
[p5]: https://www.palantir.com/docs/foundry/architecture-center/ontology-system/
[andapi]: https://developer.anduril.com/reference/overview/overview
[glofas]: https://global-flood.emergency.copernicus.eu/general-information/about-glofas/
[inventory]: https://www.ncei.noaa.gov/pub/data/ghcn/daily/ghcnd-inventory.txt
[csv]: https://www.ncei.noaa.gov/data/global-historical-climatology-network-daily/access/PO000008535.csv
[lis]: https://www.ncei.noaa.gov/pub/data/ghcn/daily/all/PO000008535.dly
[stations]: https://www.ncei.noaa.gov/pub/data/ghcn/daily/ghcnd-stations.txt
[madrid]: https://www.ncei.noaa.gov/pub/data/ghcn/daily/all/SP000003195.dly
[ms]: https://data.meteostat.net/daily/08535.csv.gz
[ipmaobs]: https://api.ipma.pt/open-data/observation/meteorology/stations/observations.json
[airport]: https://aviationweather.gov/data/cache/metars.cache.csv.gz
[gsod]: https://www.ncei.noaa.gov/data/global-summary-of-the-day/access/2026/08536099999.csv
[commit]: https://api.github.com/repos/miguelalmeida0/vigia-crisis/commits/main
[s2]: https://stac.dataspace.copernicus.eu/v1/collections/sentinel-2-l2a
[ipma]: https://www.ipma.pt/en/oclima/monitorizacao/index.jsp
[aemet]: https://www.aemet.es/en/serviciosclimaticos/vigilancia_clima
[noaa]: https://www.ncei.noaa.gov/products/land-based-station/global-historical-climatology-network-daily
[format]: https://www.ncei.noaa.gov/pub/data/ghcn/daily/readme.txt
[nefile]: https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson
[ne]: https://www.naturalearthdata.com/about/terms-of-use/
[ecmwf]: https://www.ecmwf.int/en/forecasts/datasets/open-data
[cdi]: https://www.copernicus.eu/en/access-data/copernicus-services-catalogue/combined-drought-indicator
[ixno]: https://www.ecad.eu/indicesextremes/index.php
[handbook]: https://knmi-ecad-assets-prd.s3.amazonaws.com/documents/atbd.pdf
[tn]: https://www.ecad.eu/images/indices/TN90p.png
[tr]: https://www.ecad.eu/images/indices/TR.png
[cat]: https://www.copernicus.eu/en/access-data/copernicus-services-catalogue/european-flood-awareness-system
[bar]: https://www.ncei.noaa.gov/pub/data/ghcn/daily/all/SPE00120278.dly
[c2]: https://www.ncei.noaa.gov/pub/data/ghcn/daily/all/SPE00120296.dly
[c3]: https://www.ncei.noaa.gov/pub/data/ghcn/daily/all/SPE00120287.dly
[api]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/apps/api/src/server.mjs
[routes]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/apps/api/src/modules/detection/detection-routes.mjs
[det]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/apps/api/src/modules/detection/detection-service.mjs
[opapp]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/apps/operator-console/src/app.js
[web]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/apps/web/src/main.js
[fusion]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/packages/domain/src/evidence-fusion.mjs
[geo]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/workers/geospatial/geo_integrity.py
[migration]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/apps/api/src/modules/storage/migrations/007-prospective-causality.sql
[eval]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/scripts/evaluate_area_time_detection_benchmark.mjs
[env]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/apps/api/src/config/env.mjs
[plan]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/docs/vigia-48h-category-reset/07_VALIDATION_AND_METRICS.md
[readme]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/README.md
[release]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/docs/RELEASE-10.0.md
[cap]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/docs/intelligence/EXISTING_CAPABILITY_MAP.md
[ceo]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/docs/ceo-review/CEO_VERDICT.md
[base]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/docs/intelligence/sub-75-world-class-baseline.md
[old]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/docs/vigia-48h-category-reset/04_DETECTION_ENGINES.md
[start]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/docs/START_HERE.md
[contract]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/docs/DATA-SOURCES.md
[theatre]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/docs/ceo-review/PRODUCT_THEATRE.md
[activation]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/docs/intelligence/real-world-activation-baseline.md
[limits]: https://github.com/miguelalmeida0/vigia-crisis/blob/241e0f6fb6756735650c3ff8b440120591f77a04/docs/reality/KNOWN_LIMITATIONS.md
[rtc]: https://planetarycomputer.microsoft.com/dataset/sentinel-1-rtc
