from datetime import datetime, timedelta, timezone
import numpy as np
from engine import encoders
from engine.records import RecordIndex
from engine.planner import empty_plan

NOW = datetime(2026, 12, 17, 15, 0, tzinfo=timezone.utc)


def at(hours):
    return (NOW - timedelta(hours=hours)).isoformat()


ROWS = [
    dict(id="h1", kind="heat", title="Near Athens", subtitle="Thermal detection · N21", description="A satellite measured unusually high heat.", status="44 MW", source="NASA FIRMS", lon=23.72, lat=38.0, when=at(3)),
    dict(id="h2", kind="heat", title="Near Seville", subtitle="Thermal detection · N21", description="A satellite measured unusually high heat.", status="22 MW", source="NASA FIRMS", lon=-6.0, lat=37.4, when=at(30)),
    dict(id="q1", kind="quake", title="Aegean Sea", subtitle="Earthquake · 11 km depth", description="Seismic event reported to EMSC.", status="M 4.4", source="EMSC", lon=25.7, lat=38.6, when=at(1)),
    dict(id="w1", kind="warning", title="Lisboa · PT", subtitle="Heavy rain · In force", description="Orange warning for heavy rain and flooding.", status="Severe", source="MeteoAlarm", country="PT", when=at(2), until=(NOW + timedelta(hours=6)).isoformat()),
    dict(id="c1", kind="civil", title="Sintra", subtitle="Incêndio rural", description="Listed in the active Portuguese civil-protection feed.", status="Em curso", source="PTData", lon=-9.39, lat=38.8, when=at(4)),
]


def index():
    ix = RecordIndex(encoders.HashText())
    ix.upsert(ROWS)
    return ix


def test_reingest_is_idempotent():
    ix = index()
    changed = [dict(r) for r in ROWS]
    changed[0]["subtitle"] = "Thermal detection · wildfire confirmed"
    ix.upsert(changed)
    assert ix.size == len(ROWS)
    hits = ix.search("wildfire confirmed", empty_plan("wildfire confirmed"), now=NOW)
    assert hits[0]["id"] == "h1"


def test_time_and_radius_filters():
    ix = index()
    plan = empty_plan("fire")
    plan["time"] = {"from": at(24), "to": NOW.isoformat()}
    ids = {h["id"] for h in ix.search("heat", plan, now=NOW)}
    assert "h2" not in ids and "h1" in ids          # Seville detection is 30 h old
    plan = empty_plan("fire")
    plan["place"] = {"name": "Lisbon", "aliases": ["Lisboa"], "lon": -9.14, "lat": 38.72, "country": "Portugal", "code": "PT"}
    plan["radius_km"] = 50
    ids = [h["id"] for h in ix.search("fire", plan, now=NOW)]
    assert ids and set(ids) <= {"c1", "w1"}          # Sintra is 22 km away; the warning names Lisbon


def test_fusion_keeps_both_signals():
    class Stub:
        name, dim = "stub", 2
        vecs = {"lexical": [1, 0], "meaning": [0, 1]}
        def embed(self, texts, kind="passage"):
            v = [self.vecs["meaning"] if ("smoke" in t.lower() or kind == "query") else self.vecs["lexical"] for t in texts]
            return np.asarray(v, np.float32)
    ix = RecordIndex(Stub())
    ix.upsert([dict(id="lex", kind="heat", title="flood levee breach", when=at(1)),
               dict(id="dense", kind="heat", title="grey smoke over hills", when=at(1)),
               dict(id="other", kind="heat", title="routine report", when=at(1))])
    hits = [h["id"] for h in ix.search("levee breach", empty_plan("levee breach"), now=NOW)]
    assert set(hits[:2]) == {"lex", "dense"}, hits


def test_why_names_the_matching_signals():
    ix = index()
    plan = empty_plan("heat near Athens")
    plan["place"] = {"name": "Athens", "lon": 23.73, "lat": 37.98, "country": "Greece"}
    plan["radius_km"] = 50
    top = ix.search("heat near Athens", plan, now=NOW)[0]
    assert top["id"] == "h1"
    why = " · ".join(top["why"])
    assert "heat" in why and "km from Athens" in why and "3 h ago" in why, why


def test_why_names_the_area_a_point_falls_in():
    from engine.encoders import HashText
    from engine.records import RecordIndex
    from datetime import datetime, timezone
    ix = RecordIndex(HashText())
    ix.upsert([dict(id="q1", kind="quake", title="Aegean Sea", when="2026-12-17T12:00:00Z", lon=25.71, lat=38.62)])
    p = {"text": "", "place": {"type": "region", "name": "Aegean Sea", "bbox": [22.5, 35.0, 28.3, 41.0], "aliases": []},
         "radius_km": None, "time": None, "kinds": ["quake"]}
    hit = ix.search("sismos no mar Egeu", p, datetime(2026, 12, 17, 15, tzinfo=timezone.utc))[0]
    assert "in Aegean Sea" in hit["why"]


def test_country_does_not_use_bounding_rectangle_as_border():
    ix=index()
    p=empty_plan("weather in Germany")
    p["place"]={"type":"country","name":"Germany","code":"DE","bbox":[5,47,16,56]}
    def passes(**row):
        return ix._passes(row,p,NOW) is not None
    assert not passes(lon=7.36,lat=48.08,country='FR')
    assert not passes(lon=7.36,lat=48.08)
    assert passes(lon=13.405,lat=52.52)
    assert not passes(lon=8.54,lat=47.38)
