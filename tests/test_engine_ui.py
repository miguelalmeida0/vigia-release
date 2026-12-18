"""Asking the semantic engine from Vigia: the reading of the question, ranked answers on the globe,
Sentinel-2 looks, change radar, records pushed to the engine, and plain search when it is not running.

The engine is played by the real planner and records index with the stand-in encoders, inside a
Playwright route, so these tests need no model weights and no network.
"""
import io, json, time
from datetime import datetime, timedelta, timezone
from PIL import Image
from playwright.sync_api import expect
from test_globe import open_globe
from engine import encoders
from engine.gazetteer import Gazetteer
from engine.planner import plan as make_plan
from engine.records import RecordIndex

NOW = datetime(2026, 12, 17, 15, 30, tzinfo=timezone.utc)
G = Gazetteer.from_data()


def png(rgb=(120, 90, 60)):
    b = io.BytesIO()
    img = Image.new("RGB", (224, 224), rgb)
    for x in range(0, 224, 8):
        for y in range(224):
            img.putpixel((x, y), (200, 200, 200))
    img.save(b, "PNG")
    return b.getvalue()


class FakeEngine:
    """Answers /api/engine/* like engine/server.py does, from the rows the page pushes."""

    def __init__(self, page, chips=None, jobs=None, delay=0):
        self.pushes, self.rows, self.asked = [], [], []
        self.chips, self.jobs, self.delay = chips or [], jobs or {}, delay
        self.started = []
        page.route("**/api/engine/**", self.respond)

    def respond(self, route):
        req, url = route.request, route.request.url.split("?")[0]
        path = url.split("/api/engine", 1)[1]
        body = json.loads(req.post_data or "{}") if req.method == "POST" else {}
        if path == "/records":
            self.pushes.append(len(body["rows"]))
            self.rows = body["rows"]
            return route.fulfill(json={"added": len(body["rows"]), "size": len(body["rows"])})
        if path == "/search":
            self.asked.append(body)
            if self.delay:  # never answer: the page's own timeout has to end the wait
                self.held = route
                return None
            now = datetime.fromisoformat(body["now"])
            p = make_plan(body["q"], now, G, encoders.HashText())
            ix = RecordIndex(encoders.HashText())
            ix.upsert(self.rows)
            hits = ix.search(body["q"], p, now)
            try:
                return route.fulfill(json={"plan": p, "records": hits, "chips": self.chips if p["imagery"] else [],
                                           "imagery": {"indexed": len(self.chips)}})
            except Exception:
                return None
        if path in ("/change", "/chips/index"):
            self.started.append((path, body))
            return route.fulfill(json={"job": "j1"})
        if path.startswith("/jobs/"):
            return route.fulfill(json=self.jobs.get(path[6:], {"state": "error", "message": "No such job"}))
        if path.startswith("/chip/"):
            return route.fulfill(body=png(), content_type="image/png")
        return route.fulfill(status=404, json={"error": "Not found"})


def ask(page, q):
    box = page.locator("#match")
    box.scroll_into_view_if_needed()
    box.fill(q)
    box.press("Enter")


def wait_pushed(page, engine, n=1):
    for _ in range(100):  # Playwright only runs route handlers while the page is being waited on
        if len(engine.pushes) >= n:
            return
        page.wait_for_timeout(100)
    raise AssertionError("records never pushed")


def test_ask_shows_plan_and_drives_globe(browser, base_url):
    page = open_globe(browser, base_url, fixed=NOW, reduced=True, wait=False)
    engine = FakeEngine(page)
    page.reload()
    page.wait_for_function("window.VigiaGlobe && VigiaGlobe.probe().frames>0", timeout=20000)
    wait_pushed(page, engine)
    ask(page, "incêndios perto de Sevilha desde ontem")
    reading = page.locator("#ask .reading")
    expect(reading).to_be_visible()
    expect(reading.locator('[data-r="place"]')).to_have_text("Sevilha")
    expect(reading.locator('[data-r="time"]')).to_have_text("desde ontem")
    expect(reading.locator('[data-r="kind"]')).to_have_text("incêndios")
    expect(page.locator('#ask .said u[data-r="place"]')).to_have_text("Sevilha")
    rows = page.locator("#results .record")
    expect(rows).to_have_count(9)
    expect(rows.first.locator(".why")).to_contain_text("km from Seville")
    probe = page.evaluate("VigiaGlobe.probe()")
    assert probe["records"] == 9 and probe["answerArea"] > 0, probe
    cam = probe["cam"]
    assert abs(cam["lon"] + 5.98) < 0.6 and abs(cam["lat"] - 37.39) < 0.6 and cam["h"] < 0.08, cam
    assert engine.asked[0]["now"][:10] == NOW.date().isoformat()
    page.locator("#ask .clearAsk").click()
    expect(page.locator("#match")).to_have_value("")
    expect(page.locator("#ask")).to_be_hidden()
    assert page.evaluate("VigiaGlobe.probe().answerArea") == 0
    assert not page.errors, page.errors
    page.context.close()


