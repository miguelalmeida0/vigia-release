"""Operations regressions using isolated browser contexts and a temporary event store."""
import json, time, pytest
from pathlib import Path
from playwright.sync_api import expect
import rooms

def test_room_conflicts_and_rollback(tmp_path,monkeypatch):
    monkeypatch.setattr(rooms,'DB',tmp_path/'events')
    area=json.loads((Path(__file__).resolve().parents[1]/'rhine.json').read_text())['case']
    plan=dict(pin=area['pin'],label='test',radius=1,growth=1,demand=4,limit=60,service='Emergency',close=True,delay=30)
    first=dict(kind='open',actor='A',area=area,plan=plan)
    def write(v,e):
        return rooms.exchange(dict(room='f'*48,version=v,event=e))
    with pytest.raises(ValueError):
        write(0,dict(**first,history=[dict(kind='accept',site=10,actor='A',note='test',ttl=15,service='Emergency')]))
    assert write(0,None)[0]==404
    at=int(time.time()*1000)-3600000
    entry=dict(kind='handover',actor='A',to='B',note='Verify',at=at,ttl=15)
    assert write(0,dict(**first,at=at,history=[entry]))[1]['events'][1]['at']==at
    assert write(1,entry)[0]==409
    with pytest.raises(ValueError):write(2,dict(kind='ack',actor='C',ref=2))
    assert write(2,dict(kind='ack',actor='B',ref=2))[1]['version']==3
    with pytest.raises(ValueError):write(3,dict(kind='ack',actor='B',ref=2))
    assert write(3,dict(kind='done',actor='B',ref=2))[1]['version']==4

def test_command_flow(browser,base_url,tmp_path,monkeypatch):
    monkeypatch.setattr(rooms,'DB',tmp_path/'events')
    offline=[False]
    def api(route):
        if route.request.url.endswith('/room') and not offline[0]:
            status,data=rooms.exchange(route.request.post_data_json)
            return route.fulfill(status=status,json=data)
        route.fulfill(status=503,json={})
    def desk():
        p=browser.new_page(reduced_motion='reduce')
        p.set_default_timeout(7000)
        p.route('**/api/**',api)
        p.goto(base_url)
        p.locator('#moreNav').click()
        p.locator('#operations').click()
        expect(p.locator('.opWarn').first).to_contain_text('3 of 4')
        return p
    def click(a):p.locator('#command button[data-op="'+a+'"]').first.click()
    def choose(key,v):
        p.locator('[data-field=op-'+key+']').click()
        p.get_by_role('option',name=v,exact=True).click()
    def submit(form,**kw):
        f=p.locator('form[data-act='+form+']')
        for k,v in kw.items():f.locator('[name='+k+']').fill(v)
        if form=='verify':f.locator('input[required][type=checkbox]').check()
        f.locator('button.primary').click()
    p=one=desk()
    for a in ('plus','minus','fit','cells','cells','network','network','play','play','time:0'):click(a)
    expect(p.locator('.opWarn')).to_contain_text('3 paths within')
    click('time:30');click('route:3');click('care')
    submit('verify',places='12',note='Exercise')
    click('page:Decision')
    expect(p.locator('.opBody')).to_contain_text('Proposed split')
    click('record');submit('decision',note='Call again')
    click('time:60')
    expect(p.locator('.opBody')).to_contain_text('Reconfirm intake')
    click('time:30');click('care');choose('status','Service suspended')
    submit('verify',note='Exercise outage')
    click('page:Decision')
    expect(p.locator('.opMetrics')).to_contain_text('9,211')
    expect(p.locator('.opBody')).to_contain_text('Review required')
    click('page:Exchange');choose('locale','FR')
    p.locator('#capFile').set_input_files(dict(name='cap.xml',mimeType='application/xml',buffer=b'<alert><identifier>X</identifier><sender>Desk</sender><sent>2026-01-01T04:00:00+02:00</sent><msgType>Alert</msgType><info><event>Flood</event></info><info><language>fr</language><event>Crue</event><severity>Severe</severity></info></alert>'))
    expect(p.locator('.opBody')).to_contain_text('02:00:00.000Z')
    with p.expect_download() as dl:click('brief')
    body=dl.value.path().read_text()
    assert 'Crue' in body and 'Exercice' in body
    click('page:Team');choose('type','Hand over case');submit('task',to='Echo',note='Recheck bridge')
    click('share');click('publish')
    code=p.locator('#command input[readonly]').input_value()
    click('dismiss')
    p=two=desk()
    click('share');submit('identity',actor='Echo')
    click('share');submit('join',code=code)
    expect(p.locator('.opBody')).to_contain_text('Exercise outage')
    offline[0]=True
    click('ack:6')
    expect(p.locator('.opMessage')).to_contain_text('Save failed')
    offline[0]=False
    click('ack:6');click('done:6')
    expect(one.locator('.opBody')).to_contain_text('Completed',timeout=12000)
    click('export');click('exit')
    expect(p.locator('#command')).not_to_be_visible()
    one.close();two.close()

