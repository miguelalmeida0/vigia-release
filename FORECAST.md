# Vigia • Warm nights

Run `python3 serve.py`, then open Weather → Warm nights or /#forecast.
This is a research forecast for unusually high daily minimum temperatures at 41 stations in 30 European countries. A daily low can occur during daylight. It does not measure heat stress, identify an emergency or trigger a public warning.

## Read the evidence

Outlook ranks stations by the estimated chance that the daily low will exceed the local seasonal limit. Choose a day and station to see all three source estimates, the local adjustment, the range of earlier errors and links to the inputs. Unscored means the evidence is insufficient.

Verification separates an archived reconstruction from forecasts this server recorded before the target day began. Select a country or station to see where the result holds. The date span covers the first and last eligible readings, with gaps. Warm days caught is recall. Correct flags is precision. First days follow a known day at or below the local threshold. A lower Brier score means lower mean squared probability error.

## European rollout and rapid observations

The original 12 locations and the 29 additional locations use separate requests. A missing regional cycle leaves the other region available. The first issue for each region is immutable. New regions use 60 archived cycles from 19 September through 17 November 2026 for initial calibration. After launch each daily cycle enters the same rolling training window once the lag and observation conditions are met. Country labels identify individual stations. No national averages or uninterrupted continental coverage are implied. Search the outlook by station, country, station ID or matched airport code.

Every ten minutes when available, Vigia checks NOAA Aviation Weather and the Iowa Environmental Mesonet archive. These distribute many of the same METAR observations. Each airport minute counts once, with NOAA preferred. A nearby temperature is shown only if it is less than 90 minutes old and within 25 km of the station. A previous UTC day's sampled minimum requires observations in all 24 hours. An airport can be kilometres away and its hourly samples can miss a colder interval. They never fill missing GHCN-Daily values or settle a forecast. The panel flags calibration based on observations more than 30 days old. Airport evidence is retained for seven days, including source digests, distances and timestamps.

Sources
https://aviationweather.gov/data/api/
https://mesonet.agron.iastate.edu/request/download.phtml
https://www.ncei.noaa.gov/pub/data/ghcn/daily/ghcnd-stations.txt

## External station test · Summer 2026

We kept the Iberian model, observation delay and decision threshold fixed and ran it on disjoint stations in nine countries. The evaluation uses 137 model runs from 15 April to 30 August, covering target dates from 1 June to 31 August. The 11 June cycle was unavailable. The input archive includes a tenth location, Vidin, which was excluded before scoring because its NOAA elevation differs by 559 m from the terrain lookup. Calibration learns from the earlier local readings available under the same 14-day delay rule. These are historical observations retrieved later. This is a geographic and seasonal holdout, not independent third-party or prospective validation.

| Forecast day | Eligible | Caught | Missed | False flags | Recall | Precision |
|---|---:|---:|---:|---:|---:|---:|
| 1 | 815 | 113 | 54 | 56 | 67.7% | 66.9% |
| 2 | 815 | 120 | 48 | 56 | 71.4% | 68.2% |
| 3 | 797 | 115 | 51 | 60 | 69.3% | 65.7% |

For the 809 Day 1 station-days with all three prior observations, the three-day rule caught 38 of 167 events and raised 20 false flags. Vigia caught 113 with 56 false flags. On all 815 days the raw model median caught 134, with 101 false flags. Vigia caught 41 of 70 first days. Results differ substantially by station. Use Verification → Summer test to inspect each station before relying on a pooled score. No alerts were enabled.

Reproduce with Python from the application directory

    python3 -c "import forecast as f; print(f.summaries(f.summer_replay(f.load_europe()))['all-1'])"

## Original Iberian comparison

The earlier 21.0% recall was a 2021–2025 Spanish test of the three-day persistence rule. It cannot be directly compared with this shorter experiment.

Vigia reconstructed 140 consecutive 00 UTC cycles from 1 August through 18 December 2026. All 5,040 combinations of location, run and forecast day had three complete sets of 24 hourly readings. The first paired target was 15 September. The last was 13 December. Station gaps, the training requirement and the initial observation delay reduce the usable sample. 11 locations contributed to Day 1. Porto supplied just six eligible Day 1 records and Castelo Branco supplied none. Madrid Barajas is included separately from Retiro. Valencia is excluded pending a longitude check.

For a matched Day 1 comparison, require three consecutive previous daily lows and their local limits. Of 464 eligible station-days, 82 exceeded the limit.

| Rule | Caught | Missed | False flags | Recall | Precision |
|---|---:|---:|---:|---:|---:|
| Previous three days all warm | 21 | 61 | 9 | 25.6% | 70.0% |
| Previous day warm | 47 | 35 | 36 | 57.3% | 56.6% |
| Vigia at 50% | 60 | 22 | 29 | 73.2% | 67.4% |

The previous rules get the benefit of knowing final readings immediately. In practice those readings can arrive late. At the standard cutoff the new method caught 39 additional warm station-days at the cost of 20 extra false flags versus the three-day rule. In a separate exploratory check, an 80% cutoff caught 34 with eight false flags. That cutoff was inspected after seeing results and needs independent validation. The service keeps the 50% cutoff.

