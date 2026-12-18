"""Real-model checks. Skipped unless torch, transformers, open_clip and the weights are present
(python3 engine/fetch_models.py downloads them once the model hosts are reachable)."""
from datetime import datetime, timezone
import os
import numpy as np
import pytest

pytestmark = pytest.mark.models
pytest.importorskip("torch")
pytest.importorskip("transformers")


def _cached(repo, filename):
    from huggingface_hub import hf_hub_download
    try:
        return hf_hub_download(repo, filename, local_files_only=True)
    except Exception:
        return None


@pytest.fixture(scope="module")
def e5():
    from engine.models import E5_REPO, E5Small
    if not _cached(E5_REPO, "config.json"):
        pytest.skip("multilingual-e5-small not downloaded")
    return E5Small()


@pytest.fixture(scope="module")
def msclip():
    pytest.importorskip("open_clip")
    from engine.models import MSCLIP_FILE, MSCLIP_REPO, MSClip
    path = os.environ.get("VIGIA_MSCLIP") or _cached(MSCLIP_REPO, MSCLIP_FILE)
    if not path:
        pytest.skip("Llama3-MS-CLIP weights not downloaded")
    return MSClip(path)


def test_e5_ranks_the_athens_fire_over_the_lisbon_flood(e5):
    from engine.records import RecordIndex
    ix = RecordIndex(e5)
    ix.upsert([dict(id="f", kind="heat", title="Thermal detection · Marathon, Attica", when="2026-12-17T10:00:00Z", lon=23.97, lat=38.15),
               dict(id="w", kind="warning", title="Flooding · Lisboa", subtitle="Orange warning for rain", when="2026-12-17T10:00:00Z")])
    hits = ix.search("wildfire near Athens", {"text": "wildfire near Athens"}, datetime(2026, 12, 17, 15, tzinfo=timezone.utc))
    assert hits[0]["id"] == "f"


def test_portuguese_embeds_near_its_english_twin(e5):
    a, b, c = e5.embed(["incêndios florestais perto de Atenas", "forest fires near Athens", "train timetable for Munich"], "query")
    assert float(a @ b) >= 0.85 and float(a @ b) > float(a @ c) + 0.05


def test_words_no_list_knows_find_their_kind_by_meaning(e5):
    from engine.gazetteer import Gazetteer
    from engine.planner import plan
    now = datetime(2026, 12, 17, 15, tzinfo=timezone.utc)
    G = Gazetteer.from_data()
    assert "heat" in plan("Waldbrände bei Athen", now, G, e5)["kinds"]
    assert "quake" in plan("Erdbeben in Griechenland heute", now, G, e5)["kinds"]
    assert plan("ransomware attacks on hospitals", now, G, e5)["kinds"] == []


def test_msclip_reads_a_burn_scar_as_burned(msclip):
    """Test the actual 20 Sept 2021 Evia scene, optionally from the archived clear tiles."""
    capture = os.getenv("VIGIA_EVIA_CHIPS")
    if capture:
        from pathlib import Path
        from hashlib import sha256
        # S2B_34SFJ_20210920_0_L2A. All seven clear tiles in cut() order, 12 bands.
        # Minimum masked NBR -0.274, tile (0, 448). Pin the exact measurement.
        assert sha256(Path(capture).read_bytes()).hexdigest() == "6a86f0f2fc3c083108f0e5ddd70a79a8e23af7b4d18ffdd19089a06ad6bd11fe"
        pixels = np.load(capture, allow_pickle=False)[2]
    else:
        from engine import chips, imagery
        try:
            bounds = imagery.window(23.25, 38.88, 6.72)
            scenes = imagery.search(bounds, "2021-09-05", "2021-09-20", max_cloud=10)
            bands, scl, t, crs = imagery.read(scenes[0], bounds, max_px=672)
        except Exception as e:
            pytest.skip(f"imagery unreachable: {e}")
        cs = [c for c in chips.cut(bands, scl, t, crs) if c.clear]
        pixels = min(cs, key=lambda c: chips.indices(c)["nbr"]).array
    v = msclip.embed_images(np.stack([pixels]))[0]
    burned, forest = msclip.embed_text(["burned area", "dense forest"])
    assert float(v @ burned) > float(v @ forest)
