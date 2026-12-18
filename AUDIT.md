# Vigia product review

## Release decision

Ship the portfolio build for evidence review and supervised exercises. Keep it out of dispatch. The most dangerous failure is a plausible answer when the system has lost the evidence behind it. A route can remain geometrically valid while a road is closed, a receiving team has withdrawn acceptance or the last trusted observation has expired.

The clearest opening is cross-border disruption of care. Pick one corridor, two neighboring health systems and a named exercise partner. Win a timed handover drill there before promising European operational coverage.

## What should be different

An incident commander starts with a question. “Can we still get twelve patients to a facility that can accept them within 45 minutes?” Vigia should retain the answer, assumptions, sources, responsible person and next review time together. If a bridge closes, identify which decisions just became unsafe to rely on and who must revisit each one. The map is where the operator checks the evidence.

| Priority | Deliverable | Acceptance test |
|---|---|---|
| P0 | A decision record linked to versioned evidence, with owner, deadline, rationale and explicit unknowns. Keep issued versions immutable. | A second operator can reconstruct what was known at handover after the underlying report changes. |
| P0 | A coverage contract per jurisdiction and source. Capture observation, publication, check and expiry times, source geography and service type. | In a blackout drill every affected decision loses its verified state within the defined freshness budget. Zero results never imply an all-clear. |
| P0 | Shared cases with authenticated roles, conflict detection, audit history and an encrypted offline queue. | Two tabs and two operators edit the same case while disconnected. Reconnect preserves both changes or requests an explicit merge. |
| P1 | Road-segment dependencies across alternatives. Normalize authority road IDs, direction, vehicle class and validity. Match closures and show uncertainty. | Three hospital routes using one bridge count as one dependency. Closing the bridge invalidates all three. No unsupported detour is offered. |
| P1 | Facility identity matching across borders and a time-limited, service-specific acceptance confirmation. Record confirmation channel, role and expiry without patient identifiers. | A directory listing, licensed bed count or monthly occupancy report can never satisfy current acceptance. An expired confirmation reopens the task. |
| P1 | Hazard footprint and time-dependent access. Separate residents inside the footprint from residents cut off by a network loss. | A flood exercise counts each populated cell once, reports uncertainty and preserves the population dataset vintage. |
| P2 | Defensive cyber service dependencies. Link a verified outage of a hospital or dispatch system to the affected care workflow. | A headline alone cannot change operational status. An authorized confirmation creates a review task with an expiry. |

## The drill that should drive the roadmap

Run a supervised exercise on the Galicia–northern Portugal border. Give two teams the same timestamped evidence and alternate tools on a second run. One team starts with its normal workflow. The other starts with Vigia. Have an independent exercise lead score both teams against the same hidden injects.

1. Publish a flood warning and twelve simulated transfers. Give three receiving options, two sharing a crossing. Include a duplicate hospital under another name.
2. Close that crossing, drop a national traffic provider, send a stale reopening notice and withdraw one site's acceptance. Restore the provider with a corrected report.
3. Switch shifts without a verbal briefing. Ask the second operator to identify every unsupported assumption and recover the last defensible plan.
4. Replay the evidence available at each decision, including late arrivals. Measure time to identify the shared crossing, time to invalidate the plan, unsupported claims, duplicate patients allocated, missed handovers and recovery latency.

Proposed release gates are zero false confirmations, zero duplicate allocations, complete attribution of every decision and a 30% reduction in median time to a defensible revised plan over the baseline. These are targets awaiting measurement. Run repeated drills with different crews and a held-out corridor before making competitive claims.

## Engineering findings addressed

