"""Explore real UI with time-relative, isolated source products."""
import json
from datetime import datetime,timedelta,timezone
from playwright.sync_api import expect

def test_station_graph_and_compare(browser,base_url):
    p=browser.new_page(viewport={"width":1280,"height":850},reduced_motion="reduce")
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    now=datetime.now(timezone.utc)
    def iso(h):return (now-timedelta(hours=h)).strftime('%Y-%m-%dT%H:00')
    def send(r,data):r.fulfill(json={'body':json.dumps(data),'at':now.isoformat()})
    def provider(r):
        if not r.request.url.endswith('/stations'):return r.fulfill(status=503)
        send(r,dict(type='FeatureCollection',features=[dict(geometry=dict(type='Point',coordinates=[-8+i*.1,39.6]),properties=dict(localEstacao='Station '+str(i),idEstacao=i+1,temperatura=15,time=iso(0))) for i in range(2)]))
    p.route('**/api/source/*',provider)
    p.route('**/api/history',lambda r:send(r,{iso(h):{'1':{'temperatura':15-h},'2':{'temperatura':-99}} for h in range(24)}))
    p.goto(base_url+'#compare')
    expect(p.locator('[data-interval]')).to_have_count(24)
    expect(p.locator('[data-delta]')).to_have_count(1)
    expect(p.locator('[data-delta]')).to_contain_text('+6.0')
    p.locator('[data-delta]').click()
    expect(p.locator('[data-hist]')).to_have_count(24)
    p.locator('[data-hist="19"]').click()
    expect(p.locator('[data-delta]')).to_contain_text('+4.0')
    p.locator('[data-go="connections"]').click()
    expect(p.locator('#edgeHint')).to_contain_text('Within 25 km')
    p.locator('#net [data-node]').last.click()
    expect(p.locator('#nodeInfo')).to_contain_text('Station 1')
    p.locator('[data-go=record]').click()
    expect(p.locator('#records h2')).to_contain_text('Station 1')
    p.locator('#saveRecord').click()
    p.locator('#more').click()
    p.locator('[data-page=cases]').click()
    p.locator('#caseGraph').click()
    p.locator('.linkForm summary').click()
    p.locator('.linkForm input').fill('Example org')
    p.locator('.linkForm form button').click()
    expect(p.locator('#net')).to_contain_text('Example org')
    p.locator('#closeLab').click()
    expect(p.locator('#desk[data-page=cases]')).to_be_visible()
    with p.expect_download() as save:p.locator('#export').click()
    assert 'Analyst annotation · Organization · Example org' in save.value.path().read_text()
    assert not errors
    p.close()

def test_offline_analysis(browser,base_url):
    p=browser.new_page(viewport={"width":390,"height":844})
    p.route('**/api/**',lambda r:r.fulfill(status=503))
    p.goto(base_url+'#terrain')
    expect(p.locator('#landStatus')).to_contain_text('unavailable',timeout=12000)
    p.locator('[data-tab=compare]').click()
    expect(p.locator('#historyState')).to_contain_text('unavailable')
    expect(p.locator('#changeList')).to_contain_text('—')
    assert p.locator('#lab').evaluate('el=>el.scrollWidth<=el.clientWidth')
    p.keyboard.press('Escape')
    expect(p.locator('#lab')).not_to_be_visible()
    p.close()
