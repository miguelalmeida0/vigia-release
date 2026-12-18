import io
import numpy as np
import pytest
from PIL import Image
from rasterio.transform import from_origin
from engine import chips, imagery
from engine.encoders import HashImage
from .s2fixture import PX, X0, Y0, SIG, paint, tile_lonlat_bbox, write_tile

NO_PLAN = {"place": None, "radius_km": None, "time": None}


def test_read_gives_twelve_bands_of_reflectance_on_the_10m_grid(tmp_path):
    refl, scl = paint()
    scene = write_tile(tmp_path, refl, scl)
    bands, mask, transform, crs = imagery.read(scene, tile_lonlat_bbox())
    assert bands.shape[0] == 12 and bands.dtype == np.float32
    assert abs(bands.shape[1] - PX) <= 2 and abs(bands.shape[2] - PX) <= 2 and mask.shape == bands.shape[1:]
    assert transform.a == 10 and str(crs) == "EPSG:32629"
    assert np.allclose(bands[3, 10, 10], refl[3, 10, 10], atol=2e-4)  # B04, offset removed
    assert set(np.unique(mask)) == {4}


def test_chips_tile_the_window_without_gaps():
    bands = np.zeros((12, 500, 470), np.float32)
    scl = np.full((500, 470), 4, np.uint8)
    out = chips.cut(bands, scl, from_origin(X0, Y0, 10, 10), "EPSG:32629")
    seen = np.zeros((500, 470), bool)
    for c in out:
        assert c.array.shape == (12, 224, 224)
        r, k = c.offset
        seen[r:r + 224, k:k + 224] = True
    assert seen.all() and len(out) == 9
    assert len({c.cell for c in out}) == 9
    w, s, e, n = out[0].bbox
    assert -9.5 < w < e < -9.0 and 38.0 < s < n < 39.0


def test_window_smaller_than_a_chip_gives_no_chips():
    assert chips.cut(np.zeros((12, 100, 100), np.float32), np.full((100, 100), 4, np.uint8), from_origin(X0, Y0, 10, 10), "EPSG:32629") == []


def test_clear_fraction_rule():
    refl, scl = paint(cloudy={(0, 0): 0.21, (0, 1): 0.196})  # 79 % and 80.4 % valid
    out = {c.offset: c for c in chips.cut(refl, scl, from_origin(X0, Y0, 10, 10), "EPSG:32629")}
    assert not out[(0, 0)].clear and out[(0, 224)].clear and out[(224, 224)].valid_frac == 1.0
    ix = chips.ChipIndex(HashImage())
    added = ix.add(list(out.values()), {"id": "S2T_TEST", "date": "2026-12-10T11:20:00+00:00"})
    assert added == {"added": 3, "skipped": 1} and ix.size == 3


def test_text_search_ranks_the_chip_that_looks_like_the_concept(tmp_path):
    refl, scl = paint(chip_patterns={(1, 0): SIG("burn scar"), (0, 1): SIG("flooded farmland")})
    ix = chips.ChipIndex(HashImage(), tmp_path)
    ix.add(chips.cut(refl, scl, from_origin(X0, Y0, 10, 10), "EPSG:32629"), {"id": "S2T_TEST", "date": "2026-12-10T11:20:00+00:00"})
    hits = ix.search_text(["burn scar"], NO_PLAN, k=4)
    assert hits[0]["offset"] == [224, 0] and hits[0]["concept"] == "burn scar"
    assert hits[0]["score"] > hits[1]["score"] and hits[0]["date"].startswith("2026-12-10")
    assert any("burn scar" in w for w in hits[0]["why"])
    hits = ix.search_text(["flooded farmland", "burn scar"], NO_PLAN, k=2)
    assert {tuple(h["offset"]) for h in hits} == {(224, 0), (0, 224)}


def test_search_respects_the_plan_place_and_time(tmp_path):
    refl, scl = paint(chip_patterns={(1, 0): SIG("burn scar")})
    ix = chips.ChipIndex(HashImage(), tmp_path)
    ix.add(chips.cut(refl, scl, from_origin(X0, Y0, 10, 10), "EPSG:32629"), {"id": "S2T_TEST", "date": "2026-12-10T11:20:00+00:00"})
    far = {"place": {"type": "city", "name": "Athens", "lon": 23.7, "lat": 37.98}, "radius_km": 50, "time": None}
    assert ix.search_text(["burn scar"], far, k=4) == []
    late = {"place": None, "radius_km": None, "time": {"from": "2026-12-14T00:00:00+00:00", "to": None}}
    assert ix.search_text(["burn scar"], late, k=4) == []


