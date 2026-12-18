"""Read-only satellite tile proxy for fixed NASA GIBS layers."""
import re
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
from urllib.request import Request, urlopen

GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/'
# key: (GIBS identifier, tile matrix set, max level, extension)
LAYERS = {
    'noaa21': ('VIIRS_NOAA21_CorrectedReflectance_TrueColor', 'GoogleMapsCompatible_Level9', 9, 'jpg'),
    'noaa20': ('VIIRS_NOAA20_CorrectedReflectance_TrueColor', 'GoogleMapsCompatible_Level9', 9, 'jpg'),
    'aqua': ('MODIS_Aqua_CorrectedReflectance_TrueColor', 'GoogleMapsCompatible_Level9', 9, 'jpg'),
    'swir': ('VIIRS_NOAA21_CorrectedReflectance_BandsM11-I2-I1', 'GoogleMapsCompatible_Level9', 9, 'jpg'),
    'snow': ('VIIRS_NOAA21_CorrectedReflectance_BandsM3-I3-M11', 'GoogleMapsCompatible_Level9', 9, 'jpg'),
    # archive only, for saved views: these satellites no longer observe
    'viirs': ('VIIRS_SNPP_CorrectedReflectance_TrueColor', 'GoogleMapsCompatible_Level9', 9, 'jpg'),
    'modis': ('MODIS_Terra_CorrectedReflectance_TrueColor', 'GoogleMapsCompatible_Level9', 9, 'jpg'),
}
# the layers offered in the viewer, in order
CHOICES = {'noaa21': 'VIIRS NOAA-21 true colour', 'noaa20': 'VIIRS NOAA-20 true colour', 'aqua': 'MODIS Aqua true colour',
           'swir': 'NOAA-21 · vegetation', 'snow': 'NOAA-21 · snow and ice'}
# first day with no imagery, and why (NOAA ended Suomi NPP data on 1 Nov 2026 at 13:00 UTC; Terra stopped observing on 1 Dec 2026)
ENDED = {
    'viirs': (date(2026, 11, 2), 'Suomi NPP stopped sending data on 1 November 2026'),
    'modis': (date(2026, 12, 1), 'Terra stopped observing on 1 December 2026'),
}


class Ended(ValueError):
    """The satellite behind a layer no longer observes on that date."""


def gibs_url(layer, day, z, y, x):
    if layer not in LAYERS:
        raise ValueError('Unknown layer')
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', str(day)):
        raise ValueError('Bad date')
    d = date.fromisoformat(day)
    today = datetime.now(timezone.utc).date()
    if not today - timedelta(days=60) <= d <= today:
        raise ValueError('Date out of range')
    if layer in ENDED and d >= ENDED[layer][0]:
        raise Ended(ENDED[layer][1] + '. Use VIIRS NOAA-21, NOAA-20 or MODIS Aqua.')
    name, matrix, top, ext = LAYERS[layer]
    if not (3 <= z <= top and 0 <= x < 2 ** z and 0 <= y < 2 ** z):
        raise ValueError('Tile out of range')
    return f'{GIBS}{name}/default/{day}/{matrix}/{z}/{y}/{x}.{ext}'


def tile(layer, day, z, y, x):
    url = gibs_url(layer, day, z, y, x)
    now = datetime.now(timezone.utc)
    slot = int(now.timestamp()) // 300 if day >= (now.date()-timedelta(days=1)).isoformat() else 0
    return _load(url, slot)


@lru_cache(maxsize=256)
def _load(url, slot):
    with urlopen(Request(url, headers={'User-Agent': 'Vigia/1.0 (satellite viewer)'}), timeout=12) as r:
        raw = r.read(2_000_000)
    if not (raw.startswith(b'\xff\xd8') or raw.startswith(b'\x89PNG')):
        raise ValueError('Not an image')
    return raw
