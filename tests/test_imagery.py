"""Imagery: satellite mosaic with sensor points and local pixel analysis."""
import json, struct, zlib
from urllib.parse import urljoin
from datetime import datetime, timezone, timedelta
from playwright.sync_api import expect
import pytest
from conftest import PROBE, p95

O = (-7.55, 40.33)
KM_LON = 1 / (111.32 * 0.7623)

def png(r, g, b, size=256):
    row = b'\x00' + bytes([r, g, b]) * size
    raw = zlib.compress(row * size)
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)) + chunk(b'IDAT', raw) + chunk(b'IEND', b'')

TILE_AFTER, TILE_BEFORE = png(70, 110, 60), png(40, 60, 90)

def firms(now):
    t = now - timedelta(hours=2)
    head = 'latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight'
    rows = [f'{O[1]:.4f},{O[0] + 3 * KM_LON:.4f},340,0.4,0.4,{t:%Y-%m-%d},{t:%H%M},N20,VIIRS,n,2.0NRT,290,12.5,D',
            f'37.98,23.73,330,0.4,0.4,{t:%Y-%m-%d},{t:%H%M},N20,VIIRS,n,2.0NRT,290,8.1,D']
    return '\n'.join([head] + rows)

def provider(state):
    now = datetime.now(timezone.utc)
    def handle(r):
        url = r.request.url
        if '/api/imagery/' in url:
            state['tiles'].append(url)
            if state.get('no_tiles'): return r.fulfill(status=503)
            if state.get('tile_error'): return r.fulfill(status=state['tile_error'][0], json={'error': state['tile_error'][1]})
            day = url.split('/api/imagery/')[1].split('/')[1]
            return r.fulfill(body=TILE_BEFORE if day == state.get('before') else TILE_AFTER, content_type='image/png')
        if url.endswith('/api/source/noaa20'):
            return r.fulfill(json={'body': firms(now), 'at': now.isoformat()})
        r.fulfill(status=503)
    return handle

def open_tab(browser, base_url, width=1440, height=900, probe=False, **flags):
    ctx = browser.new_context(viewport=dict(width=width, height=height), reduced_motion='no-preference' if probe else 'reduce')
    if probe: ctx.add_init_script(PROBE)
    p = ctx.new_page()
    state = dict(tiles=[], posts=[], **flags)
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    def check_request(request):
        if request.method!='POST':return
        # The monitor independently indexes the FIRMS feed. Only exempt
        # same-origin JSON with the known report fields and heat rows.
        if request.url==urljoin(base_url, '/api/engine/records'):
            fields={'id','kind','title','subtitle','status','country','source','when','until','lon','lat'}
            try:
                payload=json.loads(request.post_data_buffer)
                if (set(payload)=={'rows'} and payload['rows'] and
                    all(set(row)<=fields and row['kind']=='heat' for row in payload['rows'])
                    and 'data:image' not in request.post_data and len(request.post_data_buffer)<4096):return
            except (TypeError,ValueError,KeyError):pass
        state['posts'].append(request.url)
    p.on('request',check_request)
    p.route('**/api/**', provider(state))
    p.goto(base_url + '#imagery')
    p.wait_for_selector('#app[data-ready="1"]')
    expect(p.locator('#imView canvas').first).to_be_visible(timeout=6000)
    return p, state, errors

def painted(p, sel='#imView canvas'):
    return p.locator(sel).first.evaluate("""c=>{const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
        let n=0;for(let i=0;i<d.length;i+=400)if(d[i]+d[i+1]+d[i+2]>120)n++;return n}""")

def test_mosaic_loads_from_gibs_proxy(browser, base_url):
    p, state, errors = open_tab(browser, base_url)
    yesterday = (datetime.now(timezone.utc).date() - timedelta(days=1)).isoformat()
    expect(p.locator('#imDate')).to_have_value(yesterday)
    p.wait_for_function("document.querySelector('#imView').dataset.state==='ready'", timeout=5000)
    assert state['tiles'] and all(f'/api/imagery/noaa21/{yesterday}/7/' in u for u in state['tiles'])
    assert p.locator('#imLayer option').evaluate_all('o=>o.map(x=>x.value)') == ['noaa21', 'noaa20', 'aqua', 'swir', 'snow']
    assert painted(p) > 50
    p.locator('#imLayer').select_option('noaa20')
    p.wait_for_function("document.querySelector('#imView').dataset.state==='ready'")
    assert any('/api/imagery/noaa20/' in u for u in state['tiles'])
    expect(p.locator('#imCredit')).to_contain_text('GIBS')
    assert not errors, errors
    p.context.close()

