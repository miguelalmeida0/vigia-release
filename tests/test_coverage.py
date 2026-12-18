"""Small exact networks and browser tests. No patient information or live routing in fixtures."""
import json
from pathlib import Path
import pytest
from playwright.sync_api import expect
import care

SRC = Path(__file__).resolve().parents[1]
UK = ['Невідкладна допомога «Добробут»','Київська обласна клінічна лікарня №1',
      'Київська міська клінічна лікарня №12','Пологовий будинок №5']
EN = ['Dobrobut Urgent Care','Kyiv Regional Clinical Hospital No. 1',
      'Kyiv City Clinical Hospital No. 12','Maternity Hospital No. 5']


def test_reach_network(browser):
    p=browser.new_page()
    p.add_script_tag(path=str(SRC/'reach.js'))
    # A and B are closest to the origin. C reaches a different, more populous neighbourhood.
    p.evaluate("""()=>{
      const v=[[0,50],[.003,50],[.006,50],[.009,50],[.05,50],[.053,50]];
      window.sample={origin:v[0],vertices:v,ways:[[1,[0,1,2,3]],[1,[4,5]]],
        cells:[[0,50,21],[.006,50,8],[.05,50,72],[.06,50.02,6],[.04,50,null]],
        sites:[1,3,5].map(i=>({id:'s'+i,lon:v[i][0],lat:50}))};
      window.testNet=reachNetwork(sample)
    }""")
    assert p.evaluate("testNet.path(1,0)")==[]  # no wrong-way travel
    assert len(p.evaluate('testNet.path(0,1)'))==4
    assert p.evaluate('testNet.result.unknown')==6
    assert p.evaluate('testNet.result.missing')==1
    score=p.evaluate("reachRank(testNet.result,2,'served')")
    assert score['total']==101 and score['nearest']['served']==29
    assert score['rows'][0]['ids']==[1,2] and score['rows'][0]['served']==101
    assert p.evaluate("reachRank(testNet.result,2,'backup').rows[0].backup")==21
    assert p.evaluate("reachRank(testNet.result,2,'served',0).rows[0].served")==93
    assert p.evaluate("reachRank(testNet.result,2,'served',-1,false,[2]).rows[0].served")==29
    # A more populous district looks better in aggregate but eight residents lose all access.
    locked=p.evaluate("reachRank(testNet.result,2,'served',0)")
    assert [locked['rows'][i]['lost'] for i in locked['frontier']]==[8,0]
    assert [locked['rows'][i]['served'] for i in locked['frontier']]==[93,29]
    assert score['rows'][score['frontier'][-1]]['served']==101
    assert p.evaluate("reachNetwork({...sample,cut:[.0045,50]}).path(0,1)")==[]
    assert p.evaluate("reachNetwork({...sample,cut:[.0045,50]}).path(1,1)")
    assert p.evaluate("reachRank(testNet.result,2,'served',-1,true)") is None
    p.close()


def test_directory_languages_and_numbers(browser):
    p=browser.new_page()
    p.add_script_tag(path=str(SRC/'names.js'))
    names=UK+['Львівська обласна клінічна лікарня № 23','Γενικό Νοσοκομείο Αθηνών',
              'Szpital Kliniczny Dzieciątka Jezus','Hôpital de Hautepierre','Universitätsklinikum Dresden',
              'Ullevål sykehus','Hospital de São José - Consultas Externas','Пологовий будинок №12']
    expected=EN+['Lviv Regional Clinical Hospital No. 23','Athens General Hospital',
                 'Dzieciątka Jezus Clinical Hospital','Hautepierre Hospital','Dresden University Hospital',
                 'Ullevål Hospital','São José Hospital · Outpatient Clinic','Maternity Hospital No. 12']
    assert p.evaluate('rows=>rows.map(h=>VigiaNames.name(h))',names)==expected
    assert p.evaluate("VigiaNames.name({name:'Лікарня №2',names:{en:'Wrong 12'}})")=='Hospital No. 2'
    assert p.evaluate("VigiaNames.name({name:'Лікарня №2',names:{en:'City Hospital 2'}})")=='City Hospital 2'
    assert p.evaluate("VigiaNames.place({name:'Поділ','name:en':'Podil'})")=='Podil'
    assert p.evaluate("VigiaNames.resolve('ქალაქი').method")=='Romanized name'
    assert p.evaluate("VigiaNames.name('Пологовий будинок №5','PT')")=='Maternidade n.º 5'
    p.close()


