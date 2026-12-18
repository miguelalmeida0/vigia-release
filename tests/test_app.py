"""Behaviour and performance tests for the Vigia crisis monitor.

Budgets are set for this sandbox: headless Chrome with software rendering on
two CPU cores. A real laptop GPU is several times faster, so passing here
leaves wide headroom on real hardware.
"""
import time, pytest
from conftest import p95

FRAME_P95 = 34      # ms between frames: 30 fps floor even on software raster
LONG = 50           # ms: a main-thread task this long is a visible hitch

def ready(make_app, **kw):
    app = make_app(**kw)
    app.wait_ready()
    return app

def settle(app, ms=3200):
    app.page.wait_for_timeout(ms)   # let the opening sequence finish

# ---------------------------------------------------------------- loading

def test_signals_ready_once_map_and_panel_are_drawn(make_app):
    app = make_app()
    t0 = time.time()
    app.wait_ready()
    assert time.time() - t0 < 4
    assert app.page.locator("#loading").count() == 0 or app.page.eval_on_selector("#loading", "e=>getComputedStyle(e).opacity") == "0"

def test_skeletons_show_before_data_arrives(make_app):
    held = []
    app = make_app(route=lambda r: held.append(r))
    page = app.page
    page.wait_for_function("document.readyState==='complete'")
    assert page.locator("#grid .sk").count() == 6, "six skeleton hotspot cards"
    assert page.evaluate("[...document.querySelectorAll('#grid .sk')].every(e=>+getComputedStyle(e).opacity===1&&e.offsetHeight>60)"), "skeleton cards visible"
    assert page.locator("#levels .sk").count() == 4, "four skeleton level counters"
    assert page.locator("#groups .sk").count() >= 4, "skeleton warning rows"
    assert page.locator("[role=progressbar]").count() == 1, "loading progress bar"
    page.wait_for_timeout(100)
    held[0].continue_()
    app.wait_ready()
    assert page.locator(".sk").count() == 0, "skeletons removed once loaded"

def test_failed_data_load_offers_retry(make_app):
    state = {"fail": True}
    def route(r):
        r.abort() if state["fail"] else r.continue_()
    app = make_app(route=route)
    page = app.page
    retry = page.get_by_role("button", name="Try again")
    retry.wait_for(timeout=5000)
    state["fail"] = False
    retry.click()
    app.wait_ready()

def test_startup_has_no_long_main_thread_block(make_app):
    app = ready(make_app)
    settle(app)
    worst = app.page.evaluate("Math.max(0,...__lt.map(e=>e.d))")
    assert worst < 150, f"longest startup task {worst:.0f} ms"

def test_hotspot_tiles_are_painted(make_app):
    app = ready(make_app)
    settle(app)
    lit = app.page.evaluate("""[...document.querySelectorAll('.tile canvas')].map(c=>{
        const x=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;
        for(let i=0;i<x.length;i+=16)if(x[i]+x[i+1]+x[i+2]>90)n++;return n})""")
    assert len(lit) == 6 and all(n > 20 for n in lit), lit

# ---------------------------------------------------------------- idle

def test_idle_map_uses_almost_no_cpu(make_app):
    app = ready(make_app)
    settle(app)
    app.quiet_probe()
    a = app.busy(); app.page.wait_for_timeout(3000); b = app.busy()
    assert b - a < .15, f"idle CPU {(b-a)/3*100:.1f}% of one core"

def test_idle_with_selected_area_stays_light(make_app):
    app = ready(make_app)
    settle(app)
    app.page.locator(".tile").nth(1).click()
    app.page.wait_for_timeout(2800)
    app.quiet_probe()
    a = app.busy(); app.page.wait_for_timeout(3000); b = app.busy()
    assert b - a < .45, f"CPU with selection {(b-a)/3*100:.1f}%"

# ---------------------------------------------------------------- interaction

def drag(page, x0, y0, dx, dy, steps=60):
    page.mouse.move(x0, y0); page.mouse.down()
    for i in range(1, steps + 1):
        page.mouse.move(x0 + dx * i / steps, y0 + dy * i / steps)
        page.wait_for_timeout(16)
    page.mouse.up()

def test_panning_is_smooth(make_app):
    app = ready(make_app)
    settle(app)
    m = app.mark()
    drag(app.page, 500, 450, -300, 120)
    app.page.wait_for_timeout(900)
    fr = app.frames_since(m)
    assert p95(fr) <= FRAME_P95, f"pan frame p95 {p95(fr):.1f} ms"
    assert not app.long_tasks_since(m, LONG), app.long_tasks_since(m, LONG)

