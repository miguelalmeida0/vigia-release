import csv, json, zipfile, io, shapefile, pathlib, collections, sys
from care import types

groups = collections.defaultdict(list)
sources = {}
for path in pathlib.Path(sys.argv[1]).glob("*.zip"):
    c = path.stem
    try:
        z = zipfile.ZipFile(path)
        db = shapefile.Reader(
            encoding="latin1",
            **{
                k: io.BytesIO(
                    z.read(next(n for n in z.namelist() if n.endswith("." + k)))
                )
                for k in ["shp", "dbf", "shx"]
            },
        )

        def points():
            for a in db.iterShapeRecords(fields=["osm_id", "osm_type"]):
                if a.shape.points:
                    yield (
                        str(a.record.osm_type) + "/" + str(a.record.osm_id),
                        a.shape.points[0],
                    )

        lookup = dict(points())
        sources[c] = json.load(open(path.with_suffix(".meta")))
        count = 0
        with path.with_suffix(".csv").open(encoding="utf-8-sig") as file:
            for row in csv.DictReader(file):
                id = row["osm_type"] + "/" + row["osm_id"]
                if id not in lookup:
                    continue
                x, y = lookup[id]
                if not -26 < x < 61 or not 32 < y < 73:
                    continue
                kind = next(
                    (k for k in (row["healthcare"], row["amenity"]) if k in types), None
                )
                if not kind or row["operational_status"] in [
                    "closed",
                    "non_operational",
                ]:
                    continue
                groups[f"{int(y)}_{int(x)}"].append(
                    [
                        round(y, 6),
                        round(x, 6),
                        id,
                        row["name"] or row["operator"] or types[kind],
                        types[kind],
                        row["emergency"] or "unknown",
                        " ".join(
                            row["addr_" + k] for k in ["street", "housenumber", "city"]
                        ).strip(),
                        row["opening_hours"],
                        c,
                    ]
                )
                count += 1
        print(c, count, len(lookup), flush=True)
    except Exception as e:
        print("ERR", c, e, flush=True)
with zipfile.ZipFile("directory.zip", "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("sources.json", json.dumps(sources))
    for k, v in groups.items():
        z.writestr(k, json.dumps(v, ensure_ascii=False, separators=(",", ":")))
