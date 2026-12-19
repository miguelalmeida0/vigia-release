import importlib.util, json, threading
from http.server import ThreadingHTTPServer
from urllib.request import Request, urlopen
import pytest

# The imagery engine needs rasterio (engine/requirements.txt). Without it, skip the
# imagery tests by name instead of aborting the whole run at collection.
HAS_RASTERIO = importlib.util.find_spec("rasterio") is not None
collect_ignore = [] if HAS_RASTERIO else ["test_change.py", "test_chip_routes.py", "test_imagery.py"]


@pytest.fixture
def engine(tmp_path):
    """A running engine with deterministic stand-in encoders."""
    pytest.importorskip("rasterio", reason="engine imagery needs rasterio: pip install -r engine/requirements.txt")
    from engine import encoders, server
    from datetime import datetime, timezone
    app = server.make_app(encoders.HashText(), encoders.HashImage(), tmp_path,
                          clock=lambda: datetime(2026, 12, 17, 15, 30, tzinfo=timezone.utc))
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), app)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{httpd.server_address[1]}"

    def call(path, body=None):
        data = None if body is None else json.dumps(body).encode()
        req = Request(base + path, data=data, method="POST" if data else "GET",
                      headers={"Content-Type": "application/json"})
        with urlopen(req, timeout=10) as r:
            raw = r.read()
            return json.loads(raw) if r.headers.get("Content-Type", "").startswith("application/json") else raw
    call.base = base
    call.app = app
    yield call
    httpd.shutdown()


def pytest_configure(config):
    config.addinivalue_line("markers", "models: needs the real model weights (multilingual-e5-small, Llama3-MS-CLIP)")
    config.addinivalue_line("markers", "live: needs the Planetary Computer and the data hosts")