def test_wheel_zoom_is_smooth(make_app):
    app = ready(make_app)
    settle(app)
    page = app.page
    page.mouse.move(520, 430)
    m = app.mark()
    for _ in range(25):
        page.mouse.wheel(0, -60); page.wait_for_timeout(20)
    for _ in range(25):
        page.mouse.wheel(0, 60); page.wait_for_timeout(20)
    page.wait_for_timeout(500)
    fr = app.frames_since(m)
    assert p95(fr) <= FRAME_P95, f"zoom frame p95 {p95(fr):.1f} ms"
    assert not app.long_tasks_since(m, LONG), app.long_tasks_since(m, LONG)

def test_flight_to_hotspot_is_smooth(make_app):
    app = ready(make_app)
    settle(app)
    m = app.mark()
    app.page.locator(".tile").nth(0).click()
    app.page.wait_for_timeout(2600)
    fr = app.frames_since(m)
    assert p95(fr) <= FRAME_P95, f"flight frame p95 {p95(fr):.1f} ms"
    assert not app.long_tasks_since(m, LONG), app.long_tasks_since(m, LONG)

def test_detail_panel_opens_within_a_frame(make_app):
    app = ready(make_app)
    settle(app)
    ms = app.page.evaluate("()=>{const t=performance.now();document.querySelectorAll('.tile')[4].click();return performance.now()-t}")
    assert ms < 16, f"click handler took {ms:.1f} ms"
    assert app.page.locator("#dt.in").count() == 1

def test_hover_hit_testing_is_cheap(make_app):
    app = ready(make_app)
    settle(app)
    t = app.page.evaluate("""()=>{const m=document.querySelector('#map'),r=m.getBoundingClientRect(),ts=[];
        for(let i=0;i<120;i++){const ev=new PointerEvent('pointermove',{clientX:r.left+40+(i*37)%(r.width-80),clientY:r.top+60+(i*53)%(r.height-160),bubbles:true});
        const t=performance.now();m.dispatchEvent(ev);ts.push(performance.now()-t)}
        ts.sort((a,b)=>a-b);return[ts.reduce((a,b)=>a+b)/ts.length,ts[ts.length-2]]}""")
    assert t[0] < 2 and t[1] < 8, f"hover avg {t[0]:.2f} ms, worst {t[1]:.2f} ms"

def test_timeline_playback_is_smooth(make_app):
    app = ready(make_app)
    settle(app)
    m = app.mark()
    app.page.locator("#play").click()
    app.page.wait_for_timeout(4000)
    fr = app.frames_since(m)
    assert p95(fr) <= FRAME_P95, f"playback frame p95 {p95(fr):.1f} ms"
    assert not app.long_tasks_since(m, LONG), app.long_tasks_since(m, LONG)

def test_scrubbing_responds_within_a_frame(make_app):
    app = ready(make_app)
    settle(app)
    worst = app.page.evaluate("""()=>{const h=document.querySelector('#hist'),r=h.getBoundingClientRect(),ts=[];
        h.dispatchEvent(new PointerEvent('pointerdown',{clientX:r.left+r.width*.9,clientY:r.top+10,bubbles:true,pointerId:1}));
        for(let i=0;i<40;i++){const t=performance.now();h.dispatchEvent(new PointerEvent('pointermove',{clientX:r.left+r.width*(.9-i/50),clientY:r.top+10,bubbles:true,pointerId:1}));ts.push(performance.now()-t)}
        h.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:1}));return Math.max(...ts)}""")
    assert worst < 16, f"scrub step worst {worst:.1f} ms"
    m = app.mark(); app.page.wait_for_timeout(600)
    assert not app.long_tasks_since(m, LONG), app.long_tasks_since(m, LONG)

def test_live_events_arrive_without_hitches(make_app):
    app = ready(make_app)
    settle(app)
    m = app.mark()
    app.page.get_by_text("New:").first.wait_for(timeout=12000)
    app.page.wait_for_timeout(800)
    assert not app.long_tasks_since(m, LONG), app.long_tasks_since(m, LONG)

def test_search_filters_within_a_frame(make_app):
    app = ready(make_app)
    settle(app)
    page = app.page
    page.keyboard.press("Control+k")
    page.locator("#palin").wait_for()
    worst = page.evaluate("""()=>{const i=document.querySelector('#palin'),ts=[];
        for(const v of ['l','li','lis','lisb','lisbo','r','ro','rot','g','ga','gale']){i.value=v;const t=performance.now();i.dispatchEvent(new Event('input'));ts.push(performance.now()-t)}return Math.max(...ts)}""")
    assert worst < 16, f"search step worst {worst:.1f} ms"
    page.keyboard.press("Enter")
    page.locator("#dt.in").wait_for()

