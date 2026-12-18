import time
from rasterio.transform import from_origin
from rasterio.warp import transform as warp
from engine import change, chips
from engine.encoders import HashImage
from engine.planner import CONCEPTS, km_between
from .s2fixture import SIG, X0, Y0, paint, tile_lonlat_bbox, write_tile

LABELS = [c["label"] for c in CONCEPTS]
BEFORE, AFTER = ("2026-11-15", "2026-11-30"), ("2026-12-05", "2026-12-17")
FOREST = SIG("dense forest")


def build(tmp_path, after_patterns, after_cloudy=None):
    ix = chips.ChipIndex(HashImage(), tmp_path / "ix")
    looks = [({k: FOREST for k in [(0, 0), (0, 1), (1, 0), (1, 1)]}, None, "2026-11-20T11:20:00+00:00"),
             (after_patterns, after_cloudy, "2026-12-10T11:20:00+00:00")]
    for pats, cloudy, date in looks:
        refl, scl = paint(chip_patterns=pats, cloudy=cloudy)
        ix.add(chips.cut(refl, scl, from_origin(X0, Y0, 10, 10), "EPSG:32629"), {"id": "S2_" + date[:10], "date": date})
    return ix


def centre(r, c):
    (lon,), (lat,) = warp("EPSG:32629", "EPSG:4326", [X0 + c * 2240 + 1120], [Y0 - r * 2240 - 1120])
    return lon, lat


def test_changed_cell_ranks_first(tmp_path):
    ix = build(tmp_path, {(0, 0): FOREST, (0, 1): FOREST, (1, 0): SIG("burn scar"), (1, 1): FOREST})
    out = change.run(ix, tile_lonlat_bbox(), BEFORE, AFTER, LABELS)
    assert out["scanned"] == 4 and out["skipped"] == 0
    top = out["cells"][0]
    assert km_between(*centre(1, 0), top["lon"], top["lat"]) < 0.3
    assert top["score"] > 0.2 and all(c["score"] < 0.01 for c in out["cells"][1:])
    assert top["before_date"].startswith("2026-11-20") and top["after_date"].startswith("2026-12-10")
    assert top["before_id"].endswith("@2026-11-20") and top["after_id"].endswith("@2026-12-10")


def test_cloudy_chips_are_skipped_and_counted(tmp_path):
    ix = build(tmp_path, {(0, 0): FOREST, (0, 1): FOREST, (1, 0): FOREST, (1, 1): FOREST}, after_cloudy={(0, 1): 1.0})
    out = change.run(ix, tile_lonlat_bbox(), BEFORE, AFTER, LABELS)
    assert out["scanned"] == 3 and out["skipped"] == 1


def test_labels_describe_the_transition(tmp_path):
    ix = build(tmp_path, {(0, 0): FOREST, (0, 1): FOREST, (1, 0): SIG("burn scar"), (1, 1): FOREST})
    out = change.run(ix, tile_lonlat_bbox(), BEFORE, AFTER, LABELS)
    top = out["cells"][0]
    assert top["from"] == "dense forest" and top["to"] == "burn scar"
    assert all(c["to"] == c["from"] for c in out["cells"][1:])
    assert top["before_scene"].startswith('S2_') and top["after_clear"] == 1
    assert out["note"] == "Each image has at least 80% usable pixels. Check the imagery before acting."


def test_looks_outside_both_windows_are_ignored(tmp_path):
    ix = build(tmp_path, {(1, 0): SIG("burn scar")})
    out = change.run(ix, tile_lonlat_bbox(), ("2026-10-01", "2026-10-31"), AFTER, LABELS)
    assert out["scanned"] == 0 and out["cells"] == [] and out["skipped"] == 4


def test_change_job_indexes_both_windows_then_ranks(engine, tmp_path):
    scenes = []
    for date, pats in [("2026-11-20T11:20:00+00:00", {(1, 0): FOREST}), ("2026-12-10T11:20:00+00:00", {(1, 0): SIG("burn scar")})]:
        d = tmp_path / date[:10]
        d.mkdir()
        refl, scl = paint(chip_patterns=pats)
        s = write_tile(d, refl, scl)
        s["date"], s["id"] = date, "S2_" + date[:10]
        scenes.append(s)
    engine.app.state["find_scenes"] = lambda bbox, start, end, max_cloud=60: [s for s in scenes if start <= s["date"][:10] <= end]
    w, s, e, n = tile_lonlat_bbox()
    job = engine("/change", {"lon": (w + e) / 2, "lat": (s + n) / 2, "km": 4.48, "before": list(BEFORE), "after": list(AFTER)})["job"]
    for _ in range(200):
        j = engine(f"/jobs/{job}")
        if j["state"] in ("done", "error"):
            break
        time.sleep(0.05)
    assert j["state"] == "done", j
    top = j["result"]["cells"][0]
    assert top["to"] == "burn scar" and km_between(*centre(1, 0), top["lon"], top["lat"]) < 0.3
    assert j["result"]["scanned"] == 4 and "80% usable pixels" in j["result"]["note"]


def test_saved_comparison_requires_matching_windows_and_no_network(engine, tmp_path):
    engine.app.state["chips"] = build(tmp_path, {(0, 0): SIG("burn scar")})
    calls = []
    def unavailable(*a, **k):
        calls.append(True)
        raise OSError("down?sig=private")
    engine.app.state["find_scenes"] = unavailable
    w, s, e, n = tile_lonlat_bbox()
    def compare(saved, after):
        job = engine("/change", {"lon": (w + e) / 2, "lat": (s + n) / 2, "km": 4.48, "before": list(BEFORE),
                                 "after": list(after), "savedOnly": saved})["job"]
        for _ in range(200):
            j = engine(f"/jobs/{job}")
            if j["state"] in ("done", "error"):
                return j
            time.sleep(.025)
        raise AssertionError("Image job failed to finish")
    local = compare(True, AFTER)
    assert local["result"]["scanned"] == 4 and "Saved images only" in local["message"]
    assert compare(True, ("2026-12-11","2026-12-17"))["result"]["scanned"] == 0
    assert not calls
    failed = compare(False, AFTER)
    assert calls and failed["state"] == "error" and "private" not in str(failed)