def test_engine_offline_falls_back(browser, base_url):
    page = open_globe(browser, base_url, fixed=NOW, reduced=True)  # every /api/engine call answers 503
    ask(page, "Aegean")
    expect(page.locator("#ask .offline")).to_have_text("Semantic engine offline · run python3 engine/server.py")
    expect(page.locator("#results .record").first).to_contain_text("Aegean")
    assert not page.errors, page.errors
    page.context.close()


def test_slow_engine_falls_back_instead_of_spinning(browser, base_url):
    page = open_globe(browser, base_url, fixed=NOW, reduced=True, init="window.VIGIA_ENGINE_MS=2000", wait=False)
    FakeEngine(page, delay=True)
    page.reload()
    page.wait_for_selector('#app[data-ready="1"]', timeout=15000)
    ask(page, "Aegean")
    expect(page.locator("#ask .pending")).to_be_visible()
    expect(page.locator("#ask .offline")).to_contain_text("did not answer in 2 s", timeout=6000)
    expect(page.locator("#ask .pending")).to_have_count(0)
    expect(page.locator("#results .record").first).to_contain_text("Aegean")
    page.context.close()


def cell(i, lon, lat, frm, to, score):
    d = 0.013
    return {"cell": f"32634_{i}", "lon": lon, "lat": lat, "bbox": [lon - d, lat - d, lon + d, lat + d], "score": score,
            "before_date": "2026-11-20T09:20:00+00:00", "after_date": "2026-12-10T09:20:00+00:00",
            "before_id": f"32634_{i}@2026-11-20", "after_id": f"32634_{i}@2026-12-10", "from": frm, "to": to,
            "delta": {"ndvi": -0.3, "ndwi": 0, "nbr": -0.4, "bright": 0.01}, "why": ["burn signal: NBR fell 0.40"]}


def test_change_radar_panel_lists_before_after(browser, base_url):
    page = open_globe(browser, base_url, fixed=NOW, reduced=True, init="window.VIGIA_ENGINE_POLL=50", wait=False)
    result = {"cells": [cell(1, 23.80, 38.10, "dense forest", "burn scar", 0.41), cell(2, 23.70, 38.02, "dense city", "dense city", 0.05)],
              "scanned": 92, "skipped": 8, "note": "Change between two cloud-free looks. Check the imagery before acting."}
    engine = FakeEngine(page, jobs={"j1": {"state": "done", "message": "92 places compared · 8 without a clear look skipped", "result": result}})
    page.reload()
    page.wait_for_function("window.VigiaGlobe && VigiaGlobe.probe().frames>0", timeout=20000)
    ask(page, "burn scars near Athens")
    expect(page.locator("#ask .reading [data-r=concept]")).to_have_text("looks like burn scar")
    expect(page.locator("#fetchLooks")).to_be_visible()
    page.locator("#radarBtn").click()
    items = page.locator("#radar .change")
    expect(items).to_have_count(2)
    expect(page.locator("#radar .note")).to_have_text(result["note"])
    expect(items.first).to_contain_text("dense forest → burn scar")
    expect(items.first).to_contain_text("burn signal: NBR fell 0.40")
    page.wait_for_function("[...document.querySelectorAll('#radar img')].every(i=>i.complete&&i.naturalWidth===224)")
    path, body = engine.started[0]
    assert path == "/change" and body["before"][1] < body["after"][0] and abs(body["lon"] - 23.73) < 0.1
    items.first.click()
    probe = page.evaluate("VigiaGlobe.probe()")
    assert abs(probe["cam"]["lon"] - 23.80) < 0.05 and abs(probe["cam"]["lat"] - 38.10) < 0.05, probe["cam"]
    assert probe["footprints"] == 2
    swipe = page.get_by_role('slider', name='Reveal earlier image')
    swipe.focus()
    swipe.press("Home")
    expect(swipe).to_have_attribute('aria-valuetext','0% earlier image')
    prior = len(engine.asked)
    page.locator('#refreshNow').click()
    for _ in range(60):
        if len(engine.asked) > prior:
            break
        page.wait_for_timeout(100)
    assert len(engine.asked) > prior
    expect(swipe).to_have_value('0')
    page.locator('.scenePair summary').click()
    expect(page.locator('.scenePair code')).to_have_count(2)
    page.locator('.scenePair button').click()
    expect(items.first).to_be_focused()
    page.wait_for_function("VigiaGlobe.probe().thumbs>=1")
    engine.chips = [dict(id="32634_1@"+day, date=day, bbox=result["cells"][0]["bbox"], lon=23.8, lat=38.1) for day in ("2026-11-20", "2026-12-10")]
    ask(page, "burn scars within 15 km of Athens")
    page.get_by_role("button", name="Compare saved images").click()
    expect(items).to_have_count(2)
    assert engine.started[-1][1]["savedOnly"] is True
    assert not page.errors, page.errors
    page.context.close()


