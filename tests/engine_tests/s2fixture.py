"""A small synthetic Sentinel-2 L2A tile written as GeoTIFFs, one file per band like the real assets."""
import numpy as np
import rasterio
from rasterio.transform import from_origin
from engine.encoders import BANDS, HashImage

X0, Y0, PX = 480000, 4290000, 448  # UTM 29N near Lisbon; 448 px at 10 m = 4.48 km = 2 x 2 chips
RES = {"B01": 60, "B09": 60, "B05": 20, "B06": 20, "B07": 20, "B8A": 20, "B11": 20, "B12": 20, "SCL": 20}


def paint(chip_patterns=None, cloudy=None):
    """Reflectance per band and chip: a dull base, a band pattern in chosen chips, cloud (SCL 9) in others."""
    refl = np.full((len(BANDS), PX, PX), 0.08, np.float32)
    scl = np.full((PX, PX), 4, np.uint8)
    for (r, c), pattern in (chip_patterns or {}).items():
        refl[:, r * 224:(r + 1) * 224, c * 224:(c + 1) * 224] = np.asarray(pattern, np.float32)[:, None, None]
    refl += np.linspace(0, 0.1, PX, dtype=np.float32)[None, None, :]  # texture, the same in every band
    for (r, c), frac in (cloudy or {}).items():
        rows = int(round(224 * frac))
        scl[r * 224:r * 224 + rows, c * 224:(c + 1) * 224] = 9
    return refl, scl


def write_tile(folder, refl, scl, offset=1000):
    hrefs = {}
    for i, band in enumerate(BANDS + ["SCL"]):
        res = RES.get(band, 10)
        n = -(-PX * 10 // res)
        step = res // 10
        if band == "SCL":
            data = scl[::step, ::step][:n, :n]
        else:
            src = refl[i][::step, ::step][:n, :n] if step > 1 else refl[i]
            data = np.round(src * 10000 + offset).astype(np.uint16)
        path = folder / f"{band}.tif"
        with rasterio.open(path, "w", driver="GTiff", width=n, height=n, count=1, dtype=data.dtype, crs="EPSG:32629",
                           transform=from_origin(X0, Y0, res, res)) as dst:
            dst.write(data, 1)
        hrefs[band] = str(path)
    return {"id": "S2T_TEST", "date": "2026-12-10T11:20:00+00:00", "cloud": 3.0, "offset": -offset, "hrefs": hrefs}


def tile_lonlat_bbox():
    from rasterio.warp import transform_bounds
    return transform_bounds("EPSG:32629", "EPSG:4326", X0, Y0 - PX * 10, X0 + PX * 10, Y0)


SIG = HashImage().signature
