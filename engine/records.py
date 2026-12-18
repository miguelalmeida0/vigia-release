"""Every Vigia record, searchable by words and by meaning, fused by reciprocal rank."""
import json, math
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
import numpy as np
from engine.encoders import fold, tokens
from engine.planner import km_between
from engine.boundaries import contains

STOP = set("a an and the of in on at to for near from with by is are was were da de do das dos em no na nos nas e o os as um uma perto para por com".split())
K1, B, RRF = 1.2, 0.75, 60


def _when(s):
    try:
        t = datetime.fromisoformat(str(s).replace("Z", "+00:00"))
        return t if t.tzinfo else t.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def text_of(r):
    return " ".join(str(r.get(k) or "") for k in ("title", "subtitle", "description", "status", "kind", "country", "source"))


class RecordIndex:
    def __init__(self, text_encoder):
        self.enc = text_encoder
        self.rows, self.text, self.vec = {}, {}, {}
        self._built = None

    @property
    def size(self):
        return len(self.rows)

    def upsert(self, rows, defer=False):
        fresh = []
        for r in rows:
            rid = str(r["id"])
            t = text_of(r)
            self.rows[rid] = dict(r, id=rid)
            if self.text.get(rid) != t:
                self.text[rid] = t
                fresh.append(rid)
                self.vec.pop(rid,None)
        if fresh and not defer:
            for i in range(0, len(fresh), 256):
                part = fresh[i:i + 256]
                for rid, v in zip(part, self.enc.embed([self.text[x] for x in part], "passage")):
                    self.vec[rid] = v
            self._built = None
        return len(fresh)

    def prune(self, before):
        """Drop records older than `before` (datetime)."""
        old = [k for k, r in self.rows.items() if (_when(r.get("when")) or before) < before]
        for k in old:
            self.rows.pop(k), self.text.pop(k), self.vec.pop(k, None)
        if old:
            self._built = None
        return len(old)

    # ---------------------------------------------------------------- filters
    def _passes(self, r, plan, now):
        if plan.get("kinds") and r.get("kind") not in plan["kinds"]:
            return None
        t = plan.get("time")
        if t:
            w, start, end = _when(r.get("when")), _when(t["from"]), _when(t.get("to")) or now
            until = _when(r.get("until"))
            if r.get("kind") == "warning" and until:
                if until < start or (w and w > end):
                    return None
            elif not w or w < start or w > end:
                return None
        place, info = plan.get("place"), {}
        if place:
            lon, lat = r.get("lon"), r.get("lat")
            code = place.get("code") if place.get("type") in ("country", "region") else None
            reported = str(r.get("country") or "").upper()
            tagged = len(reported)==2 and reported!="ZZ"
            if code and tagged and code!=reported:
                return None
            if isinstance(lon, (int, float)) and isinstance(lat, (int, float)):
                if code and not tagged and not contains(code, lon, lat):
                    return None
                if code and place.get("type")=="country" and not plan.get("radius_km"):
                    return {"in": place.get("name")}
                if plan.get("radius_km") and place.get("lon") is not None:
                    d = km_between(place["lon"], place["lat"], lon, lat)
                    if d > plan["radius_km"]:
                        return None
                    info["km"] = d
                elif place.get("bbox"):
                    w_, s_, e_, n_ = place["bbox"]
                    if not (w_ <= lon <= e_ and s_ <= lat <= n_):
                        return None
                    info["in"] = place.get("name")
            else:  # area records (warnings) carry no point: match them by name, or by country for country-wide questions
                names = {fold(n) for n in [place.get("name", "")] + list(place.get("aliases", []))} - {""}
                hay = fold(self.text[r["id"]])
                named = any(n in hay for n in names)
                same_country = bool(place.get("code")) and fold(r.get("country") or "") == fold(place["code"])
                if not (named or (same_country and not plan.get("radius_km"))):
                    return None
        return info

    # ---------------------------------------------------------------- ranking
    def search(self, question, plan, now=None, k=30, active=None):
        now = now or datetime.now(timezone.utc)
        cands, info = [], {}
        for rid, r in self.rows.items():
            if active is not None and rid not in active: continue
            i = self._passes(r, plan, now)
            if i is not None:
                cands.append(rid)
                info[rid] = i
        if not cands:
            return []
        q = plan.get("text") or question
        qtok = [t for t in tokens(q) if t not in STOP]
        # lexical: BM25 over the candidates
        docs = {rid: Counter(tokens(self.text[rid])) for rid in cands}
        avg = sum(sum(c.values()) for c in docs.values()) / len(docs)
        df = Counter(t for c in docs.values() for t in set(c))
        lex, matched = {}, defaultdict(list)
        for rid, c in docs.items():
            n, s = sum(c.values()), 0.0
            for t in set(qtok):
                if c[t]:
                    idf = math.log(1 + (len(docs) - df[t] + 0.5) / (df[t] + 0.5))
                    s += idf * c[t] * (K1 + 1) / (c[t] + K1 * (1 - B + B * n / avg))
                    matched[rid].append(t)
            if s > 0:
                lex[rid] = s
        # dense: cosine to the query
        qv = self.enc.embed([q], "query")[0]
        dense = {rid: float(np.dot(self.vec[rid], qv)) for rid in cands if rid in self.vec and getattr(self.enc,"semantic",True)}
        lex_rank = {rid: i for i, rid in enumerate(sorted(lex, key=lex.get, reverse=True))}
        dense_order = sorted(dense, key=dense.get, reverse=True)
        floor = getattr(self.enc, "dense_floor", 0.05)  # below it, "similar meaning" is noise
        dense_rank = {rid: i for i, rid in enumerate(dense_order) if dense[rid] > floor}
        fused = {}
        for rid in cands:
            s = 0.0
            if rid in lex_rank:
                s += 1 / (RRF + 1 + lex_rank[rid])
            if rid in dense_rank:
                s += 1 / (RRF + 1 + dense_rank[rid])
            if not qtok or plan.get("place") or plan.get("time") or plan.get("kinds"):
                # everything inside the filters stays listed, newest first, behind the matches
                w = _when(self.rows[rid].get("when"))
                age = max(0, (now - w).total_seconds() / 3600) if w else 1e6
                s += (1 if not qtok else 0.25) / (RRF + 1) / (1 + age / 24)
            if s > 0:
                fused[rid] = s
        out = []
        for rid in sorted(fused, key=fused.get, reverse=True)[:k]:
            r, why = self.rows[rid], []
            if matched.get(rid):
                why.append("words: " + ", ".join(matched[rid][:4]))
            if rid in dense_rank and dense_rank[rid] < 10 and not matched.get(rid):
                why.append("similar meaning")
            if "km" in info[rid]:
                why.append(f"{info[rid]['km']:.0f} km from {plan['place']['name']}")
            elif info[rid].get("in"):
                why.append(f"in {info[rid]['in']}")
            w = _when(r.get("when"))
            if w:
                h = (now - w).total_seconds() / 3600
                why.append(f"starts in {-h:.1f} h" if h<0 else "in force" if r.get("kind") == "warning" else f"{h:.0f} h ago" if h < 48 else f"{h / 24:.0f} days ago")
            out.append({"id": rid, "kind": r.get("kind"), "title": r.get("title"), "lon": r.get("lon"), "lat": r.get("lat"),
                        "when": r.get("when"), "score": round(fused[rid], 5), "why": why})
        return out

    def save(self, d):
        d = Path(d)
        d.mkdir(parents=True, exist_ok=True)
        tmp = d / "records.json.tmp"
        tmp.write_text(json.dumps(list(self.rows.values())))
        tmp.replace(d / "records.json")

    def load(self, d, defer=False):
        f = Path(d) / "records.json"
        if f.exists():
            self.upsert(json.loads(f.read_text()), defer=defer)
