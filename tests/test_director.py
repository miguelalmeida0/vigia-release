"""Cross-workspace operator journeys. Only provider boundaries use fixtures."""
from datetime import datetime, timedelta, timezone
import json
import pytest
from playwright.sync_api import expect

@pytest.fixture
def operator(browser):
    p=browser.new_page(viewport=dict(width=1440,height=920),reduced_motion='reduce')
    p.set_default_timeout(3400)
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.add_init_script('window.print=()=>window.printed=true')
    p.route('**/api/**',lambda r:r.fulfill(status=503))
    yield p
    p.close()
    assert not errors

def start(p,url,route):
    p.goto(url+'#'+route)
    p.wait_for_selector('#app[data-ready="1"]',timeout=8000)
    def click(*selectors):
        for selector in selectors:
            p.locator(selector).first.click()
    return click

def test_watch_to_case(operator,base_url):
    p=operator
    c=start(p,base_url,'exercise')
    c('#zin','#zout','#zfit','#layBtn')
    for el in p.locator('.tg').all():
        el.click()
        el.click()
    p.keyboard.press('Escape')
    c('#openK')
    p.locator('#palin').fill('Portugal')
    c('[data-i]')
    p.keyboard.press('Escape')
    c('#focusPT','#watchBtn','#provenance','#desk .close','#earlier','#back','#livebtn','#watches')
    c('[data-open]','#watches','[data-stop]')
    expect(p.locator('[data-stop]')).to_have_count(0)
    c('#desk .close','#back','#focusPT','#addCase','#more','[data-page=cases]','[data-page=preview]','#printBtn')
    assert p.evaluate('window.printed===true')
    c('[data-page=cases]','[data-remove]','#create')
    p.locator('#name').fill('Incident team')
    p.locator('#notes').fill('Verify closures')
    c('#desk .close')
    p.reload()
    c('#more','[data-page=cases]')
    expect(p.locator('#name')).to_have_value('Incident team')
    expect(p.locator('#notes')).to_have_value('Verify closures')

def test_archive_replay(operator,base_url):
    p=operator
    c=start(p,base_url,'archive')
    c('#archivePlay','#archivePlay')
    groups=p.locator('[data-group]')
    for el in groups.all():el.click()
    groups.first.click()
    c('.record','#jumpStart','#jumpLater','#saveRecord','#recordBack')
    expect(p.locator('#caseBadge')).to_have_text('1')
    c('#more','[data-page=cases]','[data-item]')
    expect(p.locator('#recordBack')).to_be_visible()
    c('#recordBack','.brand')
    expect(p.locator('body')).to_have_attribute('data-view','live')

def test_source_recovery(operator,base_url):
    operator.add_init_script("localStorage.setItem('vigia-map','flat')")  # atmosphere controls
    p=operator
    now=datetime.now(timezone.utc)
    state='down'
    def respond(r):
        key=r.request.url.split('/')[-1]
        if state=='down':return r.fulfill(status=503)
        if state=='broken':return r.fulfill(body='<html>gateway</html>',content_type='text/html')
        if state=='lost':return r.abort('failed')
        if key=='civil': body='[]'
        else:
            body='latitude,longitude,acq_date,acq_time,confidence,satellite,frp\n'
            at=now-timedelta(minutes=20)
            body+=f'43,3,{at:%Y-%m-%d},{at:%H%M},n,{key},12\n'
        r.fulfill(json={'body':body,'at':now.isoformat()})
    p.route('**/api/source/{noaa20,noaa21,modis,civil}',respond)
    c=start(p,base_url,'thermal')
    expect(p.locator('#mode')).to_have_text('Offline')
    c('#gap','#gapsOnly')
    expect(p.locator('.feedrow:visible')).to_have_count(13)
    state='up'
    c('#recheck')
    expect(p.locator('#mode')).to_have_text('Current')
    expect(p.locator('.feedrow:visible')).to_have_count(9)
    c('#gapsOnly','#desk .close')
    for state in ['lost','broken','up']:
        c('#refreshNow')
        expect(p.locator('#refreshNow')).to_be_enabled()
        expect(p.locator('[data-kind=heat] b')).to_have_text('3')
        expect(p.locator('#mode')).to_have_text('Current' if state=='up' else 'Partial')
    c('#worldBtn','#hideWorld','#observe','#obsPlay','#obsSpeed','#obsNext','#obsPrev')
    if p.locator('#obsFull').is_visible():
        c('#obsFull')
        p.wait_for_function('document.fullscreenElement!==null')
        c('#obsFull')
    c('#obsExit','#pace','#laterEvent','#earlierEvent','#recordBack','#releaseBin')
    p.locator('#match').fill('missing123')
    c('#resetFilter')
    expect(p.locator('.record')).to_have_count(3)

