# Globe, search and satellite imagery

Start the app from this directory with `python3 serve.py` and open http://127.0.0.1:3000/#globe. A current browser with WebGL 2 is recommended. The server defaults to the loopback interface. Keep the application and its engine on a trusted network.

## Explore the current reports

- Use **Map** or **G** to change views. Drag to turn the globe, Shift-drag to tilt, and scroll or pinch to zoom. The app remembers your preference. Links ending in `#globe` and `#map` override it for that visit. The flat map also works when WebGL is unavailable. At city scale, the globe projects labelled OpenFreeMap street tiles onto Earth. The geographic overview remains visible if tiles fail.
- The **In orbit** panel uses CelesTrak orbital elements and satellite.js for NOAA-20, NOAA-21 and Aqua. Select a heat detection to see predicted observation opportunities. A pass cannot guarantee an image or a fire detection.
- The particle layer shows approximate transport from heat detections using forecast wind at 850 hPa. These particles cannot establish smoke concentration, air quality, wildfire extent or a route's safety. Open-Meteo is the primary provider. Install GDAL command-line tools with GRIB support for the NOAA GFS fallback.
- Select an earthquake to replay estimated wave travel and view the depth section. The simplified crust model uses constant speeds. A replay is historical and supplies no early warning. Reduced motion disables automatic playback.
- **Explore → Imagery** opens the NASA GIBS daily mosaics. Select NOAA-21 true colour, vegetation (M11/I2/I1) or snow and ice (M3/I3/M11). The latter two are false-colour composites. NOAA-20 and MODIS Aqua true colour are also available. Satellite mosaics may contain clouds, partial coverage and stitching artefacts.
- Use **Compare dates** to swipe between registered views. **Highlight changes** colours brighter pixels amber and darker ones blue. Adjust the minimum difference on the 0–255 brightness scale. Brightness uses rounded 0.2126 R + 0.7152 G + 0.0722 B. Opaque pairs with nonzero RGB totals are counted. The black-pixel exclusion can remove genuine dark pixels and cannot detect every swath gap. This compares displayed brightness, not surface reflectance or damage. Sensor matches use the last 24 hours independently of image dates.
- Select a point to check the original RGB, coordinates and reports within 8 km. **Measure from here** measures great-circle distance to a second selection. Use arrow keys to refine the point. **Boost contrast** maps the 2nd and 98th brightness percentiles to black and white using a shared channel stretch. Export includes the histogram, dimensions, bounds, threshold, selected pixel and measurement. Reopening or resizing the view resets the analysis.
- Open a PNG, JPEG or WebP up to 32 MB to inspect its displayed preview entirely in the browser. The server has no image submission endpoint. Local images have no georeferencing, reports or distance tools. No paid key or image model is required.

- **Explore → Consequences** projects a potential six-hour spread over roads, care facilities and population estimates. The origin and growth rate are assumptions. A projected intersection does not establish a closure, evacuation order, verified fire perimeter or casualty count.

## Inspect a location

Choose **Explore → Imagery** and click a point, or focus the satellite view and press Enter. The arrow keys move the sample. Shift moves it ten pixels. The inset magnifies the source mosaic. Use **Zoom here** to recenter, **Measure** for distance to a second point or **Explore terrain** for the selected location. Use **Reset view** to return to the original area.

Choose 5, 10 or 25 km for an estimate of residents from GHSL 2025, care directory entries and reports in the last 24 hours. Reports use the loaded feeds and the current clock, even when viewing a historical image. A facility listing cannot establish current capacity. The circle describes local context, not exposure to a hazard.

For the automatic Sentinel-2 inspection, install the following in the Python environment that runs the web server.

```sh
python3 -m pip install numpy rasterio Pillow
python3 serve.py
```

