"""Consequences: wind-driven spread projection over mapped infrastructure.

Scene around the default origin (Serra da Estrela, 40.33 N 7.55 W) with a steady west wind,
so the area grows east. Downwind objects must be reached first; upwind ones barely at all.
"""
import json
from datetime import datetime, timezone
from playwright.sync_api import expect
import pytest
from conftest import PROBE, p95

KM_LON = 1 / (111.32 * 0.7623)   # degrees of longitude per km at 40.33 N
KM_LAT = 1 / 110.57
O = (-7.55, 40.33)

def east(km, north=0):
    return [round(O[0] + km * KM_LON, 5), round(O[1] + north * KM_LAT, 5)]

def provider(wind=True, roads=True):
    now = datetime.now(timezone.utc).isoformat()
    def handle(r):
        url = r.request.url
        if '/ops/wind/' in url:
            if not wind: return r.fulfill(status=503)
            return r.fulfill(json=dict(at=now, start=now, source='Open-Meteo',
                                       hours=[dict(t=h, speed=25, **{'from': 270}) for h in range(9)]))
        if '/hospitals/around/' in url or '/hospitals/' in url:
            items = [dict(id='node/1', name='Near hospital', lon=east(2)[0], lat=east(2)[1], emergency='yes', category='Hospital'),
                     dict(id='node/2', name='Far hospital', lon=east(-20)[0], lat=east(-20)[1], emergency='yes', category='Hospital'),
                     dict(id='node/3', name='North clinic', lon=east(0, 4)[0], lat=east(0, 4)[1], emergency='unknown', category='Clinic')]
            return r.fulfill(json=dict(at=now, items=items))
        if '/roads/' in url:
            if not roads: return r.fulfill(status=503)
            items = [dict(id='way/1', name='Road A', road='primary', line=[east(1.5, -3), east(1.5, 3)]),
                     dict(id='way/2', name='Road B', road='primary', line=[east(-12, -3), east(-12, 3)])]
            return r.fulfill(json=dict(at=now, items=items))
        if '/population/' in url:
            return r.fulfill(json={'counts': {'5': 4000, '10': 15000, '25': 60000, '50': 200000}, 'year': 2025})
        if '/basemap/' in url:
            return r.fulfill(status=404)
        r.fulfill(status=503)
    return handle

def open_tab(browser, base_url, width=1440, height=900, probe=False, **kw):
    ctx = browser.new_context(viewport=dict(width=width, height=height), reduced_motion='no-preference' if probe else 'reduce')
    if probe: ctx.add_init_script(PROBE)
    p = ctx.new_page()
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.route('**/api/**', provider(**kw))
    p.goto(base_url + '#consequences')
    p.wait_for_selector('#app[data-ready="1"]')
    expect(p.locator('#fsChain [data-event]').first).to_be_visible(timeout=6000)
    return p, errors

def chain(p):
    return p.locator('#fsChain [data-event]').evaluate_all('es=>es.map(e=>[e.dataset.event,+e.dataset.minute])')

def test_downwind_objects_are_reached_first(browser, base_url):
    p, errors = open_tab(browser, base_url)
    events = chain(p)
    names = [n for n, _ in events]
    assert any('Road A' in n for n in names), names
    assert not any('Road B' in n for n in names), 'upwind road stays clear within 6 h'
    near = next(m for n, m in events if 'Near hospital' in n)
    assert all(m >= near for n, m in events if 'Far hospital' in n)
    assert [m for _, m in events] == sorted(m for _, m in events), 'chain is in time order'
    expect(p.locator('#fsWind')).to_contain_text('Open-Meteo')
    expect(p.locator('#fsWind')).to_contain_text('from W')
    assert not errors, errors
    p.close()

def test_timeline_scrub_updates_counts_and_events_jump(browser, base_url):
    p, errors = open_tab(browser, base_url)
    p.locator('#fsTime').press('End')
    expect(p.locator('#fsClock')).to_contain_text('+6:00')
    people = int(p.locator('#fsPeople').inner_text().replace(',', '').split()[0])
    assert people > 0
    expect(p.locator('#fsCare')).not_to_have_text('0')
    first = p.locator('#fsChain [data-event]').first
    minute = first.get_attribute('data-minute')
    first.click()
    expect(p.locator('#fsTime')).to_have_value(minute)
    expect(first).to_have_attribute('aria-current', 'true')
    assert not errors, errors
    p.close()

def test_faster_spread_reaches_more(browser, base_url):
    p, _ = open_tab(browser, base_url)
    slow = len(chain(p))
    p.locator('#fsSpread').select_option('2.5')
    expect(p.locator('#fsChain [data-event]')).not_to_have_count(slow)
    assert len(chain(p)) > slow
    p.close()

def test_works_without_wind_forecast(browser, base_url):
    p, errors = open_tab(browser, base_url, wind=False)
    expect(p.locator('#fsWind')).to_contain_text('No wind forecast')
    assert any('Road A' in n for n, _ in chain(p))
    assert not errors, errors
    p.close()

def test_missing_road_layer_is_stated(browser, base_url):
    p, _ = open_tab(browser, base_url, roads=False)
    expect(p.locator('#fsRoads')).to_contain_text('unavailable')
    p.close()

def test_export_and_attach(browser, base_url):
    p, _ = open_tab(browser, base_url)
    with p.expect_download() as save:
        p.locator('#fsExport').click()
    data = json.loads(save.value.path().read_text())
    assert data['assumptions']['headSpreadKmH'] == 1 and data['wind']['source'] == 'Open-Meteo'
    assert data['events'] and 'minute' in data['events'][0] and data['limits']
    p.locator('#fsAttach').click()
    expect(p.locator('#caseBadge')).to_have_text('1')
    p.close()