Across 5,000 circular block bootstrap samples of the 90 calendar days, the central 95% of the recall differences ran from +33.3 to +57.6 percentage points using seven-day blocks. With 14-day blocks the range was +34.1 to +58.0 points. All stations on a date stay together. The precision differences span zero in both checks. This describes sampling uncertainty within this short archive. It cannot establish performance in summer or in another country.

For comparison with individual models, include all 503 eligible Day 1 station-days. Of those, 93 were warm. Each unadjusted model flags a day if its minimum exceeds the local threshold.

| Method | Caught | False flags | Mean absolute error in °C |
|---|---:|---:|---:|
| ECMWF IFS | 60 | 56 | 1.811 |
| NOAA GFS | 81 | 164 | 3.064 |
| DWD ICON EU | 70 | 63 | 1.614 |
| Median | 74 | 81 | 1.805 |
| Vigia | 66 | 31 | 1.098 |

Vigia caught 24 of 37 first days. Its Brier score was 0.077 compared with 0.158 for a constant 10% probability. Day 2 caught 65 of 90 warm days with 34 false flags over 485 paired days. Day 3 caught 65 of 90 with 33 false flags over 467 paired days.

These figures describe one partial year. Nearby stations and consecutive days are correlated. The replay uses revised station archives. An archived model run identifies its initialization time, but the original publication time is unknown. The replay cannot establish the lead time that a live user would have received.

## Reproduce the calculation

1. Request the exact 00 UTC cycle from Open-Meteo Single Runs for ECMWF IFS 0.25°, GFS Global and ICON EU at the station coordinates and elevations. For the next three UTC calendar days, take the minimum of all 24 hourly 2 m temperatures per model. Missing hours invalidate a model-day. A complete daily cycle is required for capture. Model grid cells, hourly minima and station reporting windows can differ.
2. Use NOAA GHCN-Daily TMIN records with blank quality flags. For each calendar day, calculate the nearest-rank 90th percentile across a centred 15-day window in 1991–2020. Require 300 observations spanning at least 20 years. A tie is below the flag threshold.
3. At each station and horizon take the median of the three model minima. Compute earlier errors as observed minus median. Use target dates from 90 to 14 days before the run, inclusive, with at least 30 pairs. The estimated low adds the mean error. The displayed range adds the 10th and 90th sample percentiles of errors. It has no guaranteed coverage.
4. Add each earlier error to the current unadjusted median and count how often that result would exceed the local threshold. The estimated probability is (count + 1) / (sample size + 2). The verification flag uses probability ≥ 50%. The displayed point estimate can fall on a different side of the limit because the errors are asymmetric.

To rerun from the frozen inputs with Python 3.10 or later, from the project directory run

    python3 - <<'PY'
    import forecast as f
    seed = f.load_seed()
    end = max(f.iso(r['run']) for r in seed['runs'])
    _, rows = f.history(seed['runs'], seed['stations'], end, True)
    print(f.summaries(rows)['all-1'])
    print(f.score([r for r in rows if r['days']==1], .8)['persistence'])
    PY

Run `python3 audit/warm_verification.py` for the paired comparison, exploratory thresholds and block bootstrap. To check a downloaded evidence bundle, run `python3 audit/warm_verification.py vigia-forecasts.json.gz`. The latter checks issue dates and duplicate IDs, then scores the recorded issues only. Null means no verified prediction is available for that group.

## Recording and safety

Keep the Python server running with persistent writable storage. It checks the daily cycle from 08 UTC, retries an unavailable cycle after 15 minutes and refreshes station data about every six hours, sooner on failure. A first capture late in the day may have much less than 24 hours of notice. The detail panel shows actual time before the target day.

The local SQLite file .tmp/verification/forecasts.sqlite retains the first issue and first valid post-day observation. A missing value stays unknown. Later revisions do not rewrite a scored issue. Downtime creates gaps. There is no backdating. The download package excludes this local database, so a new installation starts its own record. Protect and back up that directory before replacing a running installation.

Export evidence downloads gzip-compressed JSON with issue times, lead times, observation checks, forecasts, local cutoffs, model minima, station data summaries, source URLs and source file digests. It contains derived summaries, not every original response byte. The embedded forecast-replay.json.gz is separate from ongoing verification.

Before considering public alerts, validate on a held-out warm season and new regions at a predeclared false-alarm budget. Check first-day recall, calibration by location and uncertainty across independent heat spells. Continue to rely on official warnings.

## Sources

Forecasts from Open-Meteo, ECMWF, NOAA and DWD, processed into daily minima and adjusted by Vigia.
https://open-meteo.com/en/docs/single-runs-api
https://creativecommons.org/licenses/by/4.0/
Review Open-Meteo API terms and quotas before commercial deployment.
https://open-meteo.com/en/terms

NOAA National Centers for Environmental Information, Global Historical Climatology Network Daily.
https://www.ncei.noaa.gov/pub/data/ghcn/daily/
https://www.ncei.noaa.gov/pub/data/ghcn/daily/readme.txt