def test_room_http(tmp_path,monkeypatch):
    from http.client import HTTPConnection
    from http.server import ThreadingHTTPServer
    from threading import Thread
    from serve import App
    monkeypatch.setattr(rooms,'DB',tmp_path/'rooms')
    case=json.loads((Path(__file__).resolve().parents[1]/'rhine.json').read_text())['case']
    plan=dict(pin=case['pin'],label='test',radius=1,growth=1,demand=4,limit=60,service='Emergency',close=True,delay=30)
    server=ThreadingHTTPServer(('127.0.0.1',0),App)
    Thread(target=server.serve_forever,daemon=True).start()
    try:
        def request(event,version=0,room='a'*48):
            c=HTTPConnection(*server.server_address,timeout=3)
            c.request('POST','/api/room',json.dumps(dict(event=event,version=version,room=room)),{'Content-Type':'application/json'})
            response=c.getresponse()
            assert response.getheader('Cache-Control')=='no-store'
            data=json.loads(response.read())
            c.close()
            return response.status,data
        assert request(dict(kind='open',actor='Test',area=case,plan=plan))[0]==200
        assert request(None,room='b'*48)[0]==404
        assert request(dict(kind='plan',actor='Test',plan={**plan,'limit':'<img>'}),1)[0]==400
        assert request(None,1)[1]['events']==[]
        assert request(dict(kind='accept',site=1,actor='Test',note='Exercise',ttl=60,service='Emergency',places=3),1)[0]==200
        assert request(None,1)[1]['events'][0]['places']==3
    finally:
        server.shutdown()
        server.server_close()

def test_europe_builder(browser,base_url):
    p=browser.new_page(viewport=dict(width=390,height=844),reduced_motion='reduce')
    p.set_default_timeout(8000)
    def api(r):
        if '/hospitals/around/' in r.request.url:
            return r.fulfill(json={'items':[dict(id='x',name='Test Hospital',category='Hospital',lat=59.93,lon=10.74),dict(id='y',name='Dental clinic',category='Hospital',lat=59.94,lon=10.77)]})
        if '/ops/journey/' in r.request.url:
            return r.fulfill(json=dict(minutes=5,snap=2,km=3,at='2026-01-02T03:04:00Z',line=[[10.746,59.912],[10.742,59.92],[10.74,59.93]]))
        r.fulfill(status=503,json={})
    p.route('**/api/**',api)
    p.goto(base_url+'#operations')
    p.locator('[data-op=locations]').click()
    key=p.locator('#locations input')
    key.fill('Umea')
    expect(p.locator('[data-geo=city]').first).to_contain_text('Umeå')
    key.fill('59.91273, 10.74609')
    expect(p.locator('[data-geo=city]').first).to_contain_text('Coordinate')
    key.fill('Oslo')
    p.locator('[data-geo=city]').first.click()
    expect(p.locator('#locations input:checked')).to_have_count(1)
    p.locator('[data-geo=paths]').click()
    p.locator('[data-geo=open]').click()
    expect(p.locator('.opMapTitle')).to_contain_text('Oslo')
    expect(p.locator('.opTrip')).to_have_count(1)
    expect(p.locator('.opMetrics b').first).to_have_text('—')
    assert p.evaluate('document.querySelector(".opHead").scrollWidth<=innerWidth+1')
    p.locator('[data-op=share]').click()
    p.locator('[data-op=previous]').click()
    expect(p.locator('.opTrip')).to_have_count(4)
    p.close()

