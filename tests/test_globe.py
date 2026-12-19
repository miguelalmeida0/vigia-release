"""The home screen globe: imagery, sun, orbits, plumes, waves and the flat-map switch.

Feeds, orbits and wind come from tests/live_fixtures.py. Budgets are for this
sandbox: headless Chrome with software WebGL on two CPU cores.
"""
from datetime import datetime, timezone
import pytest
from playwright.sync_api import expect
from live_fixtures import install

READY = "window.VigiaGlobe && VigiaGlobe.probe().frames>0 && document.querySelector('#map').dataset.globe==='on'"
FLAT_INIT = "try{localStorage.setItem('vigia-map','flat')}catch(e){}"


def open_globe(browser, base_url, width=1440, height=900, reduced=False, hash="", fixed=None, wait=True,
               init=None, touch=False, **fixture):
    ctx = browser.new_context(viewport=dict(width=width, height=height),
                              reduced_motion="reduce" if reduced else "no-preference", has_touch=touch)
    if init:
        ctx.add_init_script(init)
    page = ctx.new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    if fixed:
        page.clock.set_fixed_time(fixed)
    install(page, now=fixed, **fixture)
    page.goto(base_url + hash)
    page.wait_for_selector('#app[data-ready="1"]', timeout=15000)
    if wait:
        page.wait_for_function(READY, timeout=20000)
    return page


def lum(rgb):
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]


# ---------------------------------------------------------------- core

def test_home_opens_on_globe(browser, base_url):
    # at noon UTC the sun is over Europe; at a December night the honest globe is mostly dark
    page = open_globe(browser, base_url, fixed=datetime.now(timezone.utc).replace(hour=12, minute=0, second=0, microsecond=0))
    expect(page.locator("#map")).to_have_attribute("data-globe", "on")
    box = page.locator("#globe canvas").bounding_box()
    assert box["width"] > 600 and box["height"] > 500
    lit = page.evaluate("VigiaGlobe.debug.litFraction()")
    assert lit > 0.25, f"only {lit:.0%} of the globe canvas is lit"
    assert page.locator("#tilt").is_hidden()
    assert not page.errors
    page.context.close()


def test_g_toggles_flat_map_and_persists(browser, base_url):
    page = open_globe(browser, base_url)
    page.locator("#map").focus()
    page.keyboard.press("g")
    expect(page.locator("#map")).to_have_attribute("data-globe", "off")
    expect(page.locator("#cBase")).to_be_visible()
    expect(page.locator("#mapMode")).to_have_attribute("aria-pressed", "false")
    assert page.evaluate("localStorage.getItem('vigia-map')") == "flat"
    page.reload()
    page.wait_for_selector('#app[data-ready="1"]')
    page.wait_for_timeout(600)
    expect(page.locator("#map")).to_have_attribute("data-globe", "off")
    page.locator("#mapMode").click()
    page.wait_for_function(READY, timeout=20000)
    assert page.evaluate("localStorage.getItem('vigia-map')") == "globe"
    page.context.close()


def test_subsolar_point(browser, base_url):
    page = open_globe(browser, base_url, wait=False)
    page.wait_for_function("window.VigiaGlobe")
    s = page.evaluate("VigiaGlobe.math.subsolar(new Date(Date.UTC(2026,11,21,12)))")
    assert s["lat"] == pytest.approx(-23.44, abs=0.3)
    assert s["lon"] == pytest.approx(-0.5, abs=0.6)
    s = page.evaluate("VigiaGlobe.math.subsolar(new Date(Date.UTC(2026,5,21,18)))")
    assert s["lat"] == pytest.approx(23.44, abs=0.3)
    assert s["lon"] == pytest.approx(-89.5, abs=0.8)
    page.context.close()