def test_failed_imagery_says_why(browser, base_url):
    p, state, errors = open_tab(browser, base_url, tile_error=(502, 'NASA GIBS did not answer: timed out'))
    p.wait_for_function("document.querySelector('#imView').dataset.state==='empty'", timeout=6000)
    expect(p.locator('#imStatus')).to_contain_text('NASA GIBS did not answer: timed out')
    assert not errors, errors
    p.context.close()

def test_sensor_detections_marked_on_image(browser, base_url):
    p, state, errors = open_tab(browser, base_url)
    marks = p.locator('.imMark[data-source=sensor]')
    expect(marks).to_have_count(1, timeout=4000)
    expect(marks.first).to_contain_text('Heat')
    assert not errors, errors
    p.context.close()

def test_read_image_marks_and_corroborates(browser, base_url):
    p, state, errors = open_tab(browser, base_url)
    p.locator('#imRead').click()
    expect(p.locator('#imDetail')).to_contain_text('RGB 70 · 110 · 60')
    expect(p.locator('#imSummary')).to_contain_text('Mean brightness 98/255')
    p.locator('.imMark[data-source=sensor]').first.click()
    expect(p.locator('#imDetail')).to_contain_text('1 heat detection')
    p.locator('#imView').click(position=dict(x=85,y=95))
    expect(p.locator('#imDetail')).to_contain_text('No sensor match')
    p.keyboard.press('ArrowRight')
    assert not state['posts'] and not errors
    p.context.close()

def test_change_map_and_export(browser, base_url):
    earlier=(datetime.now(timezone.utc).date()-timedelta(days=8)).isoformat()
    p, state, errors = open_tab(browser,base_url,before=earlier)
    p.click('#imCompare')
    p.click('#imDiff')
    expect(p.locator('#imSummary')).to_contain_text('100.0% changed')
    expect(p.locator('#imSwipe')).to_be_hidden()
    p.click('#imRead')
    expect(p.locator('#imDetail')).to_contain_text('RGB 40 · 60 · 90')
    with p.expect_download() as dl:
        p.click('#imExport')
    record=json.loads(dl.value.path().read_text())
    assert record['source']['earlier']==earlier
    assert record['scan']['changed']==record['scan']['paired']>0
    assert record['sample']['delta']==40
    p.click('#imDiff')
    expect(p.locator('#imSwipe')).to_be_visible()
    p.locator('#imLayer').select_option('aqua')
    expect(p.locator('#imExport')).to_be_disabled()
    assert not state['posts'] and not errors
    p.context.close()

def test_stale_tiles_cannot_replace_local_file(browser, base_url):
    p, state, errors=open_tab(browser,base_url)
    pending=[]
    p.route('**/api/imagery/aqua/**',lambda r:pending.append(r))
    p.locator('#imLayer').select_option('aqua')
    p.wait_for_timeout(100)
    p.locator('#imFile').set_input_files(dict(name='field.png',mimeType='image/png',buffer=png(12,60,182,32)))
    expect(p.locator('#imBack')).to_be_visible()
    assert pending
    for route in list(pending):route.fulfill(body=TILE_AFTER,content_type='image/png')
    p.click('#imRead')
    expect(p.locator('#imDetail')).to_contain_text('RGB 12 · 60 · 182')
    assert not errors and not state['posts']
    p.context.close()

def test_invalid_local_file(browser,base_url):
    p,state,errors=open_tab(browser,base_url)
    p.locator('#imFile').set_input_files(dict(name='field.png',mimeType='image/png',buffer=b'bad file'))
    expect(p.locator('#imSummary')).to_contain_text('could not be opened')
    assert not errors and not state['posts']
    p.context.close()

def test_before_after_swipe(browser, base_url):
    p, state, errors = open_tab(browser, base_url)
    p.wait_for_function("document.querySelector('#imView').dataset.state==='ready'")
    p.locator('#imCompare').click()
    before = p.locator('#imBefore').input_value()
    state['before'] = before
    p.locator('#imBefore').dispatch_event('change')
    swipe = p.locator('#imSwipe')
    expect(swipe).to_be_visible()
    expect(swipe).to_have_attribute('aria-valuenow', '50')
    swipe.focus(); p.keyboard.press('ArrowLeft'); p.keyboard.press('ArrowLeft')
    assert int(swipe.get_attribute('aria-valuenow')) < 50
    p.wait_for_function(f"document.querySelector('#imView').dataset.before==='ready'")
    assert any(f'/{before}/' in u for u in state['tiles'])
    assert not errors, errors
    p.context.close()

def test_own_image_is_read_without_cross_check(browser, base_url, tmp_path):
    p, state, errors = open_tab(browser, base_url)
    f = tmp_path / 'drone.png'
    f.write_bytes(png(120, 120, 120, 64))
    p.locator('#imFile').set_input_files(str(f))
    expect(p.locator('#imSummary')).to_contain_text('Local preview only')
    assert not state['posts']
    p.locator('#imRead').click()
    expect(p.locator('#imDetail')).to_contain_text('RGB 120 · 120 · 120')
    expect(p.locator('#imDetail')).to_contain_text('location unknown')
    expect(p.locator('#imSource')).to_be_hidden()
    p.click('#imBack')
    expect(p.locator('#imSource')).to_be_visible()
    assert not state['posts']
    assert not errors, errors
    p.context.close()

