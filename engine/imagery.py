"""Sentinel-2 L2A from the Planetary Computer: find scenes, read a window of the 12 bands on one 10 m grid.

Scenes are plain dicts, so a local GeoTIFF per band works the same as a signed cloud href.
"""
import os
from concurrent.futures import ThreadPoolExecutor
import math
import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.warp import transform_bounds
from engine.encoders import BANDS

STAC = "https://planetarycomputer.microsoft.com/api/stac/v1"
COLLECTION = "sentinel-2-l2a"
VALID_SCL = (4, 5, 6, 7, 11)  # vegetation, bare soil, water, unclassified, snow
GDAL = {"GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "GDAL_HTTP_MERGE_CONSECUTIVE_RANGES": "YES", "GDAL_HTTP_MULTIPLEX": "YES",
        "VSI_CACHE": "TRUE", "GDAL_HTTP_MAX_RETRY": "3", "GDAL_HTTP_RETRY_DELAY": "1"}


def window(lon, lat, km):
    """A lon/lat box, km on a side, centred on a point."""
    dlat = km / 2 / 111.32
    dlon = km / 2 / (111.32 * max(0.05, math.cos(math.radians(lat))))
    return (lon - dlon, lat - dlat, lon + dlon, lat + dlat)


def _client():
    import planetary_computer
    import pystac_client
    return pystac_client.Client.open(STAC, modifier=planetary_computer.sign_inplace)


# Independent public Sentinel-2 L2A archive. Use one catalogue per search so
# scenes and metadata never silently change provider between acquisition dates.
def earth_search(bbox, start, end, max_cloud, limit):
    import json
    from urllib.parse import urlencode, urlsplit
    from urllib.request import Request, urlopen
    keys = ['coastal','blue','green','red','rededge1','rededge2','rededge3',
            'nir','nir08','nir09','swir16','swir22','scl']
    params = dict(collections="sentinel-2-l2a", bbox=",".join(map(str,bbox)),
                  datetime=f"{start}T00:00:00Z/{end}T23:59:59Z", limit=min(100,limit),
                  query=json.dumps({"eo:cloud_cover":{"lt":max_cloud}}))
    url = "https://earth-search.aws.element84.com/v1/search?" + urlencode(params)
    with urlopen(Request(url, headers={"User-Agent":"Vigia/1.0 (satellite viewer)"}), timeout=18) as res:
        data = json.loads(res.read(8000000))
    scenes = []
    for it in data['features']:
        p, assets = it["properties"], it["assets"]
        if any(k not in assets for k in keys) or p.get("eo:cloud_cover", 100) >= max_cloud:
            continue
        hrefs = {b: assets[k]["href"] for b,k in zip(BANDS + ["SCL"],keys)}
        if not all(urlsplit(url).scheme == "https" and urlsplit(url).hostname in
                   ("sentinel-cogs.s3.us-west-2.amazonaws.com","sentinel-cogs.s3.amazonaws.com") for url in hrefs.values()):
            continue
        offset = -1000 if float(p.get("s2:processing_baseline") or 0) >= 4 and not p.get("earthsearch:boa_offset_applied") else 0
        scenes.append(dict(id=it["id"], date=p["datetime"], cloud=float(p["eo:cloud_cover"]),
                           offset=offset, tile=p.get("grid:code","").removeprefix("MGRS-"),
                           bbox=it["bbox"], hrefs=hrefs, provider="Earth Search"))
    if data["features"] and not scenes:
        raise ValueError("No compatible Sentinel-2 bands in this catalogue")
    # Multiple processing baselines of the same acquisition often disagree
    # on the SCL mask. Retain the original L2A product (sequence 0) per
    # platform, tile and pass before comparing independent observations.
    unique = {}
    for scene in sorted(scenes, key=lambda s: int(s["id"].split("_")[-2])):
        key = (scene["id"].split("_")[0], scene["tile"], scene["date"][:19])
        unique.setdefault(key,scene)
    return sorted(unique.values(), key=lambda s: (s["cloud"],s["date"]))

def search(bbox, start, end, max_cloud=60, client=None, limit=40):
    if client is not None:
        return planetary_search(bbox,start,end,max_cloud,client,limit)
    if os.environ.get("VIGIA_STAC") != "earth-search":
        try:
            scenes = planetary_search(bbox,start,end,max_cloud,client,limit)
            if scenes:
                # A working STAC server does not guarantee access to its asset store.
                from urllib.request import Request, urlopen
                req = Request(scenes[0]["hrefs"]["B02"], headers={"Range":"bytes=0-63"})
                with urlopen(req, timeout=6) as res:
                    if res.status == 206 and res.read(2) in (b'II',b'MM'):
                        return scenes
        except Exception:
            pass
    return earth_search(bbox, start, end, max_cloud, limit)