def test_day_side_brighter_than_night_side(browser, base_url):
    fixed = datetime(2026, 12, 17, 16, 0, tzinfo=timezone.utc)
    page = open_globe(browser, base_url, reduced=True, fixed=fixed)
    # inland Morocco is in mid-afternoon sun; the middle of the Black Sea is past sunset
    day, night = page.evaluate("VigiaGlobe.debug.pixels([[-6.5,31.5],[34,43]])")
    assert day and night, "both sample points must be on the visible side"
    assert lum(day) > 3 * lum(night) + 10, (day, night)
    page.context.close()


def test_reduced_motion_draws_once_then_idles(browser, base_url):
    page = open_globe(browser, base_url, reduced=True)
    page.wait_for_timeout(800)
    a = page.evaluate("VigiaGlobe.probe().frames")
    page.wait_for_timeout(1500)
    b = page.evaluate("VigiaGlobe.probe().frames")
    assert b - a <= 1, f"{b - a} frames drawn while idle with reduced motion"
    page.context.close()


def test_no_webgl_falls_back_to_flat_map(browser, base_url):
    init = """const g=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(t,...a){return /webgl/.test(t)&&this.closest&&this.closest('#globe')?null:g.call(this,t,...a)}"""
    page = open_globe(browser, base_url, wait=False, init=init)
    expect(page.locator(".toast")).to_contain_text("3D globe unavailable", timeout=8000)
    expect(page.locator("#map")).to_have_attribute("data-globe", "off")
    expect(page.locator("#cBase")).to_be_visible()
    assert not page.errors
    page.context.close()


# ---------------------------------------------------------------- records

def map_point(page, lon, lat):
    box = page.locator("#map").bounding_box()
    s = page.evaluate(f"VigiaGlobe.screenOf({lon},{lat})")
    assert s, f"{lon},{lat} not on the visible side"
    return box["x"] + s[0], box["y"] + s[1]


def wait_records(page, n=1):
    page.wait_for_function(f"VigiaGlobe.probe().records>={n}", timeout=10000)


def test_records_drawn_and_clickable(browser, base_url):
    page = open_globe(browser, base_url, reduced=True)
    wait_records(page, 50)
    assert page.evaluate("VigiaGlobe.probe().pins") >= 50
    page.mouse.click(*map_point(page, 25.71, 38.62))
    expect(page.locator("#recordBack")).to_be_visible()
    expect(page.locator("#records h2")).to_have_text("Aegean Sea")
    page.context.close()


def test_list_click_flies_globe_and_back_returns(browser, base_url):
    page = open_globe(browser, base_url, reduced=True)
    wait_records(page)
    page.locator(".record").first.click()
    expect(page.locator("#records h2")).to_have_text("Aegean Sea")
    page.wait_for_timeout(300)
    cam = page.evaluate("VigiaGlobe.probe().cam")
    assert abs(cam["lon"] - 25.71) < 3 and abs(cam["lat"] - 38.62) < 3 and cam["h"] < 0.4, cam
    expect(page.locator(".gsel")).to_be_visible()
    page.locator("#recordBack").click()
    page.wait_for_timeout(300)
    cam = page.evaluate("VigiaGlobe.probe().cam")
    assert cam["h"] > 0.8, cam
    expect(page.locator(".gsel")).to_be_hidden()
    page.context.close()


def test_hover_shows_tooltip(browser, base_url):
    page = open_globe(browser, base_url, reduced=True)
    wait_records(page)
    page.mouse.move(*map_point(page, 25.71, 38.62))
    expect(page.locator("#tip")).to_have_class("on")
    expect(page.locator("#tip")).to_contain_text("Aegean Sea")
    page.context.close()


# ---------------------------------------------------------------- satellites

SHORT = ("NOAA-20", "NOAA-21", "Aqua")  # Suomi NPP stopped on 1 Nov 2026 and Terra on 1 Dec 2026


def wait_orbits(page):
    page.wait_for_function("VigiaGlobe.probe().satellites===3 && VigiaGlobe.probe().tracksReady", timeout=20000)


