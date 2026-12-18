# Language and data provenance

The interactive interface uses English. Operators can check the original place and care names without changing a route, a source record or a signed drill. **Local names** switches the map and hospital labels in Operations and Care coverage. **English names** switches them back. In Care, open the source disclosure to see the registered text and address. The directory spelling remains in JSON exports alongside display labels.

## Name handling

1. Keep the provider name and ID on the facility. The OSM readers preserve localized name tags where supplied. A requested directory alias wins if the original's numbers match. Lookalike site names do not merge records in the case.
2. When a localized alias is absent, apply the shared care vocabulary in names.js. It recognizes common phrases, number markers and service terms. For example, the English display of Київська міська клінічна лікарня №12 is Kyiv City Clinical Hospital No. 12. Directory aliases may have different English wording.
3. Romanize remaining names in supported alphabets for legibility. Romanization changes the script and does not establish a translation. Original addresses and local spellings matter when communicating with a site. Abbreviations, word order, unknown names, historic spellings and closely related scripts need human review.
4. The downloaded receiver embeds the same terminology. Signatures still cover the original name and packet. No names, cases or warnings go to an external translation service.

## Maps

The default street layer uses [OpenFreeMap](https://openfreemap.org/), [OpenMapTiles](https://openmaptiles.org/) and [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The server discovers the active vector extract from the provider. The client draws streets and collision-checked names in separate passes. It prefers English labels, otherwise Latin variants or transliteration. The same renderer runs under route comparison, Operations and Care coverage. Local labels depend on the source. It is normal to see fewer names at a continental zoom. An incomplete background is marked separately from road calculations.

The compact vector.js bundle uses @mapbox/vector-tile, @mapbox/point-geometry and pbf. License texts and versions are in vector.LICENSE. To rebuild with Node 18 or later in a temporary directory, install the listed versions and esbuild 0.25.12. Create encoder.js with the following content and run the command below.

    export {VectorTile} from '@mapbox/vector-tile'
    export {default as Pbf} from 'pbf'

    npx esbuild encoder.js --bundle --format=iife --global-name=VigiaTiles --minify --outfile=vector.js

## Cross-border briefs

Exchange offers English, French, German, Portuguese, Spanish and Italian brief templates with service terms, local number formatting for route lengths and times, and facility names in the selected language when available. Operators can change language after importing a CAP alert. New imports retain up to 40 event-bearing language blocks for the summary, including the headline or event, area text and severity. A matching language block appears when available. If absent, the initially selected block stays tagged with its language. Previously saved alerts may contain just one block. The summary is not a full CAP archive. Retain the original.

There is no general-purpose interpretation of free text. Operator notes, provider quotations, service codes, identifiers and timestamps are preserved as evidence. The terminology is neither a certified translation nor a facility capability check.
