from playwright.sync_api import expect
import sensors as s
import datetime as dt

def test_observation_outage_and_return(browser,base_url):
    page=browser.new_page(viewport=dict(width=390,height=844))
    page.route('**/api/**',lambda r:r.fulfill(status=503))
    page.goto(base_url+'#sensors')
    expect(page.locator('#obsOut')).to_contain_text('unavailable')
    for tab in ['gnss','fire','flood','radar','sky']:
        page.locator('[data-obs="'+tab+'"]').click()
        expect(page.locator('#obsOut')).to_contain_text('unavailable')
        assert page.locator('#lab').evaluate('e=>e.scrollWidth<=e.clientWidth')
    page.locator('#obsReload').click()
    expect(page.locator('#obsOut')).to_contain_text('unavailable')
    page.locator('#closeLab').click()
    expect(page.locator('#lab')).to_be_hidden()
    page.context.close()

def test_integrity_counts_no_identity(monkeypatch):
    stamp=dt.datetime.now(dt.timezone.utc)
    import json
    sample=dict(hex='private',lon=10,lat=50,nic=6,seen_pos=3)
    monkeypatch.setattr(s,'read',lambda url:json.dumps(dict(now=stamp.timestamp(),ac=[sample,dict(sample,nic=7),dict(sample,seen_pos=90)])).encode())
    monkeypatch.setattr(s,'history',{})
    for i in range(2):
        data=s.integrity(50,10,stamp)
        assert data['hours'][0]['cells']==[[50.25,10.25,2,1]]
        assert 'private' not in str(data)

def test_radar_common_mask_and_power(monkeypatch):
    import numpy as np
    def raw(url,**kw):
        a=np.ones((2,1008,1008),dtype='float32')
        a[1]*=255
        if kw['item']=='later':
            a[0]*=2
            a[1,:112,:112]=0
        out=s.BytesIO()
        np.save(out,a)
        return out.getvalue()
    monkeypatch.setattr(s,'read',raw)
    assert s.compare(50,10,dict(id='earlier'),dict(id='later'))==[None]+[3.01]*80

def test_integrity_transient_recovery_and_rate_limit(monkeypatch):
    import json
    import pytest
    stamp=dt.datetime.now(dt.timezone.utc)
    replies=[503,200,429]
    def provider(url):
        code=replies.pop(0)
        if code!=200:
            raise s.HTTPError(url,code,'Unavailable',{},None)
        return json.dumps(dict(now=stamp.timestamp(),ac=[])).encode()
    monkeypatch.setattr(s,'read',provider)
    monkeypatch.setattr(s,'history',{})
    monkeypatch.setattr(s.time,'sleep',lambda delay:None)
    assert s.integrity(50,10,stamp)['hours']==[]
    with pytest.raises(s.HTTPError) as err:
        s.integrity(50,10,stamp)
    assert err.value.code==429 and not replies