def planetary_search(bbox, start, end, max_cloud=60, client=None, limit=40):
    """Scenes over a lon/lat box between two dates, clearest first."""
    client = client or _client()
    found = client.search(collections=[COLLECTION], bbox=list(bbox), datetime=f"{start}/{end}",
                          query={"eo:cloud_cover": {"lt": max_cloud}}, max_items=limit)
    scenes = []
    for it in found.items():
        p = it.properties
        try:
            baseline = float(p.get("s2:processing_baseline") or 0)
        except ValueError:
            baseline = 0
        hrefs = {b: it.assets[b].href for b in BANDS + ["SCL"] if b in it.assets}
        if len(hrefs) < len(BANDS) + 1:
            continue
        scenes.append({"id": it.id, "date": it.datetime.isoformat() if it.datetime else p.get("datetime"),
                       "cloud": float(p.get("eo:cloud_cover") or 0), "offset": -1000 if baseline >= 4 else 0,
                       "tile": p.get("s2:mgrs_tile"), "bbox": list(it.bbox or []), "hrefs": hrefs})
    scenes.sort(key=lambda s: (s["cloud"], s["date"] or ""))
    return scenes


def _env():
    env = dict(GDAL)
    ca = os.environ.get("CURL_CA_BUNDLE") or os.environ.get("REQUESTS_CA_BUNDLE") or os.environ.get("SSL_CERT_FILE")
    if ca:
        env["CURL_CA_BUNDLE"] = ca
    return env


def read(scene, bbox, max_px=2240, *, bands=None):
    """12 bands of surface reflectance (float32, 12×H×W) and the scene classification (uint8, H×W) on the
    10 m grid of the requested location, for a lon/lat box clipped to max_px on a side around its centre. Returns
    (bands, scl, transform, crs)."""
    keys = BANDS if bands is None else list(bands)
    from rasterio.vrt import WarpedVRT
    from rasterio.transform import from_origin
    from rasterio.warp import transform

    # A pass may come from either UTM tile at a zone boundary. Grid keys
    # must depend on the requested location alone, including at a tile edge.
    lon, lat = (bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2
    zone = min(60, max(1, math.floor((lon + 180) / 6) + 1))
    crs = rasterio.crs.CRS.from_epsg((32600 if lat >= 0 else 32700) + zone)
    (cx,), (cy,) = transform("EPSG:4326", crs, [lon], [lat])
    x0, y0, x1, y1 = transform_bounds("EPSG:4326", crs, *bbox)
    side = min(max_px, round(max(x1-x0, y1-y0)/10))
    # A lon/lat round trip adds a pixel or two to some square requests.
    # Avoid an almost entirely duplicate last row and column in that case.
    w = h = side - side % 224 if side >= 224 and side % 224 <= 2 else side
    out_t = from_origin(round(cx/10 - w/2)*10, round(cy/10 + h/2)*10, 10, 10)
    with rasterio.Env(**_env()):
        def one(band):
            # Masks keep discrete class values. Blank scene edges have no
            # valid pixels and are rejected by the same 80% quality gate.
            rs = Resampling.nearest if band == "SCL" else Resampling.bilinear
            with rasterio.Env(**_env(), GDAL_HTTP_TIMEOUT="12", GDAL_HTTP_CONNECTTIMEOUT="5"), rasterio.open(scene["hrefs"][band]) as src:
                with WarpedVRT(src, crs=crs, transform=out_t, width=w, height=h,
                               resampling=rs, src_nodata=0, nodata=0) as vrt:
                    return vrt.read(1)

        with ThreadPoolExecutor(4) as pool:
            raw = dict(zip(keys + ["SCL"], pool.map(one, keys + ["SCL"])))
    scl = raw["SCL"].astype(np.uint8)
    bands = np.empty((len(keys), h, w), np.float32)
    off = float(scene.get("offset") or 0)
    for i, b in enumerate(keys):
        dn = raw[b].astype(np.float32)
        bands[i] = np.clip((dn + off) / 10000.0, 0, 1.5)
        bands[i][dn == 0] = 0
    return bands, scl, out_t, crs