def test_fire_satellites_propagate(browser, base_url):
    page = open_globe(browser, base_url, reduced=True)
    wait_orbits(page)
    sats = page.evaluate("VigiaGlobe.probe().sats")
    assert sorted(s["short"] for s in sats) == sorted(SHORT)
    for s in sats:
        assert 690 < s["alt"] < 860, s
    rows = page.locator(".gorbit li")
    expect(rows).to_have_count(3)
    expect(page.locator(".gorbit")).to_contain_text("NOAA-21")
    page.context.close()


def test_next_look_is_consistent(browser, base_url):
    page = open_globe(browser, base_url, reduced=True)
    wait_orbits(page)
    out = page.evaluate("""(() => {
        const now = new Date(), looks = VigiaOrbits.nextLooks(-6.02, 37.41, now);
        return looks.map(l => {
            const s = VigiaOrbits.subpoint(l.short, l.at);
            return {short: l.short, mins: (l.at - now) / 60000, off: l.offNadirKm,
                    d: VigiaGlobe.math.gcDist(-6.02, 37.41, s.lon, s.lat), swath: VigiaOrbits.swathOf(l.short)};
        });
    })()""")
    assert len(out) >= 3, out
    assert len({o["short"] for o in out}) == len(out), "one look per satellite"
    assert [o["mins"] for o in out] == sorted(o["mins"] for o in out)
    for o in out:
        assert 0 <= o["mins"] <= 24 * 60
        assert o["off"] <= o["swath"] / 2
        assert abs(o["d"] - o["off"]) < 40, o
    page.context.close()


def test_heat_detail_shows_next_look(browser, base_url):
    page = open_globe(browser, base_url, reduced=True)
    wait_orbits(page)
    page.locator(".record", has_text="Near Seville").first.click()
    look = page.locator(".gdetail .glook")
    expect(look).to_contain_text("Next look")
    text = look.inner_text()
    assert any(s in text for s in SHORT), text
    assert " min" in text or " h" in text, text
    page.context.close()


def test_orbits_unavailable_is_stated(browser, base_url):
    page = open_globe(browser, base_url, reduced=True, orbits=False)
    expect(page.locator(".gorbit")).to_contain_text("Orbit data unavailable", timeout=8000)
    assert page.evaluate("VigiaGlobe.probe().satellites") == 0
    page.locator(".record", has_text="Near Seville").first.click()
    expect(page.locator("#records h2")).to_contain_text("Near Seville")
    assert not page.errors
    page.context.close()


# ---------------------------------------------------------------- smoke

def test_wind_sampling_bilinear(browser, base_url):
    page = open_globe(browser, base_url, wait=False)
    page.wait_for_function("window.VigiaSmoke")
    out = page.evaluate("""(() => {
        const f = {grid: {lat0: 0, lon0: 0, step: 1, nlat: 2, nlon: 2}, u: [0, 10, 20, 30], v: [0, 0, 0, -4]};
        return [VigiaSmoke.sample(f, .5, .5), VigiaSmoke.sample(f, .25, 0), VigiaSmoke.sample(f, 2, .5),
                VigiaSmoke.sample({...f, u: [0, null, 20, 30]}, .5, .5)];
    })()""")
    assert out[0] == pytest.approx([15, -1])
    assert out[1] == pytest.approx([2.5, 0])
    assert out[2] is None and out[3] is None
    page.context.close()


def test_plume_drifts_downwind(browser, base_url):
    page = open_globe(browser, base_url, uniform_wind=(10, 0))
    page.wait_for_function("VigiaGlobe.probe().particles>500", timeout=20000)
    dlon, dlat = page.evaluate("VigiaGlobe.probe().smokeDrift")
    assert dlon > 0.5, dlon
    assert abs(dlat) < 0.3, dlat
    expect(page.locator(".gsmoke")).to_contain_text("850 hPa")
    page.context.close()