def test_missing_imagery_is_explained(browser, base_url):
    p, state, _ = open_tab(browser, base_url, no_tiles=True)
    expect(p.locator('#imView')).to_have_attribute('data-state', 'empty', timeout=6000)
    expect(p.locator('#imStatus')).to_contain_text('No imagery')
    p.context.close()

def test_privacy_rule_is_visible(browser, base_url):
    p, _, _ = open_tab(browser, base_url)
    expect(p.locator('#inspector')).to_contain_text('People are never marked')
    p.context.close()

@pytest.mark.parametrize('width', [320, 390, 640, 1100])
def test_layout_fits(browser, base_url, width):
    p, _, errors = open_tab(browser, base_url, width=width, height=840)
    assert p.evaluate("document.querySelector('#lab').scrollWidth<=innerWidth")
    box = p.locator('#imView').bounding_box()
    assert box['width'] > min(300,width-35) and box['height'] > 280
    assert not errors, errors
    p.context.close()

def test_reading_animation_is_smooth(browser, base_url):
    p, state, _ = open_tab(browser, base_url, probe=True)
    p.wait_for_function("document.querySelector('#imView').dataset.state==='ready'")
    mark = p.evaluate('[performance.now(), __lt.length]')
    p.locator('#imRead').click()
    expect(p.locator('#imStats')).to_be_visible(timeout=5000)
    p.wait_for_timeout(1200)
    fr = p.evaluate(f"(()=>{{const f=__fr.filter(t=>t>{mark[0]});const d=[];for(let i=1;i<f.length;i++)d.push(f[i]-f[i-1]);return d}})()")
    long = p.evaluate(f"__lt.slice({mark[1]}).filter(e=>e.d>50).map(e=>Math.round(e.d))")
    assert p95(fr) <= 34, f'frame p95 {p95(fr):.1f}'
    assert not long, long
    p.context.close()

def test_threshold_and_ruler(browser,base_url):
    earlier=(datetime.now(timezone.utc).date()-timedelta(days=8)).isoformat()
    p,state,errors=open_tab(browser,base_url,before=earlier)
    p.click('#imCompare')
    p.click('#imDiff')
    p.locator('#imThreshold').press('End')
    expect(p.locator('#imSummary')).to_contain_text('0.0% changed by ≥192')
    p.click('#imRead')
    p.click('#imRuler')
    expect(p.locator('#imMeasure')).to_contain_text('second point')
    p.locator('#imView').click(position={'x':120,'y':110})
    expect(p.locator('#imLine')).to_be_visible()
    with p.expect_download() as dl:p.click('#imExport')
    saved=json.loads(dl.value.path().read_text())
    assert saved['scan']['threshold']==192 and saved['scan']['changed']==0
    assert 20<saved['measurement']['km']<900
    p.click('#imRuler')
    expect(p.locator('#imMeasure')).to_be_hidden()
    assert not errors
    p.context.close()

def test_missing_earlier_image_allows_recovery(browser,base_url):
    p,state,errors=open_tab(browser,base_url)
    p.click('#imRead')
    state['no_tiles']=True
    p.click('#imCompare')
    expect(p.locator('#imSummary')).to_contain_text('Earlier image unavailable')
    expect(p.locator('#imDiff')).to_be_disabled()
    expect(p.locator('#imSwipe')).to_be_hidden()
    state['no_tiles']=False
    p.click('#imCompare')
    p.click('#imCompare')
    expect(p.locator('#imDiff')).to_be_enabled()
    assert not errors
    p.context.close()

def test_contrast_preserves_samples(browser,base_url):
    p,state,errors=open_tab(browser,base_url)
    p.click('#imRead')
    p.route('**/api/imagery/swir/**',lambda r:r.fulfill(body=TILE_AFTER if int(r.request.url.split('/')[-1])%2 else TILE_BEFORE,content_type='image/png'))
    p.locator('#imLayer').select_option('swir')
    p.click('#imEnhance')
    expect(p.locator('#imBands')).to_contain_text('M11 / I2 / I1')
    expect(p.locator('#imOutput')).to_be_visible()
    p.click('#imRead')
    assert p.locator('#imDetail').inner_text().find('RGB 70 · 110 · 60')>=0 or 'RGB 40 · 60 · 90' in p.inner_text('#imDetail')
    p.click('#imEnhance')
    expect(p.locator('#imOutput')).to_be_hidden()
    assert not errors
    p.context.close()
