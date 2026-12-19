"""App files are compressed and revalidated; a static copy can call the API from an allowed origin."""
import gzip
import threading
from contextlib import contextmanager
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import pytest
import serve


@contextmanager
def running(allowed=()):
    old = set(serve.ALLOWED_ORIGINS)
    serve.ALLOWED_ORIGINS.clear()
    serve.ALLOWED_ORIGINS.update(allowed)
    with serve.ThreadingHTTPServer(("127.0.0.1", 0), serve.App) as server:
        server.core = False
        t = threading.Thread(target=server.serve_forever, daemon=True)
        t.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}"
        finally:
            server.shutdown()
            t.join()
            serve.ALLOWED_ORIGINS.clear()
            serve.ALLOWED_ORIGINS.update(old)


def get(url, headers=None, method="GET"):
    try:
        with urlopen(Request(url, headers=headers or {}, method=method), timeout=10) as r:
            return r.status, dict(r.headers), r.read()
    except HTTPError as e:
        return e.code, dict(e.headers), e.read()


def test_app_files_are_gzipped_and_revalidate():
    with running() as base:
        status, h, body = get(base + "/monitor.js", {"Accept-Encoding": "gzip"})
        assert status == 200 and h["Content-Encoding"] == "gzip" and h["Cache-Control"] == "no-cache"
        assert gzip.decompress(body) == (serve.BASE / "monitor.js").read_bytes()
        # Chrome ignores ETags on HTTP/1.0 responses, so Last-Modified must work on its own.
        status, _, body = get(base + "/monitor.js", {"If-Modified-Since": h["Last-Modified"]})
        assert status == 304 and body == b""
        assert get(base + "/monitor.js", {"If-None-Match": h["ETag"]})[0] == 304
        status, h, body = get(base + "/monitor.js")
        assert "Content-Encoding" not in h and body == (serve.BASE / "monitor.js").read_bytes()


def test_cors_only_for_allowed_static_origin():
    good, bad = "https://static.example", "https://other.example"
    with running({good}) as base:
        _, h, _ = get(base + "/api/extremes", {"Origin": good})
        assert h.get("Access-Control-Allow-Origin") == good
        _, h, _ = get(base + "/api/extremes", {"Origin": bad})
        assert "Access-Control-Allow-Origin" not in h
        _, h, _ = get(base + "/monitor.js", {"Origin": good})
        assert "Access-Control-Allow-Origin" not in h
        assert get(base + "/api/room", {"Origin": good}, "OPTIONS")[0] == 204
        assert get(base + "/api/room", {"Origin": bad}, "OPTIONS")[0] == 403


def test_static_build_points_at_the_api(tmp_path):
    import build_static
    files = build_static.build("https://vigia.example", tmp_path / "site")
    html = (tmp_path / "site" / "index.html").read_text(encoding="utf-8")
    assert '<meta name="vigia-api" content="https://vigia.example">' in html
    assert 'src="engine.js"' not in html
    names = {p.name for p in files}
    assert {"monitor.js", "data.json", "earth-day.jpg"} <= names and "Vigia.zip" not in names
    with pytest.raises(SystemExit):
        build_static.build("http://insecure.example", tmp_path / "x")