- Monitor could count expired road notices and accept invalid retrieval times. Monitor now expires notices and time-limits the live snapshot. Terrain accepts numeric and ISO notice times, discards invalid time data and expires notices without waiting for another refresh.
- A slow traffic request could replace a newer result. The latest request owns the visible state and a failed older request can no longer evict the replacement from cache.
- A partial directory could produce a misleading zero. Care coverage now follows the assessment and export. If the radius request fails, the search waits for the supplementary tile before declaring failure.
- Reading a report during arrivals could leave the previous and next controls pointing at an old index. The test inserts a newer report and checks the identity of the previous report.
- Missing warning coverage metadata could strand the source drawer with Refresh disabled. The provider boundary now rejects that response and preserves a recent valid snapshot within its freshness limit.
- Removed two permanently hidden duplicate training buttons. The visible Simulation and Archive entries remain reachable through Sources.

## Reproduce the release check

Use the Python server and Chromium setup in README.md. From the extracted Vigia directory, run the following in a POSIX shell with the server running on port 3000.

    set -e
    python3 -m pip install playwright==1.62.0
    export PLAYWRIGHT_BROWSERS_PATH="$PWD/.playwright-browsers"
    python3 -m playwright install --only-shell chromium
    export VIGIA_CHROME="$(realpath "$PLAYWRIGHT_BROWSERS_PATH"/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell)"
    PYTHONPATH=.:tests VIGIA_AUDIT=clicks.json python3 -m pytest -q -p button_audit tests --tb=short
    python3 tests/button_inventory.py clicks.json
    python3 tests/live_check.py

The inventory scans literal button IDs and data-attribute names in the six UI source files. A click on a repeated row counts for the family. Keyboard-generated and programmatic clicks also count. Dynamic controls such as terrain pins, nearby reports, pagination, undo, map settings and observation controls have separate test assertions. This is a regression guard. It cannot certify every possible data combination or every control created at runtime.

The tests exercise the print command with a stub, the optional local v10 service failure and JSON import. They do not validate a physical printer, a running private v10 installation, real emergency coordination or every third-party destination. Mobile checks use a narrow Chromium viewport. Safari, Firefox, real devices, prolonged concurrency and independent accessibility certification remain open.

## Performance and availability

The first online pass returned HTTP 503 twice from the IPMA history endpoint. The server now retries a transient history failure once inside the browser's deadline, validates the response shape, and shares successful responses for 35 seconds. Expired history cannot be returned as a fresh success. The city model remains labelled separately.

A repeat run exposed variable panning performance on the software renderer. The exercise map now moves a pre-rendered surface during dragging, caches city labels with a size limit and prepares the drag surface before high-density displays start moving. At rest the high-density map retains its display resolution. Existing frame and long-task budgets are unchanged. Recheck under integrated graphics and thermal throttling before committing to a frame-rate guarantee.

## Final run

The pre-Operations baseline is recorded below. See verification.txt for the latest run.

The Linux Playwright 1.62.0 headless shell (Chrome for Testing 151.0.7922.34) passed all 79 tests in 248.28 seconds. No skips or retries. The one warning came from the installed anyio plugin using a deprecated pytest interface. The independent inventory counted 97 of 97 literal IDs and 41 of 41 selector families, with zero uncaught page exceptions. The server check completed seven routes at 1400 and 390 CSS pixels. Both readings had 12 received feeds and one working backup, Fogos.pt. Primary PTData availability remains unresolved.

Default system Chromium was less consistent. Earlier runs recorded tasks above 50 ms during drag, high-density flight and playback. A software compositor configuration also failed a timing check. The passing run used Playwright's own browser binary and the original budgets. Validate system Chromium separately on target hardware. Never average away a stall or treat a one-time pass as an uptime guarantee.

| Area | Result | Scope |
|---|---|---|
| Monitor, Fire & heat, Weather, Cyber | Pass | Live desktop and mobile smoke, provider controls, degraded and recovered feeds |
| Terrain, Connections, Compare | Pass | Live desktop and mobile smoke, terrain pin, path comparison, capacity forms, evidence links and downloads using controlled inputs |
| Exercise and Archive | Pass | Simulation playback, navigation, map rendering, history boundaries, case capture |
| Sources, cases, watches | Pass | Failure and recovery for 13 sources, editing, local persistence, removal and undo |
| Private v10 live server and OS print | Unverified | Import and failure paths checked, print invocation stubbed |
