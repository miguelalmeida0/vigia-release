from urllib.error import HTTPError
import pytest


def test_health_lists_encoders_and_sizes(engine):
    h = engine("/health")
    assert h["ok"] is True
    assert h["encoders"] == {"text": "hash", "image": "hash"}
    assert h["records"] == 0 and h["chips"] == 0


def test_unknown_route_is_404(engine):
    with pytest.raises(HTTPError) as e:
        engine("/nope")
    assert e.value.code == 404


def test_records_endpoint_upserts(engine):
    rows = [dict(id="a", kind="heat", title="Near Athens", when="2026-12-17T12:00:00Z", lon=23.7, lat=38.0)]
    assert engine("/records", {"rows": rows})["size"] == 1
    assert engine("/records", {"rows": rows})["size"] == 1
    assert engine("/health")["records"] == 1


def test_search_returns_its_plan_and_reasons(engine):
    rows = [dict(id="f1", kind="heat", title="Thermal detection near Loures", when="2026-12-17T10:00:00Z", lon=-9.17, lat=38.83),
            dict(id="q1", kind="quake", title="Southern Greece", when="2026-12-17T10:00:00Z", lon=22.0, lat=37.0),
            dict(id="f2", kind="heat", title="Thermal detection near Seville", when="2026-12-17T10:00:00Z", lon=-5.9, lat=37.4)]
    engine("/records", {"rows": rows})
    out = engine("/search", {"q": "incêndios perto de Lisboa hoje", "now": "2026-12-17T15:30:00+00:00"})
    assert out["plan"]["place"]["name"] == "Lisbon" and out["plan"]["radius_km"] == 50
    assert [h["id"] for h in out["records"]] == ["f1"]
    assert any("km from Lisbon" in w for w in out["records"][0]["why"])
    assert out["chips"] == []


def test_search_needs_a_question(engine):
    with pytest.raises(HTTPError) as e:
        engine("/search", {"q": "  "})
    assert e.value.code == 400


def test_missing_models_fall_back_to_stand_ins_and_say_so(monkeypatch):
    from engine import encoders
    def broken(kind, name):
        raise ImportError("No module named 'torch'")
    monkeypatch.setattr(encoders, "_load_real", broken)
    enc, note = encoders.load_or_fallback("text", "e5-small")
    assert enc.name == "hash" and "torch" in note
