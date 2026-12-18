# Care coverage

## Understanding a change in coverage

[Open London](http://127.0.0.1:3000/?city=London#coverage) or [watch the recording](coverage.mp4). The recording replays London data retrieved from the Vigia server. The test browser held the road response so the moving illustration and individual data checks could be seen. The app has no minimum wait. The city illustration is decorative. The map below it uses geographic data.

The **nearest pair** consists of the two eligible sites closest to the search point in a straight line. The **selected pair** is the pair being evaluated. Both are assessed by road from the same population areas. With the 5 km limit and **At least one site**, the London example has 182,372 residents in areas where only the nearest pair meets the limit. The calculation compares site choices, with no change in date or hospital status.

Select the coral area at 51.47935, −0.12741. Its estimated 14,002 residents are 2.3 km from St Thomas’ Hospital in the nearest pair. With the selected pair, the shorter route is 5.1 km to Chelsea Hospital Limited. At **5 km** neither selected site is in range. Select the comparison rows to inspect areas one by one. The rows use population order. The initial result, site names and numbers can change as the sources update.

The [London export](coverage-london.json) preserves the underlying distances and source dates. Run `python3 verify_coverage.py coverage-london.json` to independently sum the area estimates. In the JSON, `lost` is the earlier data key for “in range only with the nearest pair”. The `comparison` section explains each key. Missing distances remain null.

The **Both sites** goal requires two sites within the limit. The details compare counts so you can see if one site is still reachable. All results are estimates based on a sample of roads and facilities. Check services, access and capacity separately.

## Recorded Kyiv result

Use **Care coverage** in the main bar or [open Kyiv on the local server](http://127.0.0.1:3000/?city=Kyiv#coverage). The [Kyiv export](coverage-sample.json) preserves its inputs to the comparison and its cell-level distances for the selected and nearest pairs. The app requests fresh area data every time an area is opened, subject to provider and server caching.

| Pair in the 5 km comparison | Within range of at least one | In range only with this pair | In range only with nearest pair | Within range of both |
| --- | ---: | ---: | ---: | ---: |
| Two nearest to the origin | 426,515 | 0 | 0 | 73,146 |
| Largest total reach | 597,881 | 300,001 | 128,635 | 35,344 |
| Largest reach keeping all baseline areas | 477,076 | 50,561 | 0 | 158,136 |

The largest total hides a substantial change in who is covered. It also leaves fewer people with a second reachable destination. The last row preserves every cell that could reach at least one of the nearest pair and more than doubles the number of people within range of two sites. A second site can share the same access road. The model establishes neither independent routes nor receiving capacity. These totals use all candidate sites, including sites without a known emergency tag.

## What changes a decision

Which two facilities would put the most residents within a chosen road distance? Which neighbourhoods would fall outside the distance limit under that choice? If the objective is to have a second reachable site, does the answer change?

1. Start the server and open [Kyiv](http://127.0.0.1:3000/?city=Kyiv#coverage). Or use **Change area** and select a city or public coordinate. The white diamond marks the search point. **Local names** switches the site and map labels. **Export** downloads the underlying calculations.
2. Choose **At least one site** and **5 km**. The first pair maximizes the number of matched residents within that limit. The white mark on the bar represents the two closest sampled sites to the origin by straight-line distance. The comparison keeps the same eligible pool. Changing the fixed site constrains the alternatives and leaves the nearest comparison intact.
3. Select **Keep all covered areas** to preserve every area meeting the goal with the nearest pair. When fixing a site makes this impossible, **Keep the most existing coverage** keeps the greatest number of those residents in range. **Show highest coverage** returns to the original ranking.
4. Green areas meet the goal only with the selected pair. Coral areas meet it only with the nearest pair. Blue areas meet it with both pairs and grey areas meet it with neither. Select a shaded area or use the arrow keys to view its residents and routes. Short dashed connectors represent the estimated distance between a road node and an endpoint. Unshaded areas have no matched population in the sample.
5. Select **Both sites** to maximize residents with two reachable destinations. The two paths may share roads. **Show sites in range** displays the number of sites within range for each cell. The ranking lists the top three alternatives and identifies the closest pair. Fix one site to find its best complement. **Exclude A** or **Exclude B** removes that destination from the eligible list until restored. **Only sites tagged for emergency care** limits the list to records explicitly tagged yes. Tags cannot verify a working emergency department.
6. **Check driving routes** asks OSRM for an independent calculation from the selected cell centre. This is a separate model over OpenStreetMap. Results can differ from the bounded graph. Only returned paths can continue to **Review in Operations**. This opens a baseline with no closure or invented casualty count. A subsequent scenario requires a deliberate action.
7. Starting from an existing Operations scenario makes its checkpoint available as an optional simulation. This removes graph segments within 90 metres of the checkpoint. The default uses the mapped network. The OSRM comparison is disabled during simulation because it cannot apply this exclusion. The coverage tool cannot confirm real closures or dispatch a vehicle.

## Interpretation

The study area is a circle of 7 km around the chosen origin. The local sample includes major roads, links, tertiary and unclassified roads. It uses OSM node identity and direction and omits some local streets, turn restrictions, entrances and real-time conditions. Endpoint connections are approximate. A straight connector can cross an obstacle. A missing link is inconclusive.

A public directory query supplies candidate locations. The engine considers up to 48 nearby named hospitals or urgent care sites after filtering unambiguous negative emergency tags, some obvious non-care names and, for an Operations entry, matching suspended site IDs. A 150 m separation and unique snapped nodes help reduce duplicate departments. There can still be duplicate listings, specialised facilities and omissions. Sites must match a road node within 300 m. This is a comparison of locations. Verify services, capacity, entrances and road conditions independently.

GHSL 2025 is a population estimate at 1 km resolution. A cell contributes once if its centre lies inside the study area, has a positive estimate and matches a sampled road node within 500 m. The denominator is that matched population. Cells with missing estimates and known residents without a match are reported separately under **Sources & limits**. Distances include both connectors. Residents do not represent patients or people in immediate danger.

The worker runs one reverse Dijkstra search per retained site, then compares every eligible pair at the chosen threshold. It scores the union of reachable cells for one-site coverage and the intersection for two-site coverage. A tie favours fewer residents falling outside the threshold, then the other objective and then shorter population-weighted mean distance to the closer site. A single candidate supports the one-site question only. Candidate limits, geography and the distance threshold affect rankings.

## Reproduce the arithmetic

Run `python3 verify_coverage.py coverage-sample.json` or pass any exported coverage file. This independently checks the selected and closest counts, losses and gains using the per-cell distances. It does not independently verify the road graph or third-party source data.

For a second, deeper check, run `python3 verify_kyiv.py`. It recomputes all 1,128 possible pairs from the 48 retained sites and 137 matched cell centres in the recording. The app searches backwards from each site. This check searches forward from each population cell, applies the same 5 km threshold and verifies all six combinations where accepting lower total reach reduces losses. Both use the same local distance approximation. This checks the calculations and cannot establish actual accessibility.

The file `coverage-roads.json` is a separate, earlier road extract acquired on the same day. The source timestamps are in the files. The extract is a derivative of [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), supplied under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The two sample files are audit inputs only. Neither file is read by the application.

The JSON export identifies the road and directory snapshots when available, retained sites, IDs, choices, exclusions and candidate count. Every matched cell has a resident count and two arrays of modelled distances. A null value means no sampled path. For each array count finite distances at or below roadLimitKm. Compare the count against one for served, or two for backup. Add residents once for each qualifying cell. Sum gains and subtract losses to check the difference from the closest pair.

The public Kyiv run during release testing compared 1,128 pairs in a 48-site sample. At 5 km, 597,881 residents met the one-site threshold in the highest-coverage pair and 426,515 in the closest pair. The difference of 171,366 came from gains of 300,001 and losses of 128,635. The denominator was 1,136,134 matched residents. This is an observed model run, not a standing operational fact. The app recalculates from the available sources and never loads these figures as results.

## Sources and privacy

See OPERATIONS.md for hospital register, OpenStreetMap and population licensing. The vector background uses OpenFreeMap and OpenMapTiles. See LOCALIZATION.md for credit and label handling. Public map, directory and routing services receive geographic requests. Use public places only. No patient details or private residence coordinates. A public server needs appropriate authentication, provider agreements and operational validation before any real-world use.