def test_particles_retire_outside_grid(browser, base_url):
    page = open_globe(browser, base_url, wait=False)
    page.wait_for_function("window.VigiaSmoke")
    out = page.evaluate("""(() => {
        const n = 25 * 14, f = {grid: {lat0: 33, lon0: -27, step: 3, nlat: 14, nlon: 25},
                                u: Array(n).fill(20), v: Array(n).fill(0)};
        const p = VigiaSmoke.simulate({field: f, sources: [{lon: 44, lat: 41, frp: 50}], hours: 10, max: 3000});
        return {n: p.length, bad: p.filter(q => !(Number.isFinite(q.lon) && Number.isFinite(q.lat)) || q.lon > 45 || q.lat > 72).length};
    })()""")
    assert out["n"] > 0 and out["bad"] == 0, out
    page.context.close()


def test_wind_unavailable_is_stated(browser, base_url):
    page = open_globe(browser, base_url, reduced=True, wind=False)
    expect(page.locator(".gsmoke")).to_contain_text("Wind unavailable", timeout=8000)
    assert page.evaluate("VigiaGlobe.probe().particles") == 0
    assert not page.errors
    page.context.close()


def test_city_under_plume_is_tagged(browser, base_url):
    page = open_globe(browser, base_url, uniform_wind=(8, 0))
    expect(page.locator(".gplume").first).to_contain_text("Modelled plume over", timeout=20000)
    page.context.close()


# ---------------------------------------------------------------- quake waves

def test_arrival_times(browser, base_url):
    page = open_globe(browser, base_url, wait=False)
    page.wait_for_function("window.VigiaQuakes")
    out = page.evaluate("""VigiaQuakes.arrivals({lon: 0, lat: 0, depth: 10},
        [{name: 'Near', pop: 200000, lon: 100 / 111.19493, lat: 0}, {name: 'Small', pop: 5000, lon: .5, lat: 0},
         {name: 'Far', pop: 900000, lon: 20, lat: 0}])""")
    assert [o["name"] for o in out] == ["Near"]
    assert out[0]["km"] == pytest.approx(100, abs=0.2)
    assert out[0]["p"] == pytest.approx(16.75, abs=0.05)
    assert out[0]["s"] == pytest.approx(28.72, abs=0.05)
    page.context.close()


def test_quake_detail_lists_arrivals_and_replays(browser, base_url):
    page = open_globe(browser, base_url, reduced=True)
    wait_records(page)
    page.locator(".record", has_text="Aegean Sea").first.click()
    waves = page.locator(".gdetail .gwaves")
    expect(waves).to_contain_text("Wave arrivals")
    expect(waves.locator("tbody tr").first).to_be_visible()
    assert waves.locator("tbody tr").count() >= 2
    waves.get_by_role("button", name="Replay waves").click()
    expect(page.locator(".greplay")).to_contain_text("Aegean Sea")
    expect(page.locator(".greplay")).to_contain_text("M 4.4")
    expect(page.locator(".gcount").first).to_be_visible()
    expect(page.locator(".gcount", has_text="S passed").first).to_be_visible(timeout=12000)
    assert page.evaluate("VigiaGlobe.probe().section")
    page.locator(".greplay button").click()
    expect(page.locator(".greplay")).to_be_hidden()
    page.context.close()


def test_auto_replay_of_largest_recent_quake(browser, base_url):
    page = open_globe(browser, base_url)
    expect(page.locator(".greplay")).to_contain_text("Aegean Sea", timeout=12000)
    assert page.evaluate("VigiaGlobe.probe().autoReplays") == 1
    page.context.close()
    page = open_globe(browser, base_url, reduced=True)
    page.wait_for_timeout(5000)
    expect(page.locator(".greplay")).to_be_hidden()
    page.context.close()


def test_quiet_day_has_no_replay_and_no_errors(browser, base_url):
    page = open_globe(browser, base_url, quakes=[], fires=[])
    page.wait_for_timeout(7000)
    expect(page.locator(".greplay")).to_be_hidden()
    assert page.evaluate("VigiaGlobe.probe().particles") == 0
    assert page.evaluate("VigiaGlobe.probe().frames") > 5
    assert not page.errors
    page.context.close()


# ---------------------------------------------------------------- performance, lifecycle, mobile

from conftest import PROBE, p95