def quakes(p):
    now=datetime.now(timezone.utc)
    rows=[dict(id=str(n),geometry=dict(coordinates=[-7.55+n*.001,40.33]),
        properties=dict(time=(now-timedelta(minutes=n*5+2)).isoformat(),depth=6,mag=3,
                        evtype='ke',flynn_region='PORTUGAL')) for n in range(29)]
    p.route('**/api/source/seismic',lambda r:r.fulfill(json=dict(at=now.isoformat(),body=json.dumps(dict(features=rows)))))
    return rows

def sites(p):
    now=datetime.now(timezone.utc).isoformat()
    def data(r):
        facilities=[dict(id='node/'+str(i),name='Hospital '+str(i),category='Hospital',
                     emergency='yes',lat=40.34+.002*i,lon=-7.55) for i in range(35)]
        r.fulfill(json=dict(at=now,sources=['Fixture'],partial=True,items=facilities))
    p.route('**/api/hospitals/**',data)
    p.route('**/api/ops/regional/**',lambda r:r.fulfill(json=dict(at=now,source='Test roads',live=True,items=[])))
    p.route('**/api/ops/traffic',lambda r:r.fulfill(json=dict(at=now,items=[],layers=3)))
    p.route('**/api/ops/journey/**',lambda r:r.fulfill(json=dict(km=3,minutes=9,snap=2,refs=['N 1'],line=[[-7.55,40.33],[-7.55,40.34]])))

def test_connection_investigation(operator,base_url):
    p=operator
    quakes(p)
    sites(p)
    c=start(p,base_url,'live')
    c('[data-kind=quake]','.record','#nextReport','#prevReport','.inspectLab','[data-tab=connections]')
    c('#collect','#pickRoot','#moreRoot','[data-choice]','#trail','#nextMatches','[data-pair]','#savePair','#returnMatches')
    expect(p.locator('#caseBadge')).to_have_text('2')
    c('.linkForm summary')
    p.locator('.linkForm input').fill('Central ward')
    c('.linkForm button','.linkForm summary','[data-unlink]')
    expect(p.locator('[data-unlink]')).to_have_count(0)
    c('#allAssets','[data-asset]','#attachAsset')
    with p.expect_download() as save:
        c('#briefAccess')
    assert 'Hospital' in save.value.path().read_text()
    c('#closeLab','#recordBack','#allLanes','#roadTrack')
    expect(p.locator('.trackNote')).to_contain_text('100 km')
    c('#roadTrack','[data-span]')
    p.locator('[data-bin]:enabled').first.press('Enter')
    expect(p.locator('#releaseBin')).to_be_visible()

def test_care_recovery(operator,base_url):
    p=operator
    c=start(p,base_url,'terrain')
    c('#overhead','#closer','#wider','#resetCam','#cloudPlay','#cloudPlay')
    c('#retryAccess','[data-ops=traffic]','#refreshOps','[data-ops=care]')
    expect(p.locator('#careRetry')).to_be_visible()
    sites(p)
    c('#careRetry','#moreCare')
    expect(p.locator('#impact summary')).to_have_count(35)
    c('#impact summary')
    p.get_by_label('Patients they can accept now').first.fill('9')
    p.get_by_label('Who confirmed it?').first.fill('Test source')
    c('[data-bed] button','#impact summary','[data-clear-bed]')
    expect(p.locator('[data-clear-bed]')).to_have_count(0)
    c('#impact summary','[data-drive]','[data-path]','#scenarioLink')
    with p.expect_download() as save:
        c('#opsExport')
    assert json.loads(save.value.path().read_text())['careCoverage']=='partial'
    c('[data-ops=overview]','#reviewAccess')
    expect(p.locator('[data-ops=care]')).to_have_attribute('aria-pressed','true')
    c('#leaveLab')
    expect(p.locator('#lab')).to_be_hidden()

def test_compare_drilldown(operator,base_url):
    p=operator
    now=datetime.now(timezone.utc)
    def stamp(n):return (now-timedelta(hours=n)).strftime('%Y-%m-%dT%H:00')
    def send(r,v):r.fulfill(json=dict(at=now.isoformat(),body=json.dumps(v)))
    p.route('**/api/source/stations',lambda r:send(r,dict(type='FeatureCollection',features=[dict(geometry=dict(type='Point',coordinates=[-8,39.6]),properties=dict(localEstacao='Station',idEstacao=1,temperatura=15,time=stamp(1)))])))
    p.route('**/api/history',lambda r:send(r,{stamp(h):{'1':{'temperatura':15-h}} for h in range(24)}))
    c=start(p,base_url,'compare')
    c('#eu','#plus','#minus','#pt')
    for el in p.locator('[data-layer]').all():
        el.click()
        el.click()
    c('#timePlay','#timePlay','[data-interval="6"]','#latestPair','#swapView')
    with p.expect_download() as save:
        c('#exportChanges')
    assert 'Station' in save.value.path().read_text()
    c('[data-station]')
    expect(p.locator('#twins')).to_be_visible()

