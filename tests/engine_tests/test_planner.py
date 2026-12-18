from datetime import datetime, timezone
import pytest
from engine import encoders
from engine.gazetteer import Gazetteer
from engine.planner import plan

NOW = datetime(2026, 12, 17, 15, 30, tzinfo=timezone.utc)   # a Thursday
G = Gazetteer.from_data()
T = encoders.HashText()


def P(q):
    return plan(q, NOW, G, T)


def test_portuguese_matches_english():
    en, pt = P("fires near Lisbon since yesterday"), P("incêndios perto de Lisboa desde ontem")
    for p in (en, pt):
        assert p["place"]["name"] == "Lisbon"
        assert p["radius_km"] == 50
        assert p["time"]["from"].startswith("2026-12-16T00:00")
        assert set(p["kinds"]) == {"heat", "civil"}


@pytest.mark.parametrize("q,start", [
    ("quakes in the last 6 hours", "2026-12-17T09:30"),
    ("sismos nas últimas 6 horas", "2026-12-17T09:30"),
    ("warnings today", "2026-12-17T00:00"),
    ("avisos hoje", "2026-12-17T00:00"),
    ("heat this week", "2026-12-14T00:00"),
    ("fires since Monday", "2026-12-14T00:00"),
    ("floods since 2026-12-10", "2026-12-10T00:00"),
    ("cheias desde 12 de dezembro", "2026-12-12T00:00"),
])
def test_relative_times(q, start):
    assert P(q)["time"]["from"].startswith(start), P(q)["time"]


def test_yesterday_is_a_closed_day():
    t = P("quakes yesterday")["time"]
    assert t["from"].startswith("2026-12-16T00:00") and t["to"].startswith("2026-12-17T00:00")


def test_within_km():
    p = P("heat within 120 km of Athens")
    assert p["place"]["name"] == "Athens" and p["radius_km"] == 120
    p = P("calor a 30 km de Atenas")
    assert p["place"]["name"] == "Athens" and p["radius_km"] == 30


@pytest.mark.parametrize("q", ["floods in northern Italy", "floods in N Italy", "cheias no norte de Itália"])
def test_region_prefix(q):
    p = P(q)
    w, s, e, n = p["place"]["bbox"]
    full = G.country("Italy")["bbox"]
    assert p["place"]["name"] == "Northern Italy"
    assert s > full[1] and abs(n - full[3]) < 0.01 and p["radius_km"] is None


def test_country_place():
    p = P("warnings in Portugal")
    assert p["place"]["code"] == "PT" and p["place"]["bbox"] and p["radius_km"] is None


def test_unknown_place_is_not_guessed():
    p = P("fires near Xyzabad")
    assert p["place"] is None and p["unknown"] == ["Xyzabad"]


def test_common_words_are_not_places():
    assert P("nice weather for a split decision")["place"] is None


def test_visual_concepts_set_imagery():
    p = P("burn scars near Athens this week")
    assert p["imagery"] and p["concepts"][0]["label"] == "burn scar"
    p = P("zonas ardidas perto de Atenas")
    assert p["imagery"] and p["concepts"][0]["label"] == "burn scar"
    assert not P("quakes in Greece today")["imagery"]


def test_residual_text_keeps_the_topic():
    assert P("ransomware attacks on hospitals in Portugal this week")["text"] == "ransomware attacks hospitals"


def test_region_of_a_country_with_islands_uses_the_mainland():
    w, s, e, n = P("fires in southern Spain")["place"]["bbox"]
    assert s >= 35.8 and w >= -9.5  # not the Canaries


def test_capitalised_common_word_before_a_topic_is_a_place():
    assert P("Porto fires")["place"]["name"] == "Porto"
    assert P("Nice weather")["place"] is None


def test_typo_of_a_big_place_is_corrected_and_said_so():
    p = P("fires near Lisbonn")
    assert p["place"]["name"] == "Lisbon" and p["place"]["typed"] == "Lisbonn" and p["radius_km"] == 50


def test_spans_say_what_was_understood():
    q = "incêndios perto de Lisboa desde ontem"
    roles = {q[s["start"]:s["end"]]: s["role"] for s in P(q)["spans"]}
    assert roles["Lisboa"] == "place" and roles["desde ontem"] == "time" and roles["perto de"] == "near" and roles["incêndios"] == "kind"
