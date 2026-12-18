"""Server pieces for Consequences and Imagery. No network: providers are replaced."""
import json
from datetime import datetime, timezone, timedelta
import pytest


def hourly(start, hours, speed=18, direction=270):
    times = [(start + timedelta(hours=h)).strftime('%Y-%m-%dT%H:00') for h in range(hours)]
    return dict(hourly=dict(time=times, wind_speed_10m=[speed + h for h in range(hours)],
                            wind_direction_10m=[direction] * hours))


def test_wind_returns_hours_from_now(monkeypatch):
    import operations
    start = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0) - timedelta(hours=3)
    seen = []
    monkeypatch.setattr(operations, 'public', lambda url, live=False: seen.append(url) or hourly(start, 30))
    out = operations.wind(40.33, -7.55, 1)
    assert 'wind_speed_10m' in seen[0] and 'wind_speed_unit=kmh' in seen[0]
    assert len(out['hours']) == 9, 'current hour plus 8 ahead'
    assert out['hours'][0]['t'] == 0 and out['hours'][0]['speed'] == 21 and out['hours'][0]['from'] == 270
    assert out['source'] == 'Open-Meteo'


def test_wind_route(monkeypatch):
    import operations
    start = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    monkeypatch.setattr(operations, 'public', lambda url, live=False: hourly(start, 12))
    assert operations.operation('/api/ops/wind/40.33,-7.55')['hours'][0]['t'] == 0


def test_wind_rejects_gaps(monkeypatch):
    import operations
    start = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    bad = hourly(start, 12)
    bad['hourly']['wind_speed_10m'][0] = None
    monkeypatch.setattr(operations, 'public', lambda url, live=False: bad)
    with pytest.raises(ValueError):
        operations.wind(40.1, -7.2, 2)


def test_gibs_url_and_limits():
    import imagery
    today = datetime.now(timezone.utc).date()
    day = (today - timedelta(days=1)).isoformat()
    url = imagery.gibs_url('noaa21', day, 8, 97, 120)
    assert url == ('https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA21_CorrectedReflectance_TrueColor'
                   f'/default/{day}/GoogleMapsCompatible_Level9/8/97/120.jpg')
    assert 'VIIRS_NOAA20_CorrectedReflectance_TrueColor' in imagery.gibs_url('noaa20', day, 8, 97, 120)
    assert 'MODIS_Aqua_CorrectedReflectance_TrueColor' in imagery.gibs_url('aqua', day, 8, 97, 120)
    for args in [('unknown', day, 8, 1, 1), ('noaa21', (today + timedelta(days=1)).isoformat(), 8, 1, 1),
                 ('noaa21', (today - timedelta(days=400)).isoformat(), 8, 1, 1), ('noaa21', day, 12, 1, 1),
                 ('noaa21', day, 8, 999, 1), ('noaa21', 'yesterday', 8, 1, 1), ('noaa21', day, 2, 0, 0)]:
        with pytest.raises(ValueError):
            imagery.gibs_url(*args)


def test_ended_satellites_say_so():
    # Suomi NPP data stopped on 1 November 2026 and Terra's observations on 1 December 2026.
    import imagery
    for key, after, name in [('viirs', '2026-11-02', 'Suomi NPP'), ('modis', '2026-12-02', 'Terra')]:
        if datetime.fromisoformat(after).date() < datetime.now(timezone.utc).date() - timedelta(days=60):
            continue
        with pytest.raises(imagery.Ended) as e:
            imagery.gibs_url(key, after, 8, 97, 120)
        assert name in str(e.value) and '2026' in str(e.value)
    assert 'viirs' not in imagery.CHOICES and 'modis' not in imagery.CHOICES
    assert list(imagery.CHOICES) == ['noaa21', 'noaa20', 'aqua', 'swir', 'snow']


@pytest.fixture
def server(monkeypatch):
    import threading, serve
    from http.server import ThreadingHTTPServer
    httpd = ThreadingHTTPServer(('127.0.0.1', 0), serve.App)
    httpd.core = False
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield f'http://127.0.0.1:{httpd.server_address[1]}'
    httpd.shutdown()


def test_imagery_routes(server, monkeypatch):
    import imagery
    from urllib.request import urlopen as get, Request
    from urllib.error import HTTPError
    monkeypatch.setattr(imagery, 'tile', lambda *a: b'\xff\xd8\xff' + repr(a).encode())
    day = (datetime.now(timezone.utc).date() - timedelta(days=1)).isoformat()
    with get(f'{server}/api/imagery/noaa21/{day}/8/97/120') as r:
        assert r.headers['Content-Type'] == 'image/jpeg' and b"'noaa21'" in r.read()
    with pytest.raises(HTTPError) as e:
        get(f'{server}/api/imagery/../{day}/8/97/120')
    assert e.value.code in (404, 502)
    # every failure says why, as JSON the page can show
    with pytest.raises(HTTPError) as e:
        get(f'{server}/api/imagery/viirs/{day}/8/97/120')
    assert e.value.code == 410 and 'Suomi NPP' in json.loads(e.value.read())['error']
    def missing(*a):
        raise HTTPError('https://gibs', 404, 'Not Found', {}, None)
    monkeypatch.setattr(imagery, 'tile', missing)
    with pytest.raises(HTTPError) as e:
        get(f'{server}/api/imagery/noaa20/{day}/8/97/121')
    assert e.value.code == 404 and 'no image' in json.loads(e.value.read())['error']
    def offline(*a):
        raise OSError('timed out')
    monkeypatch.setattr(imagery, 'tile', offline)
    with pytest.raises(HTTPError) as e:
        get(f'{server}/api/imagery/aqua/{day}/8/97/122')
    assert e.value.code == 502 and 'NASA GIBS' in json.loads(e.value.read())['error']

@pytest.mark.parametrize('payload', [b'{}', b'not an image', b'{"image":"data:image/png;base64,AAAA"}'])
def test_image_post_endpoint_removed(server, payload,monkeypatch):
    from urllib.request import urlopen, Request
    from urllib.error import HTTPError
    monkeypatch.setenv('VIGIA_ENABLE_IMAGE_READING','1')
    with pytest.raises(HTTPError) as e:
        urlopen(Request(f'{server}/api/perceive', data=payload, method='POST'))
    assert e.value.code == 404
