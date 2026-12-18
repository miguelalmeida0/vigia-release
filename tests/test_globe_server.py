"""Server proxies for the globe: satellite orbits and the 850 hPa wind grid."""
import io, json, math
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit, parse_qs
import pytest
import serve
from live_fixtures import tle_text

NOW = datetime(2026, 12, 17, 14, 20, tzinfo=timezone.utc)


class Reply(io.BytesIO):
    headers = {}
    def __enter__(self): return self
    def __exit__(self, *a): return False


def fake_celestrak(fail=()):
    lines = tle_text(NOW).strip().split("\n")
    by_cat = {int(lines[i + 1][2:7]): "\n".join(lines[i:i + 3]) + "\n" for i in range(0, len(lines), 3)}
    calls = []
    def opener(req, timeout=10):
        url = req.full_url if hasattr(req, "full_url") else req
        cat = int(parse_qs(urlsplit(url).query)["CATNR"][0])
        calls.append(cat)
        if cat in fail:
            raise OSError("down")
        return Reply(by_cat[cat].encode())
    return opener, calls


@pytest.fixture(autouse=True)
def clear_caches():
    serve.CACHE.clear()
    yield
    serve.CACHE.clear()


def test_orbits_parse_every_fire_satellite(monkeypatch):
    opener, calls = fake_celestrak()
    monkeypatch.setattr(serve, "urlopen", opener)
    out = serve.orbits(NOW)
    assert sorted(calls) == sorted(serve.SATELLITES)
    assert [s["catnr"] for s in out["satellites"]] == serve.SATELLITES
    assert all(s["line1"].startswith("1 ") and s["line2"].startswith("2 ") for s in out["satellites"])
    assert out["satellites"][0]["name"] == "NOAA 20 (JPSS-1)"
    assert out["missing"] == [] and out["source"] == "CelesTrak"
    assert serve.SATELLITES == [43013, 54234, 27424]  # Suomi NPP (37849) and Terra (25994) no longer observe


def test_orbits_partial_failure_lists_missing(monkeypatch):
    opener, _ = fake_celestrak(fail={27424})
    monkeypatch.setattr(serve, "urlopen", opener)
    out = serve.orbits(NOW)
    assert out["missing"] == [27424]
    assert len(out["satellites"]) == len(serve.SATELLITES) - 1


def test_orbits_total_failure_raises(monkeypatch):
    opener, _ = fake_celestrak(fail=set(serve.SATELLITES))
    monkeypatch.setattr(serve, "urlopen", opener)
    with pytest.raises(ValueError):
        serve.orbits(NOW)


def test_orbits_cached_for_six_hours(monkeypatch):
    opener, calls = fake_celestrak()
    monkeypatch.setattr(serve, "urlopen", opener)
    a = serve.orbits(NOW)
    b = serve.orbits(NOW + timedelta(hours=5))
    assert a is b and len(calls) == len(serve.SATELLITES)
    serve.orbits(NOW + timedelta(hours=6, minutes=1))
    assert len(calls) == 2 * len(serve.SATELLITES)


def fake_meteo(direction=270.0, speed=10.0):
    calls = []
    def opener(req, timeout=10):
        url = req.full_url if hasattr(req, "full_url") else req
        q = parse_qs(urlsplit(url).query)
        lats = q["latitude"][0].split(",")
        calls.append(len(lats))
        assert q["hourly"][0] == "wind_speed_850hPa,wind_direction_850hPa"
        assert q["wind_speed_unit"][0] == "ms"
        t0 = datetime(2026, 12, 16, tzinfo=timezone.utc)
        times = [(t0 + timedelta(hours=h)).strftime("%Y-%m-%dT%H:%M") for h in range(72)]
        one = dict(hourly=dict(time=times, wind_speed_850hPa=[speed] * 72, wind_direction_850hPa=[direction] * 72))
        body = [one] * len(lats) if len(lats) > 1 else one
        return Reply(json.dumps(body).encode())
    return opener, calls


def test_wind_grid_shape_and_batches(monkeypatch):
    opener, calls = fake_meteo()
    monkeypatch.setattr(serve, "urlopen", opener)
    out = serve.wind(NOW)
    g = out["grid"]
    assert g == dict(lat0=33, lon0=-27, step=3, nlat=14, nlon=25)
    assert max(calls) <= 100 and sum(calls) == 14 * 25
    assert len(out["times"]) == 25 and out["times"][12] == "2026-12-17T14:00"
    assert len(out["u"]) == 25 and len(out["u"][0]) == 14 * 25
    assert out["level"] == "850 hPa" and out["source"] == "Open-Meteo"