The server searches [Element 84 Earth Search](https://earth-search.aws.element84.com/v1/) for Sentinel-2 L2A images around a selected European point. This feature needs internet access and works without model files, a paid API key or the separate search engine. The server queries the geographic window and date range. Local file inspection stays in the browser.

The square is 4.8 km across. The search ends on the NASA date and covers 45 days, favouring recent passes with lower catalogue cloud estimates. Up to five candidates are checked. Actual Sentinel dates appear on each image. A single usable pass can be inspected on its own. A pair requires at least five days between passes, 60% usable per image and 50% overlap. Cloud, shadow, snow and other excluded pixels are dimmed. Classification errors and haze can still affect the result.

Open **Compare scenes** and drag the divider. Select a layer to compare matched pixels on a shared 10 m grid. Blue indicates a rise and amber a fall. The range adapts to the layer, saturating at the displayed endpoints. Read the numbers before comparing colours across layers.

| Layer | Normalized difference (a − b) / (a + b) | Interpretation |
| --- | --- | --- |
| Vegetation, NDVI | B08 and B04 | Greenness can change with growth, harvest or drought. |
| Water, NDWI | B03 and B08 | Open water can resemble shadows or built surfaces. |
| Burn index, NBR | B08 and B12 | A decline can reflect drying or vegetation loss. It cannot confirm fire. |

Scene classes 4, 5 and 6 with positive RGB and index bands are retained. B12 and classification use resampled 20 m data. The whole-scene average needs at least 50% matched pixels. Each 240 m block needs at least 70%. Select a ranked block, click a block or drag a rectangle. Shift and the arrow keys extend a selection. The rectangle stays fixed across layers. Its result weights retained blocks by their matched pixels, counts excluded blocks against coverage, and requires 70% coverage. **Export evidence** saves JSON including dates, sources, grid, values and local context. **Save image** saves a labelled PNG. No field observation or event classification is implied by these calculations.

## Enable local search and change comparison

The app works with ordinary report filtering when the separate engine is stopped. For semantic search, open a second terminal in this directory. Use Python 3.11 or 3.12. Allow space for PyTorch and approximately 1 GB of model weights. On CPU-only Linux you can install the CPU wheels for torch and torchvision first.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r engine/requirements.txt
python engine/fetch_models.py
HF_HUB_OFFLINE=1 python engine/server.py
```

Open http://127.0.0.1:3000/api/engine/health and check for `e5-small` and `ms-clip` with no warnings. The engine listens on 127.0.0.1 port 3900. The archive excludes weights, acquired imagery and indexes. A fresh index builds from current feeds. Words and filters work while vectors are being computed. Filtered searches only display records still in the current feeds. Monitor, Weather and Fire & heat provide the records for this search. Cyber has its own research tools.

Type **earthquakes in the last 24 hours** or **incêndios perto de Sevilha desde ontem** and press Enter. Check the highlighted location, time and kind and the reason beside each result. Time phrases use the browser's local clock. The globe focuses on those results. Clear the question to restore normal browsing.

Ask **burn scars near Athens**. This asks for visually similar imagery. It does not assert there is a fire. **Fetch looks for this place** retrieves Sentinel-2 L2A scenes and scores small image patches using the local multispectral model. **What changed here?** compares two date ranges. Select a pair and slide the divider to compare acquisitions. Open **Acquisition details** for exact times, provider, scene IDs and usable pixel fractions. A small search window samples the centre of large places. Each preview spans 2.24 km. Differences in cloud, illumination, tide, growing season and contrast can affect the result. Scores are 100 times the cosine distance between image vectors. They measure image difference, with no units or probability interpretation.

Vigia reads available scenes from Microsoft Planetary Computer or Element 84 Earth Search. Set `VIGIA_STAC=earth-search` when starting the engine to select the AWS archive directly. Both require internet access. Imagery is aligned on one 10 m grid even across UTM tile boundaries. The quality filter requires at least 80% usable pixels in each patch. Higher-resolution imagery or independent reports are required to substantiate an incident. The app reports providers that cannot be reached.

## Data and software credits

Globe textures use NASA Blue Marble, night lights, elevation and water mask assets from the three-globe examples. See `build_earth.py`. Orbital elements come from CelesTrak. The orbit library is satellite.js 5.0.0 under the MIT license in `satellite.LICENSE`. Satellite scenes contain modified Copernicus Sentinel data for the acquisition years shown. Other sources include NASA FIRMS, NASA GIBS, EMSC, Open-Meteo and NOAA. Consult the individual record and Sources for dates and provider links.

The optional local encoders are [multilingual E5 small](https://huggingface.co/intfloat/multilingual-e5-small) and [Llama3 MS-CLIP base](https://huggingface.co/ibm-esa-geospatial/Llama3-MS-CLIP-base). Check the model cards and provider terms before deployment. Model inference runs on the machine that starts the engine. A server instance shares an index among its browser sessions. This preview has no tenant isolation.

**Compare saved images** checks the same two date windows against previously acquired tiles for the area. It makes no new provider request. Saved coverage is limited to the exact places and dates acquired. The comparison can return no matching pair even when individual images are available.

## Verify

Install pytest and Playwright in the engine environment and install Chromium with `python -m playwright install chromium`. Set `VIGIA_CHROME` to the browser executable if necessary. Run `python package_release.py` before `python -m pytest -q tests`. Browser and parser tests use controlled responses. Model tests require the downloaded weights. By default the Evia model check reads the live public archive. For a repeatable offline run, VIGIA_EVIA_CHIPS can point to the seven previously acquired clear 12-band tiles from the 20 September 2021 pass, stacked in cut order as a NumPy array. The test verifies its SHA-256 before use. This capture is excluded from the release. See `verification.txt` for the separate live checks.

## Sensors

Open Explore → Sensors, or visit /#sensors. The desk starts at the selected geographic report or Terrain location. Without a selection it starts at Serra da Estrela. Enter decimal latitude and longitude and choose Apply. Coordinates are used for provider queries. Use public locations only. A location change never asserts that an emergency is happening there.

Install NumPy and Pillow in the environment running serve.py for the radar and flash products. Both are included in engine/requirements.txt. The desk uses public data services, independently of the semantic engine. No account keys are needed for these particular endpoints. Check provider terms before redistribution. Data access, coverage and publication delays can vary.

* Sky clock uses satellite.js and CelesTrak TLEs no older than seven days. The browser samples 24 hours at 10-second intervals. Sentinel-1 uses a nominal right-looking IW corridor 350–600 km off track. Other instruments use nominal nadir swaths. Optical looks require daylight. The nearest hourly Open-Meteo cloud forecast is a model estimate. A predicted pass does not establish that the spacecraft will collect an image.
* Flood extent queries Copernicus GFM observed flood extent through the EODC WMS. The point history spans seven UTC dates. First detection means the earliest positive sample in that window. The daily layer spans about 145 km. Coverage, exclusion masks and classification uncertainty must be checked before interpreting a negative result. Confirm with local authorities.
* Lightning & fire queries EUMETSAT MTG accumulated flash area at six five-minute times with a 20-minute publication allowance. Nearest-time WMS products may overlap. Visible pixels are grouped into roughly 9 km cells. The possible coverage of each flash includes in-cloud activity. The Finnish FMI WFS supplies a separate regional ground-flash query. Vigilance markers use the EFFIS mf010.fwi daily map legend at the point or cell centre, starting at High (21.3). The search counts satellite heat reports within 5 km and up to 48 hours after each observation among currently loaded reports. The Monitor typically holds 24 hours. Refresh to check again. This is a screening tool without retrospective completeness or proof of ignition. Missing data, masked cells and no visible flashes cannot establish safe conditions.
* GNSS integrity groups adsb.lol aircraft reports by half-degree cell in a 150 nautical mile radius. Cells show low NIC / valid reports. Position age is limited to 60 seconds. Each location samples at most once per minute while open, with up to 24 UTC hour buckets retained in server memory. Repeated observations of one aircraft can contribute multiple times. Only aggregate counts persist. Low NIC can have numerous causes. This does not identify a jammer or attribute interference.
* Radar change compares two Sentinel-1 RTC VV scenes from the same relative orbit and direction through the Microsoft Planetary Computer tiler. A common geographic window spans approximately 20.16 km. Each cell compares mean linear return on shared valid samples, expressed as 10 log10(later / earlier) in dB. Below 90% common coverage the result is withheld. There is no interferometric coherence, building classification or verified damage assessment. Look for independent evidence before acting.

The map uses OpenStreetMap tiles with attribution. A provider outage can leave the basemap or individual products unavailable. A missing layer never creates synthetic measurements. The server caches requests in five-minute buckets except for one-minute GNSS samples.

## Weather relief

Open Weather and press 3D, or start at `/#weather?3d`. Choose Temp, Wind or Rain. The pitch slider changes the camera angle. Relief cycles through 1×, 1.5× and 0.5× vertical emphasis without changing readings. Show stations restores point locations on the projected ground. Select a reading for its report. The Names layer controls numeric labels.

The WebGL 2 surface estimates values from visible station and model reports. Each vertex uses normalized weights (1 − q)³ / (1 + 10q), where q is squared projected distance divided by squared support radius in the Lambert map. Support ends at approximately 235 km for temperature and 165 km for wind and rainfall. Isolated readings have lower opacity. Coverage fades indicate sampling density, not statistical confidence. This smoothing can miss local extremes and spread local precipitation beyond its observed location. Use the individual reports to verify conditions. Missing values are excluded. Numeric labels use source values. Color and height saturate at the ends of the scale. Relief encodes the weather variable, not ground elevation. Browsers without WebGL 2 retain the readings.

Rendering uses a cached indexed mesh, vertex displacement, gradient shading and derivative-smoothed contours. The map, surface and labels are composited separately. For background on alternative contour extraction and terrain shading see [deck.gl ContourLayer](https://deck.gl/docs/api-reference/aggregation-layers/contour-layer) and [MapLibre hillshade](https://maplibre.org/maplibre-style-spec/layers/#hillshade-method).