def test_model_geometry(browser, base_url):
    p, _ = open_tab(browser, base_url)
    m = p.evaluate("""()=>{const M=VigiaForesight.model;
      const calm=M.footprint(120,1,[]);
      const windy=M.footprint(240,1,[0,1,2,3,4].map(t=>({t,speed:30,from:270})));
      const pop=[1,3,4.9,7,12,30].map(r=>M.people(r,{5:4000,10:15000,25:60000,50:200000}));
      return {calm,windy,inE:M.inside(windy,3,0),inW:M.inside(windy,-3,0),pop,lb:M.lengthToBreadth(200)}}""")
    assert abs(m['calm']['a'] - m['calm']['b']) < 1e-6 and abs(m['calm']['cx']) < 1e-6
    assert m['windy']['a'] > m['windy']['b'] and m['windy']['cx'] > 0, 'elongated and pushed downwind'
    assert m['inE'] and not m['inW']
    assert m['pop'] == sorted(m['pop']) and m['pop'][2] < 4000 < m['pop'][3]
    assert m['lb'] <= 8
    assert 2 < m['windy']['lb'] < 7, 'moderate elongation for a 30 km/h 10 m wind'
    p.close()

def test_playback_is_smooth(browser, base_url):
    p, _ = open_tab(browser, base_url, probe=True)
    p.wait_for_timeout(800)
    mark = p.evaluate('[performance.now(), __lt.length]')
    p.locator('#fsPlay').click()
    p.wait_for_timeout(3000)
    fr = p.evaluate(f"(()=>{{const f=__fr.filter(t=>t>{mark[0]});const d=[];for(let i=1;i<f.length;i++)d.push(f[i]-f[i-1]);return d}})()")
    long = p.evaluate(f"__lt.slice({mark[1]}).filter(e=>e.d>50).map(e=>Math.round(e.d))")
    assert p95(fr) <= 34, f'frame p95 {p95(fr):.1f} ms'
    assert not long, long
    p.close()

@pytest.mark.parametrize('width', [390, 1100])
def test_layout_fits(browser, base_url, width):
    p, errors = open_tab(browser, base_url, width=width, height=840)
    assert p.evaluate("document.querySelector('#lab').scrollWidth<=innerWidth")
    box = p.locator('#fsMap canvas').bounding_box()
    assert box['width'] > 300 and box['height'] > 280
    assert not errors, errors
    p.close()

def test_history_moves_between_new_tabs(browser, base_url):
    p, errors = open_tab(browser, base_url)
    p.locator('[data-tab=imagery]').click()
    expect(p.locator('#imView')).to_be_visible()
    assert p.evaluate('location.hash') == '#imagery'
    p.go_back()
    expect(p.locator('[data-tab=consequences]')).to_have_attribute('aria-pressed', 'true', timeout=1500)
    expect(p.locator('#fsChain [data-event]').first).to_be_visible(timeout=4000)
    p.locator('#closeLab').click()
    expect(p.locator('#lab')).to_be_hidden()
    assert not errors, errors
    p.close()


def test_play_while_waiting_for_roads_can_be_cancelled_and_resumed(browser, base_url):
    page = browser.new_page(reduced_motion='reduce')
    pending, errors = [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    reply = provider()
    hold = True
    page.route('**/api/**', lambda route: pending.append(route) if hold and '/roads/' in route.request.url else reply(route))
    page.goto(base_url + '#consequences')
    play = page.locator('#fsPlay')
    label = page.locator('#fsMap .mapScan strong')
    expect(label).to_have_text('Waiting for roads')
    expect(page.locator('#fsExport')).to_be_disabled()
    play.click()
    expect(label).to_contain_text('Playback queued')
    expect(play).to_have_accessible_name('Cancel queued playback')
    play.click()
    expect(label).to_have_text('Waiting for roads')
    page.locator('#fsTime').press('ArrowRight')
    expect(page.locator('#fsClock')).not_to_have_text('+0:00')
    play.click()
    assert pending
    hold = False
    for route in pending:
        reply(route)
    expect(play).to_have_accessible_name('Pause')
    expect(page.locator('#fsExport')).to_be_enabled()
    expect(label).to_have_count(0)
    play.click()
    assert not errors
    page.context.close()


def test_colliding_facilities_keep_readable_names(browser,base_url):
    page=browser.new_page(viewport=dict(width=1440,height=900),reduced_motion="reduce")
    page.route('**/api/**',provider())
    sites=[dict(name=f'Centre {i} · Établissement de santé',category='Clinic',lon=east(2+i/1000)[0],lat=O[1]) for i in range(12)]
    page.route('**/api/hospitals/**',lambda r:r.fulfill(json={'items':sites}))
    page.goto(base_url+'#consequences')
    try:
        for width in (1440,390):
            page.set_viewport_size(dict(width=width,height=890))
            pin=page.locator('.fsPin').filter(has_text='12')
            expect(pin).to_be_visible()
            assert not page.locator('.fsMoving text').filter(has_text='Centre').count()
            pin.click()
            expect(page.locator('.fsPopup li')).to_have_count(12)
            expect(page.locator('.fsPopup')).to_contain_text('Centre 11')
            assert page.eval_on_selector('.fsPopup ul','e=>e.scrollWidth<=e.clientWidth')
            if width==1440:page.keyboard.press('Escape')
            else:page.click('.fsDismiss')
            expect(page.locator('.fsPopup')).to_be_hidden()
            expect(page.locator('#fsMap')).to_be_visible()
    finally:page.close()