def test_offline_blackout(browser,base_url,tmp_path,monkeypatch):
    monkeypatch.setattr(rooms,'DB',tmp_path/'events')
    p=browser.new_page(viewport=dict(width=1430,height=900),reduced_motion='reduce')
    p.set_default_timeout(7000)
    def api(route):
        if route.request.url.endswith('/room'):
            status,data=rooms.exchange(route.request.post_data_json)
            return route.fulfill(status=status,json=data)
        route.fulfill(status=503,json={})
    p.route('**/api/**',api)
    p.goto(base_url+'#operations')
    p.locator('.opRail nav [data-op="page:Drill"]').click()
    def click(action):p.locator('#command button[data-op="'+action+'"]').first.click()
    def download(action,path):
        with p.expect_download() as dl:click(action)
        dl.value.save_as(tmp_path/path)
    download('receiver','desk.html')
    q=browser.new_page(offline=True)
    q.set_default_timeout(5000)
    q.goto((tmp_path/'desk.html').as_uri())
    expect(q.locator('#file')).to_be_enabled()
    key=q.locator('input[readonly]').input_value()
    p.locator('[name=key]').fill(key)
    p.locator('[value=Paired]').click()
    download('challenge:2','challenge.json')
    q.locator('#file').set_input_files(tmp_path/'challenge.json')
    with q.expect_download() as dl:q.get_by_text('Acknowledged',exact=True).click()
    dl.value.save_as(tmp_path/'receipt.json')
    receipt=json.loads((tmp_path/'receipt.json').read_text())
    bad={**receipt,'result':'Unable to relay'}
    p.locator('[data-reply]').set_input_files(dict(name='fake.json',mimeType='application/json',buffer=json.dumps(bad).encode()))
    expect(p.locator('.opMessage')).to_contain_text('rejected')
    p.locator('[data-reply]').set_input_files(tmp_path/'receipt.json')
    expect(p.locator('.opBody article')).to_contain_text('On time')
    expect(p.locator('[data-reply]')).to_have_count(0)
    click('page:Decision')
    expect(p.locator('.drillSummary')).to_contain_text('On time')
    expect(p.locator('.opBody')).to_contain_text('0 reported places')
    click('share');click('publish')
    code=p.locator('#command input[readonly]').input_value()
    events=rooms.exchange(dict(room=code,version=0))[1]['events']
    assert len(events)==3 and events[-1]['kind']=='receipt'
    with pytest.raises(ValueError):rooms.exchange(dict(room=code,version=3,event=events[-1]))
    click('dismiss');click('page:Drill')
    p.locator('[value=Solo]').click()
    click('sign:no');click('follow:4')
    expect(p.locator('form[data-act=task] [name=note]')).to_have_value('Retest #4 · Offline courier · Emergency · Nouvel Hôpital Civil')
    p.close();q.close()

def test_drill_deadline(browser,base_url):
    p=browser.new_page(viewport=dict(width=390,height=844),reduced_motion='reduce')
    p.set_default_timeout(7000)
    p.route('**/api/**',lambda r:r.fulfill(status=503,json={}))
    p.clock.install()
    p.goto(base_url+'#operations')
    p.locator('.opRail nav [data-op="page:Drill"]').click()
    p.locator('[value=Solo]').click()
    expect(p.locator('.drillClock')).to_be_visible()
    p.clock.fast_forward(121000)
    expect(p.locator('.opBody article')).to_contain_text('Deadline missed')
    expect(p.locator('button[data-op="follow:2"]')).to_be_visible()
    assert p.evaluate('document.querySelector(".opLayout").scrollWidth<=innerWidth+1')
    p.close()
