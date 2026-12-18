"""Buttons generated at runtime without literal IDs in the HTML."""
import struct
import zlib
from playwright.sync_api import expect
from test_director import operator, start, quakes, sites


def test_environment_controls(operator, base_url):
    operator.add_init_script("localStorage.setItem('vigia-map','flat')")  # atmosphere controls
    p = operator
    rows = quakes(p)
    rows.extend(dict(r, id=str(i+30)) for i,r in enumerate(rows[:18]*2))
    c = start(p, base_url, 'live')
    c('#worldBtn')
    for level in ('500 hPa', '850 hPa', '10 m'):
        p.get_by_role('button', name=level, exact=True).click()
        expect(p.get_by_role('button',name=level,exact=True)).to_have_attribute('aria-pressed','true')
        expect(p.locator('#levelLabel')).to_have_text('No grid')
    for button in p.locator('#strata button').all():
        button.click()
        expect(button).to_have_attribute('aria-pressed','false')
        button.click()
    for control in ('#solar', '#wind', '#useIR', '#eventMotion'):
        c(control, control)
    c('#hideWorld', '[data-kind=quake]', '#results .btn')
    expect(p.locator('#results .record')).to_have_count(65)
    c('.record', '.earthStudy header button', '.earthStudy header button', '.earthStudy summary')
    previous = p.locator('#records').get_attribute('data-open-id')
    c('.earthStudy details button')
    expect(p.locator('#records')).not_to_have_attribute('data-open-id',previous)
    c('#saveRecord','#more','[data-page=cases]','[data-remove]')
    p.get_by_role('button', name='Undo removal').click()
    expect(p.locator('[data-remove]')).to_have_count(1)
    c('#desk .close','#recordBack','#layBtn','#terrainHere')
    expect(p.locator('#labMain')).to_have_attribute('data-mode','terrain')


def test_terrain_pin(operator, base_url):
    p = operator
    # Uniform Terrarium RGB tile at 100 m.
    def chunk(tag, data):
        return struct.pack('>I',len(data))+tag+data+struct.pack('>I',zlib.crc32(tag+data))
    image = (b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',256,256,8,2,0,0,0))+
             chunk(b'IDAT',zlib.compress((b'\0'+bytes([128,100,0])*256)*256))+chunk(b'IEND',b''))
    p.route('**/api/dem/**',lambda r:r.fulfill(body=image,content_type='image/png'))
    sites(p)
    start(p,base_url,'terrain')
    expect(p.locator('#landStats')).to_contain_text('100 m', timeout=10000)
    pin = p.locator('.hospitalPin:visible').first
    name = pin.get_attribute('title').split(' · ')[0]
    pin.click()
    expect(p.locator('.selectionNote')).to_contain_text(name)


def test_every_monitor_provider_recovers(operator, base_url):
    from datetime import datetime, timedelta, timezone
    import json
    p = operator
    now = datetime.now(timezone.utc)
    at = now.isoformat()
    recent = now - timedelta(minutes=10)
    ago = recent.isoformat()
    station = dict(name='Test', country='DE', code='TEST', lon=9, lat=49, temp=15, wind=5, when=ago)
    hosts = {'record':'therecord.media','bc':'www.bleepingcomputer.com','hn':'thehackernews.com'}
    products = dict(
        aviation=[station], models=[dict(station,code='CITY')],
        warnings=[dict(startTime=ago,endTime=(now+timedelta(hours=1)).isoformat(),awarenessTypeName='Rain',awarenessLevelID='yellow',idAreaAviso='PTO')],
        stations=dict(type='FeatureCollection',features=[dict(geometry=dict(type='Point',coordinates=[-8,39.6]),properties=dict(localEstacao='Station',idEstacao=1,temperatura=15,time=recent.strftime('%Y-%m-%dT%H:00')))]),
        seismic=dict(features=[dict(id='1',geometry=dict(coordinates=[-8,40]),properties=dict(time=ago,evtype='ke',flynn_region='PORTUGAL',mag=3))]),
        civil=[], alerts=dict(items=[],available=['SE'],missing=[]))
    phase='offline'
    seen=set()
    def provider(r):
        key=r.request.url.split('/')[-1]
        seen.add(key)
        if phase=='offline':
            return r.fulfill(status=503)
        if key in hosts:
            text=f'<rss><channel><item><title>Hospital reports data breach</title><link>https://{hosts[key]}/article</link><pubDate>{ago}</pubDate></item></channel></rss>'
        elif key in products:
            text=json.dumps(products[key])
        else:
            text='latitude,longitude,acq_date,acq_time,confidence,satellite,frp\n'
            text+=f'43,3,{recent:%Y-%m-%d},{recent:%H%M},n,{key},12\n'
        r.fulfill(json=dict(at=at,body=text))
    p.route('**/api/source/*',provider)
    c=start(p,base_url,'live')
    c('#sources')
    for phase, status in [('offline','Unavailable'),('online','Received'),('offline','Last good'),('online','Received')]:
        if seen and status!='Unavailable':
            seen.clear()
            c('#recheck')
        expect(p.locator('#recheck')).to_be_enabled()
        expect(p.locator(f'.feedrow[data-health="{status}"]')).to_have_count(13)
        assert len(seen)==13
    del products['alerts']['missing']
    c('#recheck')
    expect(p.locator('#recheck')).to_be_enabled()
    expect(p.locator('.feedrow[data-health="Last good"]')).to_have_count(1)
    products['alerts']['missing']=[]
    c('#recheck')
    expect(p.locator('.feedrow[data-health="Received"]')).to_have_count(13)


def test_terrain_notice_validity(operator,base_url):
    from datetime import datetime, timedelta, timezone
    p=operator
    now=datetime.now(timezone.utc)
    items=[dict(name=name,lat=40.33,lon=-7.55,note='Test',type='Works',start=(now-timedelta(hours=1)).isoformat(),end=end)
           for name,end in [('Expired works',(now-timedelta(seconds=5)).isoformat()),('Open works',(now+timedelta(hours=1)).isoformat())]]
    p.route('**/api/ops/traffic',lambda r:r.fulfill(json=dict(at=now.isoformat(),layers=3,items=items)))
    c=start(p,base_url,'terrain')
    c('[data-ops=traffic]')
    expect(p.locator('#impact')).to_contain_text('Open works')
    expect(p.locator('#impact')).not_to_contain_text('Expired works')