def perf_page(browser, base_url, **kw):
    return open_globe(browser, base_url, init=PROBE, **kw)


def test_globe_startup_has_no_long_task(browser, base_url):
    page = perf_page(browser, base_url)
    page.wait_for_timeout(4500)
    tasks = page.evaluate("__lt.map(e=>Math.round(e.d))")
    worst = max(tasks or [0])
    assert worst <= 150, f"longest task {worst} ms: {sorted(tasks)[-5:]}"
    page.context.close()


def test_flight_frames(browser, base_url):
    page = perf_page(browser, base_url)
    page.wait_for_timeout(5000)
    mark = page.evaluate("performance.now()")
    page.evaluate("VigiaGlobe.flyTo({lon:-20,lat:60,h:0.6,tilt:40},1600)")
    page.wait_for_timeout(1700)
    gaps = page.evaluate(f"(()=>{{const f=__fr.filter(t=>t>{mark});const d=[];for(let i=1;i<f.length;i++)d.push(f[i]-f[i-1]);return d}})()")
    assert len(gaps) > 20 and p95(gaps) <= 50, f"flight frame p95 {p95(gaps):.0f} ms over {len(gaps)} frames"
    page.context.close()


def test_ambient_cpu_budget(browser, base_url):
    page = perf_page(browser, base_url)
    page.wait_for_function("VigiaGlobe.probe().particles>500 && VigiaGlobe.probe().tracksReady", timeout=20000)
    page.wait_for_timeout(3000)
    page.evaluate("__frOn=false")
    cdp = page.context.new_cdp_session(page)
    cdp.send("Performance.enable")
    busy = lambda: next(m["value"] for m in cdp.send("Performance.getMetrics")["metrics"] if m["name"] == "TaskDuration")
    a = busy(); page.wait_for_timeout(3000); b = busy()
    assert (b - a) / 3 <= 0.45, f"ambient CPU {(b - a) / 3:.0%} of one core"
    page.context.close()


def test_globe_stops_when_hidden_or_other_view(browser, base_url):
    page = open_globe(browser, base_url)
    page.wait_for_timeout(1500)
    page.locator("#moreNav").click()
    page.locator("#cyber").click()
    page.wait_for_timeout(400)
    a = page.evaluate("VigiaGlobe.probe().frames")
    page.wait_for_timeout(1000)
    assert page.evaluate("VigiaGlobe.probe().frames") == a, "globe drew while Cyber was open"
    page.locator("#live").click()
    page.wait_for_function(f"VigiaGlobe.probe().frames>{a}")
    page.evaluate("Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))")
    page.wait_for_timeout(300)
    b = page.evaluate("VigiaGlobe.probe().frames")
    page.wait_for_timeout(1000)
    assert page.evaluate("VigiaGlobe.probe().frames") == b, "globe drew in a hidden tab"
    page.evaluate("Object.defineProperty(document,'hidden',{value:false,configurable:true});document.dispatchEvent(new Event('visibilitychange'))")
    page.wait_for_function(f"VigiaGlobe.probe().frames>{b}")
    page.context.close()


def test_mobile_globe_layout_and_touch(browser, base_url):
    page = open_globe(browser, base_url, width=390, height=844, touch=True, reduced=True)
    assert page.evaluate("document.documentElement.scrollWidth") <= 390
    box = page.locator("#globe canvas").bounding_box()
    assert box["width"] >= 380 and box["height"] > 250, box
    panel = page.locator("#panel").bounding_box()
    assert panel["y"] >= box["y"] + box["height"] - 2, "panel sits below the globe"
    expect(page.locator("#externalTime")).to_be_hidden()
    expect(page.locator(".gorbit")).to_be_hidden()
    page.tap("#phoneTools")
    expect(page.locator(".gorbit")).to_be_in_viewport()
    rail = page.locator(".gorbit").bounding_box()
    assert rail["height"] < 60, f"orbit rail should be collapsed on a phone: {rail}"
    page.tap("#phoneTools")
    before = page.evaluate("VigiaGlobe.probe().cam")
    cdp = page.context.new_cdp_session(page)
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] * 0.6
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
    for i in range(1, 9):
        cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x - 14 * i, "y": y}]})
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    page.wait_for_timeout(300)
    after = page.evaluate("VigiaGlobe.probe().cam")
    assert after["lon"] > before["lon"] + 1, (before, after)
    page.context.close()