def fixtures(p,missing):
    def api(r):
        url=r.request.url
        points=[[30.50,50.456],[30.51,50.456],[30.52,50.456],[30.53,50.456]]
        if '/hospitals/around/' in url:
            return r.fulfill(json={'items':[dict(name=UK[i],category='Hospital',lat=y,lon=x,
                 id=str(i),emergency='yes' if i<2 else 'unknown') for i,(x,y) in enumerate(points)]})
        if '/ops/journey/' in url:
            lat,lon=map(float,url.split('/')[-1].split(','))
            return r.fulfill(json={'line':[[30.5238,50.45466],[lon,lat]],'at':'2026-01-02T03:04:00Z','minutes':12,'snap':3,'km':4})
        if '/ops/surface/' in url and not missing[0]:
            return r.fulfill(json={'vertices':points,'ways':[[0,[0,1,2,3]]],'at':'2026-01-02T12:10:00Z'})
        if '/ops/cells/' in url:
            return r.fulfill(json=[[*xy,1000+i] for i,xy in enumerate(points)])
        r.fulfill(status=503,json={})
    p.route('**/api/**',api)


def test_translated_operations_preserve_sources(browser,base_url):
    p=browser.new_page(reduced_motion='reduce')
    p.set_default_timeout(10000)
    fixtures(p,[False])
    p.goto(base_url+'#operations')
    def click(act):p.locator('button[data-op="'+act+'"]').first.click()
    click('locations')
    p.locator('#locations input').fill('Kyiv')
    p.locator('[data-geo=city]').first.click()
    expect(p.locator('.geoList')).to_contain_text(EN[0])
    model=p.locator('[data-geo=paths]')
    model.hover()
    ratio=model.evaluate(r'''e => {
      const luminance = value => {
        const [r,g,b] = value.match(/\d+/g).map(Number).map(n=>n/255).map(t=>t<=0.04045?t/12.92:((t+0.055)/1.055)**2.4);
        return .2126*r+.7152*g+.0722*b+.05;
      };
      const style=getComputedStyle(e), q=luminance(style.color)/luminance(style.backgroundColor);
      return Math.max(q,1/q);
    }''')
    assert ratio>=7
    model.click()
    p.locator('[data-geo=open]').click()
    expect(p.locator('.opTrip b')).to_have_count(len(EN))
    assert sorted(p.locator('.opTrip b').all_text_contents())==sorted(EN)
    click('names')
    assert sorted(p.locator('.opTrip b').all_text_contents())==sorted(UK)
    click('names');click('care')
    f=p.locator('form[data-act=verify]')
    f.locator('[name=note]').fill('Untouched input')
    click('names');click('names')
    expect(f.locator('[name=note]')).to_have_value('Untouched input')
    p.locator('.opSource summary').click()
    assert any(n in p.locator('.opSource').inner_text() for n in UK)
    click('page:Drill')
    assert any(n in p.locator('.opBody').inner_text() for n in EN)
    click('page:Exchange')
    p.locator('#capFile').set_input_files(dict(name='cap.xml',mimeType='application/xml',buffer=b'<alert><identifier>X</identifier><sender>Desk</sender><sent>2026-01-01T04:00:00Z</sent><msgType>Alert</msgType><info><event>Flood</event></info><info><language>fr-CA</language><event>Crue</event></info></alert>'))
    expect(p.locator('.opBody')).to_contain_text('Flood')
    for locale,word in [('EN','Maternity Hospital'),('DE','Geburtsklinik'),('PT','Maternidade'),('IT','Ospedale di maternità'),('ES','Hospital de maternidad'),('FR','Maternité')]:
        p.locator('[data-field=op-locale]').click()
        p.get_by_role('option',name=locale,exact=True).click()
        with p.expect_download() as dl:click('brief')
        body=dl.value.path().read_text()
        assert word in body and ('Crue' if locale=='FR' else 'Flood') in body
    click('page:Decision')
    with p.expect_download() as dl:click('export')
    paths=json.loads(dl.value.path().read_text())['horizons'][0]['paths']
    assert dict((v['site'],v['display']) for v in paths)==dict(zip(UK,EN))
    click('coverage')
    expect(p.locator('.cvScore')).to_be_visible()
    p.locator('.cvSettings summary').click()
    p.locator('#cvCut').check()
    expect(p.locator('.cvTitle')).to_contain_text('SIMULATION')
    p.locator('#cvCut').uncheck()
    p.locator('[data-cover=check]').click()
    p.locator('[data-cover=review]').click()
    expect(p.locator('.opBody')).to_contain_text('New route assessment')
    click('new')
    expect(p.locator('.opTrip')).to_have_count(2)
    expect(p.locator('.opMapTitle')).to_contain_text('No simulated closure')
    expect(p.locator('.opPing')).to_have_count(0)
    expect(p.locator('.opBody')).not_to_contain_text('12 people')
    p.close()


