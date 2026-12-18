"""Approximate land inclusion for country queries, never a jurisdiction determination.
Boundaries from Natural Earth admin-0 countries 1:50m, public domain.
"""
from functools import lru_cache
import json
from pathlib import Path


@lru_cache(maxsize=1)
def _load():
    return json.loads(Path(__file__).with_name('boundaries.json').read_text())


def _inside(x, y, ring):
    hit = False
    a, b = ring[-1]
    for c, d in ring:
        if (d > y) != (b > y) and x < (a-c)*(y-d)/(b-d)+c:
            hit = not hit
        a, b = c, d
    return hit


def contains(code, lon, lat):
    for (w, s, e, n), rings in _load().get(code, ()):
        if w <= lon <= e and s <= lat <= n and _inside(lon,lat,rings[0]):
            if not any(_inside(lon,lat,hole) for hole in rings[1:]):
                return True
    return False