def test_catalogue_recovery(operator,base_url):
    p=operator
    now=datetime.now(timezone.utc)
    def story(r):
        send=(now-timedelta(hours=1)).isoformat()
        body=f'<rss><channel><item><title>Example hospital reports data breach</title><link>https://therecord.media/item</link><pubDate>{send}</pubDate></item></channel></rss>'
        r.fulfill(json=dict(at=now.isoformat(),body=body))
    p.route('**/api/source/record',story)
    c=start(p,base_url,'live')
    c('#moreNav','#cyber','[data-slice]','#clearCy','[data-research="1"]')
    rows=[dict(cveID=f'CVE-2000-{i:04}',vendorProject='Example',product='Fixture',vulnerabilityName='Fixture',requiredAction='Review',knownRansomwareCampaignUse='Unknown',dateAdded=str(now.date()),dueDate=str(now.date())) for i in range(1,36)]
    p.route('**/api/defence',lambda r:r.fulfill(json=dict(at=now.isoformat(),release=now.isoformat(),items=rows)))
    c('#retryKev','#showMoreKev')
    expect(p.locator('.researchCard')).to_have_count(35)
    c('[data-research="2"]')
    p.locator('#watchForm input').fill('Example')
    c('#watchForm button','[data-mention]')
    expect(p.locator('#recordBack')).to_be_visible()
    c('button.toOps','[data-op="evidence:0"]')
    expect(p.locator('.opBody article')).to_contain_text('Example hospital')
    c('.opBody article button')
    expect(p.locator('.opCheck').first).to_contain_text('Link as context')
    expect(p.locator('.opBody')).not_to_contain_text('Last service check')
    c('.opX','#recordBack','#live','#moreNav','#analyze')
    expect(p.locator('#lab')).to_be_visible()

def test_training_and_core(operator,base_url):
    p=operator
    c=start(p,base_url,'live')
    c('#sources','[data-page=core]','#connect')
    expect(p.locator('#coreBody')).to_contain_text('Could not read records')
    c('#desk .close','#sources','[data-page=monitor]','[data-g]','[data-g]','[data-w]:visible','#back','#focusPT','[data-o]','#back','#sources','[data-page=fires]')
    expect(p.locator('#archivePlay')).to_be_visible()

def test_expand(operator,base_url):
    p=operator
    p.route('**/api/hospitals/**',lambda r:r.fulfill(json=dict(at=datetime.now(timezone.utc).isoformat(),items=[],sources=['Fixture'],partial=True)))
    c=start(p,base_url,'terrain')
    c('#reviewAccess','#extendCare')
    expect(p.locator('#radius')).to_have_value('50')
    expect(p.locator('#accessStatus')).to_contain_text('Partial care')

def test_road_expiry(operator,base_url):
    p=operator
    quakes(p)
    now=datetime.now(timezone.utc)
    at=now.isoformat()
    end=int(now.timestamp()*1000)+60000
    def roads(r):
        lat,lon=map(float,r.request.url.split('/')[-1].split(','))
        r.fulfill(json=dict(at=at,source='Fixture',live=True,items=[dict(name='Test',type='Closed',lat=lat,lon=lon,start=int(now.timestamp()*1000)-50000,end=end)]))
    p.route('**/api/ops/regional/**',roads)
    c=start(p,base_url,'live')
    c('#allLanes','#roadTrack')
    note=p.locator('.trackNote')
    expect(note).to_contain_text('1 start in')
    end-=70000
    c('#roadTrack','#roadTrack')
    expect(note).to_contain_text('0 starts')
    at='invalid'
    c('#roadTrack','#roadTrack')
    expect(note).to_contain_text('unavailable')
    at=now.isoformat()
    end+=70000
    c('#roadTrack','#roadTrack')
    expect(note).to_contain_text('1 start in')

def test_reading_during_arrival(operator,base_url):
    p=operator
    rows=quakes(p)
    c=start(p,base_url,'live')
    c('[data-kind=quake]','.record','#nextReport')
    expect(p.locator('.stepper small')).to_have_text('2 / 29')
    rows.insert(0,dict(rows[0],id='newest',properties=dict(rows[0]['properties'],time=datetime.now(timezone.utc).isoformat())))
    c('#sources','#recheck')
    expect(p.locator('.stepper small')).to_have_text('3 / 30')
    c('#desk .close','#prevReport')
    expect(p.locator('#records')).to_have_attribute('data-open-id','emsc-0')
