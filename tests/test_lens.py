"""Location inspection, matched-pixel math, recovery and local privacy."""
import base64
from datetime import date
import json

import pytest
from playwright.sync_api import expect

import lens
from test_imagery import open_tab, png


def test_matched_pixels_and_exclusions():
    np=pytest.importorskip('numpy')
    x=np.ones((480,480),dtype=np.float32)
    clear=x.astype(bool)
    clear[:10,:24]=False
    a={'red':x,'nir':x*3}
    b={'red':x,'nir':x*7}
    b['nir'][0,24]=0
    values=lens.compare_index(a,b,clear,('nir','red'))
    assert values['start']==.5 and values['end']==.75
    assert values['cells'][0] is None
    assert values['cells'][1]==[.5,.75,575]
    assert values['paired']==480**2-241
    clear[:250]=False
    assert lens.compare_index(a,b,clear,('nir','red')) is None


def test_single_acquisition_and_clouds(monkeypatch):
    np=pytest.importorskip('numpy')
    rio=pytest.importorskip('rasterio')
    from engine import imagery
    scenes=[dict(id=str(n),date=f'2026-03-{n:02}',bbox=[-10,32,1,50],cloud=4,provider='Earth Search') for n in (16,18,10)]
    monkeypatch.setattr(imagery,'earth_search',lambda *args: scenes)
    def read(scene,box,side,bands):
        scl=np.full((side,side),9 if scene['id']=='10' else 4,dtype=np.uint8)
        return (np.ones((len(bands),side,side),np.float32),scl,
                rio.transform.from_origin(520000,4500000,10,10),rio.crs.CRS.from_epsg(32629))
    monkeypatch.setattr(imagery,'read',read)
    response=lens.survey(40,-8,date(2026,3,18),{})
    assert [s['id'] for s in response['scenes']]==['18']
    assert response['metrics']=={} and len(response['checks'])==2
    assert 'five days apart' in response['reason']
    scenes[:]=scenes[-1:]
    assert not lens.survey(40,-8,date(2026,3,18),{})['scenes']


def test_invalid_location_rejected():
    with pytest.raises(ValueError):
        lens.request(90,78,date.today().isoformat())


def pair():
    def frame(day,c):
        return dict(date=day,clear=.94,rgb='data:image/png;base64,'+base64.b64encode(png(*c,64)).decode())
    m=dict(paired=200000,start=.2,end=.3,cells=[[.2,.3,504]]*400)
    return dict(side=480,block=24,checks=[],end='2026-03-19',centres=[[40.33,-7.55]]*400,
                scenes=[frame('2026-03-10',(90,120,60)),frame('2026-03-18',(180,80,40))],
                metrics=dict(ndvi=m,ndwi=m,nbr=m))


@pytest.mark.parametrize('width',[390,1440])
def test_scene_browser(browser,base_url,width):
    p,state,errors=open_tab(browser,base_url,width=width)
    p.route('**/api/scene/**',lambda r:r.fulfill(json=pair()))
    p.route('**/api/ops/population/**',lambda r:r.fulfill(json={'counts':{'10':30142,'25':60100}}))
    p.click('#imView')
    expect(p.locator('#laCounts')).to_contain_text('30,142')
    p.click('[data-radius="25"]')
    expect(p.locator('#laCounts')).to_contain_text('60,100')
    p.click('#laQuick' if width==390 else '#laOpen')
    assert p.eval_on_selector('#laReview','x=>x.scrollWidth<=x.clientWidth')
    p.locator('#laFrame').press('ArrowRight')
    expect(p.locator('#laRange')).to_have_value('55')
    p.click('[data-metric="ndvi"]')
    p.locator('#laFrame').press('Shift+ArrowRight')
    expect(p.locator('#laLocal')).to_contain_text('480 × 240 m')
    p.click('[data-metric="ndwi"]')
    expect(p.locator('#laLocal')).to_contain_text('480 × 240 m')
    p.click('[data-metric="nbr"]')
    with p.expect_download() as dl:p.click('#laSave')
    data=json.loads(dl.value.path().read_bytes())['area']
    assert data['inspected']['readings']==[.2,.3,1008]
    assert data['inspected']['index']=='nbr' and data['residents']==60100
    assert 'rgb' not in data['survey']['scenes'][0]
    with p.expect_download() as dl:p.click('#laImage')
    assert dl.value.path().read_bytes().startswith(b'\x89PNG')
    p.keyboard.press('Escape')
    expect(p.locator('#laReview')).to_have_count(0)
    p.click('#laClose')
    expect(p.locator('#imArea')).to_be_hidden()
    assert not errors and not state['posts']
    p.context.close()


def test_archive_recovery_and_local_privacy(browser,base_url):
    p,state,errors=open_tab(browser,base_url)
    hits=[]
    def intercept(route):
        hits.append(route.request.url)
        if len(hits)==1:return route.fulfill(status=503,json={'error':'Archive offline'})
        if len(hits)==2:return route.fulfill(status=202,json={'step':'Searching archive'})
        return route.fulfill(json=pair())
    p.route('**/api/scene/**',intercept)
    p.click('#imView')
    expect(p.locator('#laSurvey')).to_contain_text('Archive offline')
    p.click('#laRetry')
    expect(p.locator('#laStep')).to_contain_text('Searching archive')
    expect(p.locator('#laOpen')).to_be_visible()
    p.click('#laMeasure')
    p.locator('#imView').click(position={'x':120,'y':188})
    expect(p.locator('#imMeasure')).to_contain_text('km')
    p.click('#laMeasure')
    expect(p.locator('#imMeasure')).to_be_hidden()
    p.locator('#imFile').set_input_files(dict(name='private.png',mimeType='image/png',buffer=png(80,60,90)))
    expect(p.locator('#imSummary')).to_contain_text('Local preview')
    p.click('#imView')
    expect(p.locator('#imLoupe')).to_contain_text('Local preview')
    p.wait_for_timeout(800)
    assert len(hits)==3 and not errors and not state['posts']
    p.context.close()


def test_point_change_cancels_pending_poll(browser,base_url):
    p,state,errors=open_tab(browser,base_url)
    hits=[]
    def intercept(route):
        hits.append(route.request.url)
        if len(hits)==1:return route.fulfill(status=202,json={'step':'First point'})
        return route.fulfill(json=pair())
    p.route('**/api/scene/**',intercept)
    p.click('#imView')
    expect(p.locator('#laStep')).to_contain_text('First point')
    p.locator('#imView').click(position={'x':135,'y':237})
    expect(p.locator('#laOpen')).to_be_visible()
    p.wait_for_timeout(1300)
    assert len(hits)==2 and hits[0]!=hits[1]
    p.click('#laTerrain')
    expect(p).to_have_url(base_url+'#terrain')
    assert not errors
    p.context.close()
