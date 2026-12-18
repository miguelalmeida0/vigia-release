"""Chips: 224 × 224 px squares (2.24 km at 10 m) cut from a window, embedded, searched by text and previewed."""
import io, json, re, threading
from datetime import datetime, timezone
from pathlib import Path
import numpy as np
from PIL import Image
from rasterio.warp import transform_bounds
from engine.imagery import VALID_SCL
from engine.planner import km_between

SIZE = 224
CLEAR = 0.8  # a chip counts only if at least 80 % of its pixels are valid ground, water or snow


class Chip:
    __slots__ = ("cell", "offset", "bbox", "lon", "lat", "valid_frac", "array", "scl")

    @property
    def clear(self):
        return self.valid_frac >= CLEAR


def _starts(n, size):
    if n < size:
        return []
    s = list(range(0, n - size + 1, size))
    if s[-1] + size < n:
        s.append(n - size)  # the last row or column overlaps so the window is covered without gaps
    return s


def cut(bands, scl, transform, crs, size=SIZE):
    """Tile a window into chips. Each chip knows its grid cell (CRS and top-left metres, stable across dates),
    its lon/lat box and centre, and its share of valid pixels."""
    out = []
    epsg = str(crs).split(":")[-1]
    for r in _starts(bands.shape[1], size):
        for k in _starts(bands.shape[2], size):
            c = Chip()
            t = transform
            x0, y0 = t.c + k * t.a + r * t.b, t.f + k * t.d + r * t.e
            x1, y1 = t.c + (k + size) * t.a + (r + size) * t.b, t.f + (k + size) * t.d + (r + size) * t.e
            c.cell = f"{epsg}_{int(round(x0))}_{int(round(y0))}"
            c.offset = (r, k)
            w, s, e, n = transform_bounds(crs, "EPSG:4326", min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1))
            c.bbox = (round(w, 5), round(s, 5), round(e, 5), round(n, 5))
            c.lon, c.lat = round((w + e) / 2, 5), round((s + n) / 2, 5)
            c.scl = scl[r:r + size, k:k + size]
            c.valid_frac = float(np.isin(c.scl, VALID_SCL).mean())
            c.array = bands[:, r:r + size, k:k + size]
            out.append(c)
    return out


def _ratio(a, b):
    return float(np.nanmean((a - b) / np.maximum(a + b, 1e-6)))


def indices(chip):
    """Mean spectral indices over the chip's valid pixels: vegetation, water, burn."""
    x, ok = chip.array, np.isin(chip.scl, VALID_SCL)
    if not ok.any():
        ok = np.ones(chip.scl.shape, bool)
    b03, b04, b08, b12 = x[2][ok], x[3][ok], x[7][ok], x[11][ok]
    return {"ndvi": round(_ratio(b08, b04), 3), "ndwi": round(_ratio(b03, b08), 3), "nbr": round(_ratio(b08, b12), 3),
            "bright": round(float(np.mean([b04, b03, x[1][ok]])), 4)}


def true_colour(array):
    rgb = np.stack([array[3], array[2], array[1]], -1)
    lo, hi = np.percentile(rgb, 2), np.percentile(rgb, 98)
    return (np.clip((rgb - lo) / max(hi - lo, 1e-6), 0, 1) * 255).astype(np.uint8)


def _when(s):
    if not s:
        return None
    d = datetime.fromisoformat(str(s).replace("Z", "+00:00"))
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