@pytest.mark.parametrize('width',[1440,390])
def test_coverage_outage_and_controls(browser,base_url,width):
    p=browser.new_page(viewport=dict(width=width,height=864),reduced_motion='reduce')
    p.set_default_timeout(8500)
    missing=[True]
    fixtures(p,missing)
    p.goto(base_url+'?city=Kyiv#coverage')
    def click(a):p.locator('button[data-cover="'+a+'"]').first.click()
    expect(p.locator('.cvFail')).to_contain_text('Coverage is unknown')
    missing[0]=False;click('retry')
    expect(p.locator('.cvAside')).to_contain_text('6 pairs')
    expect(p.locator('.cvCredits')).to_contain_text('Map incomplete')
    expect(p.locator('.cvScore')).to_contain_text('4,006')
    p.locator('[data-cell="1"]').click()
    expect(p.locator('.cvProbe h3')).to_have_text('1,001 residents')
    expect(p.locator('.cvFlow').first).to_be_attached()
    for a in ('plus','minus','fit','backup','radius:3','radius:8','radius:12','map','map','served','pair:1'):click(a)
    p.locator('.cvSettings summary').click()
    click('skip:0')
    expect(p.locator('.cvAside')).to_contain_text('3 pairs')
    click('restore')
    p.locator('#cvEmergency').check()
    expect(p.locator('.cvAside')).to_contain_text('2 sites')
    p.locator('#cvEmergency').uncheck()
    p.locator('[data-field=cvAnchor]').click()
    p.get_by_role('option',name=EN[-1],exact=True).click()
    expect(p.locator('.cvScore')).to_contain_text('BEST WITH FIXED SITE')
    click('names')
    expect(p.locator('.cvRows')).to_contain_text(UK[-1])
    click('names')
    with p.expect_download() as dl:click('export')
    result=json.loads(dl.value.path().read_text())
    assert result['matched']==4006 and result['fixedSite']=='3' and len(result['cells'])==4
    assert p.evaluate('document.querySelector("#coverage").scrollWidth<=innerWidth+1')
    click('area')
    p.locator('#locations input').fill('Kyiv')
    p.locator('[data-geo=city]').first.click()
    expect(p.locator('.cvScore')).to_be_visible()
    p.locator('.cvExit').click()
    expect(p.locator('#coverage')).not_to_be_visible()
    p.locator('#openCoverage').click()
    p.locator('#locations input').fill('Kyiv')
    p.locator('[data-geo=city]').first.click()
    expect(p.locator('.cvScore')).to_be_visible()
    click('home')
    expect(p.locator('#coverage')).not_to_be_visible()
    p.close()


def test_provider_variants_and_bounds():
    assert care.names({'name:en':'Emergency care','name:de':'Test','name:xx':'X'})==dict(en='Emergency care',de='Test')
    with pytest.raises(ValueError):care.street_tile(15,1,1)
    with pytest.raises(ValueError):care.street_tile(13,1,-1)
