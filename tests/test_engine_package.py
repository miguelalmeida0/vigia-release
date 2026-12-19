import pytest
"""The release ships the engine's code but never its weights, imagery or indexes.
Run python3 package_release.py first (as for test_portable_build_includes_globe)."""
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent.parent
pytestmark = pytest.mark.usefixtures("release_build")


def test_zip_ships_the_engine_without_weights_or_data():
    names = set(ZipFile(ROOT / "Vigia.zip").namelist())
    for f in ["engine.js", "engine/server.py", "engine/planner.py", "engine/gazetteer.py", "engine/records.py", "engine/imagery.py",
              "engine/chips.py", "engine/change.py", "engine/encoders.py", "engine/models.py", "engine/concepts.json",
              "engine/requirements.txt", "engine/fetch_models.py", "engine/__init__.py", "tests/engine_tests/test_planner.py",
              "tests/engine_tests/s2fixture.py", "tests/test_engine_ui.py"]:
        assert "Vigia/" + f in names, f
    assert not [n for n in names if n.startswith("Vigia/engine/data/") or n.endswith((".pt", ".npy", ".safetensors"))]


def test_single_file_build_carries_the_engine_client():
    html = (ROOT / "Vigia.html").read_text(encoding="utf-8")
    assert "window.VigiaEngine" in html and 'src="engine.js"' not in html