@pytest.mark.parametrize("direction,u,v", [(270, 10.0, 0.0), (0, 0.0, -10.0), (90, -10.0, 0.0), (180, 0.0, 10.0)])
def test_wind_direction_converts_to_u_v(monkeypatch, direction, u, v):
    opener, _ = fake_meteo(direction=direction)
    monkeypatch.setattr(serve, "urlopen", opener)
    out = serve.wind(NOW)
    assert out["u"][0][0] == pytest.approx(u, abs=0.05)
    assert out["v"][0][0] == pytest.approx(v, abs=0.05)


def test_wind_cached_for_one_hour(monkeypatch):
    opener, calls = fake_meteo()
    monkeypatch.setattr(serve, "urlopen", opener)
    a = serve.wind(NOW)
    assert serve.wind(NOW + timedelta(minutes=50)) is a
    n = len(calls)
    serve.wind(NOW + timedelta(minutes=61))
    assert len(calls) == 2 * n


def test_static_globe_assets_are_served():
    for name in ["globe.js", "orbits.js", "smoke.js", "quakes.js", "satellite.min.js",
                 "earth-day.jpg", "earth-night.jpg", "earth-relief.png"]:
        assert "/" + name in serve.FILES, name
    assert serve.TYPES[".jpg"] == "image/jpeg" and serve.TYPES[".png"] == "image/png"


def test_server_says_where_it_is_running():
    # a silent terminal looks frozen: the server prints its address and how to stop it
    import subprocess, sys
    p = subprocess.Popen([sys.executable, "serve.py", "--port", "3917"], cwd=serve.__file__.rsplit("/", 1)[0],
                         stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        line = p.stdout.readline()
        assert "http://127.0.0.1:3917" in line and "Ctrl+C" in line, line
    finally:
        p.kill()


@pytest.mark.parametrize("partial", [False, True])
def test_orbit_restart_does_not_extend_validity(tmp_path, monkeypatch, partial):
    monkeypatch.setattr(serve, "GLOBE_CACHE", tmp_path)
    opener, calls = fake_celestrak(fail=[27424] if partial else [])
    monkeypatch.setattr(serve, "urlopen", opener)
    (tmp_path / "orbits.json").write_text("truncated")
    original = serve.orbits(NOW)
    serve.CACHE.clear()
    expiry = timedelta(minutes=15) if partial else timedelta(hours=6)
    assert serve.orbits(NOW + expiry - timedelta(seconds=1)) == original
    assert len(calls) == 3
    serve.CACHE.clear()
    monkeypatch.setattr(serve, "urlopen", fake_celestrak(fail=serve.SATELLITES)[0])
    with pytest.raises(ValueError):
        serve.orbits(NOW + expiry)



@pytest.mark.parametrize('restart', [False, True])
def test_one_hour_wind_rolls_over_at_utc_boundary(monkeypatch, tmp_path, restart):
    monkeypatch.setattr(serve, 'GLOBE_CACHE', tmp_path)
    monkeypatch.setattr(serve.europe, 'forecast_allowed', lambda: False)
    monkeypatch.setattr(serve.europe, 'record_failure', lambda exc: None)
    calls = []

    def forecast(points, hour):
        calls.append(hour)
        stamp = datetime.fromtimestamp(hour * 3600, timezone.utc).strftime('%Y-%m-%dT%H:00')
        entry = dict(wind_speed_850hPa=[18], wind_direction_850hPa=[270])
        return dict(source='NOAA GFS', times=[stamp], grid=[entry] * len(points))

    monkeypatch.setattr(serve.gfs, 'forward', forecast)
    start = NOW.replace(minute=58)
    first = serve.wind(start)
    assert serve.wind(start + timedelta(minutes=1)) == first
    if restart:
        serve.CACHE.clear()
    fresh = serve.wind(start + timedelta(minutes=2))
    assert fresh['times'] == ['2026-12-17T15:00']
    assert len(calls) == 2 and calls[1] == calls[0] + 1
