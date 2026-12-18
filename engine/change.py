"""Change radar: for every chip cell in a box, the clearest look before and after, how far apart their
embeddings are, what the ground looked like each time and what the spectral indices say."""
from datetime import datetime
import numpy as np

NOTE = "Each image has at least 80% usable pixels. Check the imagery before acting."


def _day(s):
    return datetime.fromisoformat(str(s)[:10])


def _pick(looks, prefer_late):
    # clearest first; on a tie, the look nearest the other window (less season in the difference)
    return max(looks, key=lambda x: (x[1]["clear"], _day(x[1]["date"]).toordinal() * (1 if prefer_late else -1)))


def _why(d):
    out = []
    if d["nbr"] < -0.1:
        out.append(f"burn signal: NBR fell {abs(d['nbr']):.2f}")
    if d["ndwi"] > 0.1:
        out.append(f"more water: NDWI rose {d['ndwi']:.2f}")
    if d["ndvi"] < -0.1:
        out.append(f"less vegetation: NDVI fell {abs(d['ndvi']):.2f}")
    elif d["ndvi"] > 0.1:
        out.append(f"greener: NDVI rose {d['ndvi']:.2f}")
    if d["bright"] > 0.04:
        out.append("brighter ground")
    return out


def run(index, bbox, before, after, labels, k=40):
    """Rank the cells of `bbox` by how much they changed between the `before` and `after` date windows
    (inclusive 'YYYY-MM-DD' pairs). Cells without a clear look in both windows are counted as skipped."""
    w, s, e, n = bbox
    (b0, b1), (a0, a1) = [(str(x)[:10], str(y)[:10]) for x, y in (before, after)]
    with index.lock:
        cells = {}
        for i, m in enumerate(index.meta):
            if not (w <= m["lon"] <= e and s <= m["lat"] <= n):
                continue
            d = str(m["date"])[:10]
            side = "before" if b0 <= d <= b1 else "after" if a0 <= d <= a1 else None
            if side:
                cells.setdefault(m["cell"], {"before": [], "after": []})[side].append((i, m))
        pairs = [(c, _pick(v["before"], True), _pick(v["after"], False)) for c, v in cells.items() if v["before"] and v["after"]]
        skipped = len(cells) - len(pairs)
        if not pairs:
            return {"cells": [], "scanned": 0, "skipped": skipped, "note": NOTE}
        vb = index.vec[[p[1][0] for p in pairs]]
        va = index.vec[[p[2][0] for p in pairs]]
    T = index.text_vectors(labels)
    sb, sa = vb @ T.T, va @ T.T
    score = 1 - np.sum(vb * va, axis=1)
    out = []
    for j in np.argsort(-score)[:k]:
        cell, (_, mb), (_, ma) = pairs[j]
        delta = {x: round(ma["idx"][x] - mb["idx"][x], 3) for x in ("ndvi", "ndwi", "nbr", "bright")}
        out.append({"cell": cell, "lon": ma["lon"], "lat": ma["lat"], "bbox": ma["bbox"], "score": round(float(max(score[j], 0)), 4),
                    "before_date": mb["date"], "after_date": ma["date"], "before_id": mb["id"], "after_id": ma["id"],
                    "before_scene": mb.get("scene"), "after_scene": ma.get("scene"),
                    "before_provider": mb.get("provider"), "after_provider": ma.get("provider"),
                    "before_clear": mb["clear"], "after_clear": ma["clear"],
                    "from": labels[int(np.argmax(sb[j]))], "to": labels[int(np.argmax(sa[j]))],
                    "delta": delta, "why": _why(delta)})
    return {"cells": out, "scanned": len(pairs), "skipped": skipped, "note": NOTE}