def test_preview_is_a_224_px_true_colour_png(tmp_path):
    refl, scl = paint()
    ix = chips.ChipIndex(HashImage(), tmp_path)
    ix.add(chips.cut(refl, scl, from_origin(X0, Y0, 10, 10), "EPSG:32629"), {"id": "S2T_TEST", "date": "2026-12-10T11:20:00+00:00"})
    hit = ix.search_text(["burn scar"], NO_PLAN, k=1)[0]
    img = Image.open(io.BytesIO(ix.preview(hit["id"])))
    assert img.size == (224, 224) and img.mode == "RGB"
    lo, hi = img.convert("L").getextrema()
    assert hi - lo > 40


def test_index_survives_a_restart(tmp_path):
    refl, scl = paint(chip_patterns={(1, 1): SIG("burn scar")})
    ix = chips.ChipIndex(HashImage(), tmp_path)
    ix.add(chips.cut(refl, scl, from_origin(X0, Y0, 10, 10), "EPSG:32629"), {"id": "S2T_TEST", "date": "2026-12-10T11:20:00+00:00"})
    ix.add(chips.cut(refl, scl, from_origin(X0, Y0, 10, 10), "EPSG:32629"), {"id": "S2T_TEST", "date": "2026-12-10T11:20:00+00:00"})
    again = chips.ChipIndex(HashImage(), tmp_path)
    assert again.size == 4
    assert again.search_text(["burn scar"], NO_PLAN, k=1)[0]["offset"] == [224, 224]


class FakeItem:
    def __init__(self, i, cloud):
        self.id = f"S2B_{i}"
        self.datetime = __import__("datetime").datetime(2026, 12, 10 + i, 11, 20)
        self.properties = {"eo:cloud_cover": cloud, "s2:processing_baseline": "05.11", "s2:mgrs_tile": "29SMC"}
        self.bbox = [-9.6, 38.3, -8.3, 39.3]
        self.assets = {b: type("A", (), {"href": f"https://x/{self.id}/{b}.tif"})() for b in ["B01", "B02", "B03", "B04", "B05", "B06", "B07", "B08", "B8A", "B09", "B11", "B12", "SCL", "visual"]}


def test_scene_search_reads_stac_items_clearest_first():
    calls = {}

    class Client:
        def search(self, **kw):
            calls.update(kw)
            return type("S", (), {"items": lambda self: iter([FakeItem(1, 40.0), FakeItem(2, 3.5)])})()

    scenes = imagery.search((-9.3, 38.6, -9.0, 38.8), "2026-12-01", "2026-12-17", max_cloud=60, client=Client())
    assert calls["collections"] == ["sentinel-2-l2a"] and calls["query"] == {"eo:cloud_cover": {"lt": 60}}
    assert [s["id"] for s in scenes] == ["S2B_2", "S2B_1"]
    assert scenes[0]["offset"] == -1000 and set(scenes[0]["hrefs"]) == set(imagery.BANDS) | {"SCL"}
    assert scenes[0]["tile"] == "29SMC" and scenes[0]["date"].startswith("2026-12-12")


def test_window_is_a_square_around_a_point():
    w, s, e, n = imagery.window(-9.14, 38.72, 22.4)
    assert abs((e - w) * 111.32 * np.cos(np.radians(38.72)) - 22.4) < 0.3 and abs((n - s) * 111.32 - 22.4) < 0.3

def test_same_ground_across_utm_boundary_has_identical_comparison_cells(tmp_path):
    import rasterio
    from rasterio.warp import calculate_default_transform, reproject, Resampling
    first = write_tile(tmp_path, *paint())
    second = {**first, 'hrefs': {}}
    for band, path in first['hrefs'].items():
        target = tmp_path / ('zone30-' + band + '.tif')
        with rasterio.open(path) as src:
            t, w, h = calculate_default_transform(src.crs, 'EPSG:32630', src.width, src.height, *src.bounds)
            profile = dict(src.profile, crs='EPSG:32630', transform=t, width=w, height=h)
            with rasterio.open(target, 'w', **profile) as dst:
                reproject(rasterio.band(src, 1), rasterio.band(dst, 1), resampling=Resampling.nearest)
        second['hrefs'][band] = str(target)
    def cells(scene):
        return {c.cell for c in chips.cut(*imagery.read(scene, tile_lonlat_bbox())) if c.clear}
    assert len(cells(first)) == 4
    assert cells(first) == cells(second)
