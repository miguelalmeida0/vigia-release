import time
from urllib.error import HTTPError
import pytest
from rasterio.warp import transform as warp
from engine.planner import km_between
from .s2fixture import SIG, X0, Y0, paint, tile_lonlat_bbox, write_tile


def wait(engine, job):
    for _ in range(200):
        j = engine(f"/jobs/{job}")
        if j["state"] in ("done", "error"):
            return j
        time.sleep(0.05)
    raise AssertionError("job never finished")


def test_index_job_then_search_finds_the_chip_that_looks_like_the_question(engine, tmp_path):
    refl, scl = paint(chip_patterns={(1, 0): SIG("burn scar")})
    scene = write_tile(tmp_path, refl, scl)
    engine.app.state["find_scenes"] = lambda bbox, start, end, max_cloud=60: [scene]
    w, s, e, n = tile_lonlat_bbox()
    job = engine("/chips/index", {"lon": (w + e) / 2, "lat": (s + n) / 2, "km": 4.48, "start": "2026-12-01", "end": "2026-12-17"})["job"]
    j = wait(engine, job)
    assert j["state"] == "done" and j["added"] == 4 and j["skipped"] == 0 and j["scenes"] == 1
    out = engine("/search", {"q": "burn scars near Lisbon", "now": "2026-12-17T15:30:00+00:00"})
    assert out["plan"]["imagery"] and out["chips"]
    (lon,), (lat,) = warp("EPSG:32629", "EPSG:4326", [X0 + 1120], [Y0 - 3360])
    assert km_between(lon, lat, out["chips"][0]["lon"], out["chips"][0]["lat"]) < 0.3
    assert out["imagery"]["indexed"] == 4
    png = engine(f"/chip/{out['chips'][0]['id']}.png")
    assert png[:8] == b"\x89PNG\r\n\x1a\n"


def test_cloudy_scenes_are_reported_not_hidden(engine, tmp_path):
    refl, scl = paint(cloudy={(0, 0): 1.0, (0, 1): 1.0, (1, 0): 1.0, (1, 1): 0.5})
    scene = write_tile(tmp_path, refl, scl)
    engine.app.state["find_scenes"] = lambda bbox, start, end, max_cloud=60: [scene]
    w, s, e, n = tile_lonlat_bbox()
    j = wait(engine, engine("/chips/index", {"lon": (w + e) / 2, "lat": (s + n) / 2, "km": 4.48})["job"])
    assert j["state"] == "done" and j["added"] == 0 and j["skipped"] == 4 and "cloud" in j["message"]


def test_no_scene_found_says_so(engine):
    engine.app.state["find_scenes"] = lambda bbox, start, end, max_cloud=60: []
    j = wait(engine, engine("/chips/index", {"lon": -9.14, "lat": 38.72})["job"])
    assert j["state"] == "done" and j["scenes"] == 0 and "No Sentinel-2" in j["message"]


def test_failed_reads_end_the_job_with_an_error(engine):
    def boom(*a, **k):
        raise OSError("HTTP 403 from the blob store")
    engine.app.state["find_scenes"] = boom
    j = wait(engine, engine("/chips/index", {"lon": -9.14, "lat": 38.72})["job"])
    assert j["state"] == "error" and "403" in j["message"]


@pytest.mark.parametrize("path", ["/jobs/nope", "/chip/32629_1_2@2026-12-10.png"])
def test_missing_job_or_chip_is_404(engine, path):
    with pytest.raises(HTTPError) as e:
        engine(path)
    assert e.value.code == 404


def test_one_index_job_reads_at_a_time(engine, tmp_path):
    import threading
    refl, scl = paint()
    scene = write_tile(tmp_path, refl, scl)
    gate, real = threading.Event(), engine.app.state["read_scene"]
    engine.app.state["find_scenes"] = lambda bbox, start, end, max_cloud=60: [scene]
    engine.app.state["read_scene"] = lambda *a, **k: (gate.wait(5), real(*a, **k))[1]
    w, s, e, n = tile_lonlat_bbox()
    body = {"lon": (w + e) / 2, "lat": (s + n) / 2, "km": 4.48}
    a, b = engine("/chips/index", body)["job"], engine("/chips/index", body)["job"]
    time.sleep(0.3)
    states = {engine(f"/jobs/{a}")["state"], engine(f"/jobs/{b}")["state"]}
    gate.set()
    assert states == {"running", "queued"}
    assert wait(engine, a)["state"] == wait(engine, b)["state"] == "done"