def test_ambient_frame_rate_stays_capped(browser, base_url):
    # A module that asks for a frame while one is being drawn (the automatic replay starting
    # as the intro flight lands) must not start a second, parallel frame chain.
    page = open_globe(browser, base_url)
    expect(page.locator(".greplay")).to_be_visible(timeout=12000)
    page.wait_for_timeout(500)
    cap = 8 if page.evaluate("VigiaGlobe.probe().soft") else 30
    a = page.evaluate("VigiaGlobe.probe().frames")
    page.wait_for_timeout(2000)
    n = page.evaluate("VigiaGlobe.probe().frames") - a
    assert n <= 2 * cap + 2, f"{n} frames in 2 s with an ambient cap of {cap} fps"
    page.context.close()


@pytest.mark.usefixtures("release_build")
def test_portable_build_includes_globe(browser):
    # Vigia.html is the single-file build from package_release.py; it must open on the globe from disk.
    import os
    path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "Vigia.html")
    ctx = browser.new_context(viewport=dict(width=1280, height=820), reduced_motion="reduce")
    page = ctx.new_page()
    page.clock.set_fixed_time(datetime.now(timezone.utc).replace(hour=12, minute=0, second=0, microsecond=0))  # daylight over Europe
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto("file://" + path)
    page.wait_for_function(READY, timeout=30000)
    assert page.evaluate("VigiaGlobe.debug.litFraction()") > 0.2
    expect(page.locator(".gsmoke")).to_contain_text("Wind unavailable", timeout=15000)
    assert not errors, errors
    ctx.close()


def test_feed_refresh_does_not_reset_canvas(browser, base_url):
    # Every feed refresh re-syncs the globe; resizing to the same size would clear the canvas.
    hook = """const d=Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype,'width');
    Object.defineProperty(HTMLCanvasElement.prototype,'width',{get(){return d.get.call(this)},
      set(v){if(this.parentElement&&this.parentElement.id==='globe')window.__gw=(window.__gw||0)+1;d.set.call(this,v)},configurable:true});"""
    page = open_globe(browser, base_url, init=hook)
    a = page.evaluate("window.__gw")
    page.evaluate("VigiaGlobe.show(true);VigiaGlobe.show(true);VigiaGlobe.show(true)")
    assert page.evaluate("window.__gw") == a
    page.context.close()


def test_replay_chip_and_plume_status_do_not_overlap(browser, base_url):
    page = open_globe(browser, base_url)
    expect(page.locator(".greplay")).to_be_visible(timeout=12000)
    a = page.locator(".greplay").bounding_box()
    b = page.locator(".gsmoke").bounding_box()
    apart = a["x"] >= b["x"] + b["width"] or b["x"] >= a["x"] + a["width"] or a["y"] >= b["y"] + b["height"] or b["y"] >= a["y"] + a["height"]
    assert apart, (a, b)
    page.context.close()


def test_globe_waits_for_a_deep_linked_dialog(browser, base_url):
    # Opening straight into Explore keeps the globe unmounted until the dialog closes.
    page = open_globe(browser, base_url, hash="#imagery", wait=False)
    expect(page.locator("#lab")).to_be_visible()
    page.wait_for_timeout(2500)
    assert page.evaluate("VigiaGlobe.probe().frames") == 0
    assert not page.evaluate("VigiaGlobe.probe().mounted"), "globe loaded behind the dialog"
    page.keyboard.press("Escape")
    page.wait_for_function(READY, timeout=20000)
    page.context.close()