def test_resize_keeps_canvases_sharp_and_fast(make_app):
    app = ready(make_app)
    settle(app)
    m = app.mark()
    app.page.set_viewport_size({"width": 1100, "height": 760})
    app.page.wait_for_timeout(500)
    ok = app.page.evaluate("""()=>{const r=document.querySelector('#map').getBoundingClientRect(),d=Math.min(2,devicePixelRatio);
        return [...document.querySelectorAll('#map canvas')].every(c=>Math.abs(c.width-r.width*d)<2&&Math.abs(c.height-r.height*d)<2)}""")
    assert ok
    assert not app.long_tasks_since(m, 100), app.long_tasks_since(m, 100)

def test_phone_layout_has_no_sideways_scroll(make_app):
    app = ready(make_app, width=390, height=844)
    w = app.page.evaluate("document.documentElement.scrollWidth")
    assert w <= 390

def test_memory_and_dom_stay_bounded(make_app):
    app = ready(make_app)
    settle(app)
    page = app.page
    h0 = page.evaluate("performance.memory.usedJSHeapSize")
    for i in range(18):
        page.keyboard.press("j"); page.wait_for_timeout(120)
    page.keyboard.press("Escape")
    page.wait_for_timeout(9000)
    page.evaluate("window.gc&&gc()")
    h1 = page.evaluate("performance.memory.usedJSHeapSize")
    assert (h1 - h0) / 1e6 < 15, f"heap grew {(h1-h0)/1e6:.1f} MB"
    assert page.locator(".toast").count() <= 3

# ---------------------------------------------------------------- behaviour

def test_keyboard_cycles_hotspots_and_escape_returns(make_app):
    app = ready(make_app)
    settle(app)
    page = app.page
    page.keyboard.press("j")
    assert page.locator(".tile[aria-current=true]").get_attribute("data-h") == "h1"
    page.keyboard.press("j")
    assert page.locator(".tile[aria-current=true]").get_attribute("data-h") == "h2"
    page.keyboard.press("k")
    assert page.locator(".tile[aria-current=true]").get_attribute("data-h") == "h1"
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)
    assert page.locator("#dt.in").count() == 0

def test_add_to_case_and_undo(make_app):
    app = ready(make_app)
    settle(app)
    page = app.page
    page.locator(".tile").first.click()
    page.locator("#addCase").click()
    assert page.locator("#caseBadge").inner_text() == "1"
    page.get_by_role("button", name="Undo").click()
    assert page.locator("#caseBadge").inner_text() == "0"

def test_reduced_motion_skips_animation(make_app):
    app = ready(make_app, reduced=True)
    page = app.page
    page.wait_for_timeout(300)
    assert page.evaluate("document.getAnimations().filter(a=>a.playState==='running').length") == 0
    assert page.evaluate("Math.min(...[...document.querySelectorAll('.tile')].map(t=>+getComputedStyle(t).opacity))") == 1

def test_whole_session_has_no_errors(make_app):
    app = ready(make_app)
    settle(app)
    page = app.page
    for i in range(6):
        page.locator(".tile").nth(i).click(); page.wait_for_timeout(250)
        page.locator("#back").click(); page.wait_for_timeout(450)
    page.locator("#layBtn").click()
    for b in page.locator(".tg").all(): b.click()
    page.locator("#levels button").nth(1).click()
    page.locator("#play").click(); page.wait_for_timeout(1500)
    page.locator("#livebtn").click()
    assert app.console == [] and page.evaluate("__errs") == [], app.console

def test_software_rendering_draws_lights_without_webgl(make_app):
    # This sandbox renders WebGL in software, where every frame is copied back
    # to the CPU. The app should notice and draw city lights on the 2D map.
    app = ready(make_app)
    settle(app)
    page = app.page
    assert page.eval_on_selector("#cGl", "c=>getComputedStyle(c).display") == "none"
    lit = page.evaluate("""()=>{const c=document.querySelector('#cBase'),x=c.getContext('2d'),r=c.getBoundingClientRect();
        // brightest pixel in a box over the Low Countries / Rhine area at the default view
        const d=x.getImageData(Math.round(c.width*.42),Math.round(c.height*.52),Math.round(c.width*.12),Math.round(c.height*.12)).data;
        let m=0;for(let i=0;i<d.length;i+=4)m=Math.max(m,d[i]+d[i+1]+d[i+2]);return m}""")
    assert lit > 420, f"brightest light pixel sum {lit}"

def test_retina_panning_and_flight_stay_smooth(make_app):
    app = ready(make_app, scale=2)
    settle(app)
    m = app.mark()
    drag(app.page, 500, 450, -260, 100)
    app.page.locator(".tile").nth(3).click()
    app.page.wait_for_timeout(2600)
    fr = app.frames_since(m)
    assert p95(fr) <= FRAME_P95, f"retina frame p95 {p95(fr):.1f} ms"
    assert not app.long_tasks_since(m, LONG), app.long_tasks_since(m, LONG)