def test_satellite_looks_show_thumbnails_and_fly(browser, base_url):
    chips = [{"id": "32634_7@2026-12-10", "cell": "32634_7", "date": "2026-12-10T09:20:00+00:00", "bbox": [23.79, 38.09, 23.81, 38.11],
              "lon": 23.80, "lat": 38.10, "clear": 0.97, "score": 0.31, "concept": "burn scar",
              "why": ["looks like burn scar", "97% cloud-free", "seen 2026-12-10"]}]
    page = open_globe(browser, base_url, fixed=NOW, reduced=True, wait=False)
    FakeEngine(page, chips=chips)
    page.reload()
    page.wait_for_function("window.VigiaGlobe && VigiaGlobe.probe().frames>0", timeout=20000)
    ask(page, "burn scars near Athens")
    look = page.locator("#ask .look")
    expect(look).to_have_count(1)
    expect(look).to_contain_text("looks like burn scar")
    page.wait_for_function("document.querySelector('#ask .look img').naturalWidth===224")
    look.click()
    cam = page.evaluate("VigiaGlobe.probe().cam")
    assert abs(cam["lon"] - 23.80) < 0.05 and abs(cam["lat"] - 38.10) < 0.05, cam
    page.context.close()


def test_records_are_pushed_once_per_refresh(browser, base_url):
    page = open_globe(browser, base_url, fixed=NOW, reduced=True, wait=False)
    engine = FakeEngine(page)
    page.reload()
    page.wait_for_selector('#app[data-ready="1"]', timeout=15000)
    wait_pushed(page, engine)
    page.wait_for_timeout(1500)
    assert len(engine.pushes) == 1, engine.pushes
    kinds = {r["kind"] for r in engine.rows}
    assert {"heat", "quake"} <= kinds and all("id" in r and "when" in r for r in engine.rows)
    heat = next(r for r in engine.rows if r["kind"] == "heat")
    assert "description" not in heat and isinstance(heat["lon"], float)
    page.locator("#refreshNow").click()
    page.wait_for_timeout(1500)
    assert len(engine.pushes) == 1, "unchanged records are not sent again"
    page.context.close()


def test_phone_ask_fits_390(browser, base_url):
    page = open_globe(browser, base_url, width=390, height=844, touch=True, fixed=NOW, reduced=True, wait=False)
    FakeEngine(page, jobs={})
    page.reload()
    page.wait_for_selector('#app[data-ready="1"]', timeout=15000)
    page.tap("#phoneSearch")
    expect(page.locator("#match")).to_be_focused()
    ask(page, "burn scars near Athens since yesterday")
    expect(page.locator("#ask .reading")).to_be_visible()
    expect(page.locator("#radarBtn")).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth") <= 390
    for sel in ("#ask", "#ask .reading", "#radarBtn"):
        b = page.locator(sel).bounding_box()
        assert b["x"] >= 0 and b["x"] + b["width"] <= 390, (sel, b)
    page.context.close()


def test_change_windows_leave_room_for_a_satellite_pass(browser, base_url):
    # Sentinel-2 revisits a place every 2–5 days: "since yesterday" alone would almost never have an after look.
    page = open_globe(browser, base_url, fixed=NOW, reduced=True, wait=False)
    day = 86400000
    for ago in (1, 3, 20):
        w = page.evaluate(f"VigiaEngine.windows({{time:{{from:new Date(Date.now()-{ago}*{day}).toISOString()}}}})")
        a0, a1 = (datetime.fromisoformat(x) for x in w["after"])
        b0, b1 = (datetime.fromisoformat(x) for x in w["before"])
        assert (a1 - a0).days >= 10 and b1 < a0 and (b1 - b0).days >= 30, (ago, w)
        if ago == 20:
            assert (a1 - a0).days >= 19, w  # a longer question keeps its own start
    page.context.close()