def test_floating_labels_stay_inside_the_map(browser, base_url):
    page = open_globe(browser, base_url)
    page.wait_for_function("VigiaGlobe.probe().particles>500", timeout=20000)
    page.locator(".record", has_text="Near Seville").first.click()
    page.wait_for_timeout(2600)
    out = page.evaluate("""(() => {
        const m = document.querySelector('#map').getBoundingClientRect();
        return [...document.querySelectorAll('.gplume,.gcount,.gsat,.gselname')]
          .filter(e => !e.hidden).map(e => [e.className, e.textContent, e.getBoundingClientRect().right - m.right, e.getBoundingClientRect().left - m.left]);
    })()""")
    clipped = [o for o in out if o[2] > 1 or o[3] < -1]
    assert not clipped, clipped
    page.context.close()

def test_filtering_to_quakes_removes_the_entire_plume_layer(browser, base_url):
    page = open_globe(browser, base_url, reduced=True)
    page.wait_for_function('VigiaGlobe.probe().particles>500', timeout=20000)
    page.locator('#match').fill('Aegean')
    expect(page.locator('.gsmoke')).to_contain_text('No heat detections')
    expect(page.locator('.gplume:visible')).to_have_count(0)
    assert page.evaluate('VigiaGlobe.probe().particles') == 0
    page.locator('#match').fill('')
    page.wait_for_function('VigiaGlobe.probe().particles>500', timeout=20000)
    assert not page.errors
    page.context.close()


def test_phone_map_preview_and_drawer(browser, base_url):
    page = open_globe(browser, base_url, width=390, height=670, touch=True, reduced=True)
    wait_records(page, 50)
    box = page.locator('#globe canvas').bounding_box()
    x, y = page.evaluate('VigiaGlobe.screenOf(25.71,38.62)')
    page.touchscreen.tap(box['x'] + x, box['y'] + y)
    expect(page.locator('#phoneReports strong')).to_have_text('Aegean Sea')
    expect(page.locator('#phoneEvent')).to_be_visible()
    expect(page.locator('#phoneReports')).to_have_attribute('aria-expanded', 'false')
    page.tap('#phoneReports')
    expect(page.locator('#recordBack')).to_be_in_viewport()
    expect(page.locator('#map')).to_have_attribute('inert','')
    page.tap('#phoneReports')
    page.tap('#phoneClear')
    expect(page.locator('#phoneSearch')).to_be_visible()
    expect(page.locator('#recordBack')).to_have_count(0)
    page.tap('#phoneTime')
    page.tap('#externalTime [data-span="6"]')
    expect(page.locator('#phoneTime')).to_contain_text('6 h')
    page.tap('#phoneTools')
    expect(page.locator('#externalTime')).to_be_hidden()
    page.tap('#phoneMode')
    expect(page.locator('#map')).to_have_attribute('data-globe','off')
    page.tap('#phoneTools')
    page.tap('#layBtn')
    expect(page.locator('#layers')).to_be_in_viewport()
    page.set_viewport_size(dict(width=1280,height=800))
    expect(page.locator('#phoneBar')).to_be_hidden()
    expect(page.locator('#map > #world')).to_be_visible()
    expect(page.locator('#match')).to_be_in_viewport()
    assert not page.errors
    page.context.close()


@pytest.mark.parametrize('width,height',[(320,560),(844,390),(430,932)])
def test_phone_map_control_bounds(browser, base_url, width, height):
    page = open_globe(browser,base_url,width=width,height=height,touch=True,reduced=True)
    for selector in ('#phoneTime','#phoneTools'):
        page.tap(selector)
        for control in ('#phoneReports','#phoneSearch','#phoneMode','#phoneTime','#phoneTools'):
            b = page.locator(control).bounding_box()
            assert 0 <= b['x'] and b['x'] + b['width'] <= width
            assert 0 <= b['y'] and b['y'] + b['height'] <= height
            assert b['height'] >= 44
        panel = page.locator('#ctrl' if selector=='#phoneTools' else '#externalTime').bounding_box()
        assert panel['y']+panel['height'] <= page.locator('#phoneBar').bounding_box()['y']
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert not page.errors
    page.context.close()