class ChipIndex:
    """Embeddings of clear chips with where and when they were seen, persisted under store/."""

    def __init__(self, image_encoder, store=None):
        self.enc, self.store = image_encoder, Path(store) if store else None
        self.meta, self.vec, self.lock = [], np.zeros((0, 0), np.float32), threading.Lock()
        self.png = {}
        self._text = {}
        if self.store and (self.store / "chips.json").exists() and (self.store / "chips.npy").exists():
            saved = json.loads((self.store / "chips.json").read_text())
            if saved.get("encoder") == self.enc.name:
                self.meta, self.vec = saved["chips"], np.load(self.store / "chips.npy")

    @property
    def size(self):
        return len(self.meta)

    def add(self, chips, scene):
        """Embed the clear chips of one scene. Returns how many were added and how many were too cloudy."""
        clear = [c for c in chips if c.clear]
        skipped = len(chips) - len(clear)
        if not clear:
            return {"added": 0, "skipped": skipped}
        vecs = []
        for i in range(0, len(clear), 16):
            vecs.append(np.asarray(self.enc.embed_images(np.stack([c.array for c in clear[i:i + 16]])), np.float32))
        vecs = np.concatenate(vecs)
        date = str(scene.get("date") or "")
        with self.lock:
            at = {m["id"]: i for i, m in enumerate(self.meta)}
            if self.vec.size == 0:
                self.vec = np.zeros((0, vecs.shape[1]), np.float32)
            for c, v in zip(clear, vecs):
                cid = f"{c.cell}@{date[:10]}"
                m = {"id": cid, "cell": c.cell, "offset": list(c.offset), "scene": scene.get("id"), "date": date,
                     "provider": scene.get("provider", "Planetary Computer"),
                     "bbox": list(c.bbox), "lon": c.lon, "lat": c.lat, "clear": round(c.valid_frac, 3), "idx": indices(c)}
                png = io.BytesIO()
                Image.fromarray(true_colour(c.array)).save(png, "PNG")
                if self.store:
                    (self.store / "png").mkdir(parents=True, exist_ok=True)
                    (self.store / "png" / f"{cid}.png").write_bytes(png.getvalue())
                else:
                    self.png[cid] = png.getvalue()
                if cid in at:
                    self.meta[at[cid]], self.vec[at[cid]] = m, v
                else:
                    at[cid] = len(self.meta)
                    self.meta.append(m)
                    self.vec = np.vstack([self.vec, v[None]])
            self._save()
        return {"added": len(clear), "skipped": skipped}

    def _save(self):
        if not self.store:
            return
        self.store.mkdir(parents=True, exist_ok=True)
        np.save(self.store / "chips.npy", self.vec)
        tmp = self.store / "chips.json.tmp"
        tmp.write_text(json.dumps({"encoder": self.enc.name, "chips": self.meta}))
        tmp.replace(self.store / "chips.json")

    def _inside(self, m, plan):
        place, t = plan.get("place"), plan.get("time")
        if place:
            if plan.get("radius_km") and place.get("lon") is not None:
                if km_between(place["lon"], place["lat"], m["lon"], m["lat"]) > plan["radius_km"] + 2:
                    return False
            elif place.get("bbox"):
                w, s, e, n = place["bbox"]
                if not (w <= m["lon"] <= e and s <= m["lat"] <= n):
                    return False
        if t:
            d, a, b = _when(m["date"]), _when(t.get("from")), _when(t.get("to"))
            if d and ((a and d < a) or (b and d >= b)):
                return False
        return True

    def text_vectors(self, concepts):
        missing = [c for c in concepts if c not in self._text]
        if missing:
            for c, v in zip(missing, np.asarray(self.enc.embed_text(missing), np.float32)):
                self._text[c] = v
        return np.stack([self._text[c] for c in concepts])

    def search_text(self, concepts, plan, k=12):
        """Chips inside the plan's place and time that look most like any of the concepts."""
        if not concepts or not self.meta:
            return []
        with self.lock:
            keep = [i for i, m in enumerate(self.meta) if self._inside(m, plan)]
            if not keep:
                return []
            S = self.vec[keep] @ self.text_vectors(concepts).T  # chips × concepts
            meta = [self.meta[i] for i in keep]
        best = S.argmax(axis=1)
        score = S[np.arange(len(keep)), best]
        hits = []
        for j in np.argsort(-score)[:k]:
            m, concept = meta[j], concepts[int(best[j])]
            hits.append(dict(m, score=round(float(score[j]), 4), concept=concept,
                             why=[f"Similarity to {concept}", f"{m['clear']:.0%} usable", f"seen {m['date'][:10]}"]))
        return hits

    def preview(self, cid):
        if not re.fullmatch(r"[0-9A-Za-z_\-]+@\d{4}-\d{2}-\d{2}", cid or ""):
            raise KeyError("No such chip")
        if self.store:
            p = self.store / "png" / f"{cid}.png"
            if p.exists():
                return p.read_bytes()
        if cid in self.png:
            return self.png[cid]
        raise KeyError("No such chip")
