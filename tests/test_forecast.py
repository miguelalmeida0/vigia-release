"""Warm night forecast integrity, matched evaluation, UI and outage recovery."""
from contextlib import closing
from copy import deepcopy
import gzip
import json
import pytest
import forecast as f
from test_globe import open_globe


@pytest.fixture(scope='module')
def archive():
    b=f.load_seed()
    stamp=f.iso(b['runs'][-1]['run'])
    prior,replay=f.history(b['runs'],b['stations'],stamp,True)
    return b,prior,replay


def test_replay(archive):
    b,_,replay=archive
    assert len(b['runs'])==140
    assert [r['run'] for r in b['runs']]==[str(f.date(2026,8,1)+i*f.DAY) for i in range(140)]
    for r in b['runs']:
        for code in f.src.POINTS:
            for d in ('1','2','3'):
                assert r['values'][code][d].keys()==f.src.MODELS.keys()
    assert all(f.iso(r['trainEnd'])<=f.iso(r['run'])-14*f.DAY for r in replay)
    stats=f.summaries(replay)['all-1']
    assert stats['n']==503 and sum(x['n'] for x in stats['reliability'])==503
    m=stats['models']['adjusted']
    assert (m['hits'],m['missed'],m['false'],m['firstHits'],m['first'])==(66,27,31,24,37)
    assert m['mae']<stats['models']['central']['mae'] and stats['brier']<stats['reference']
    common=stats['persistence']
    assert all(v['n']==464 and v['hits']+v['missed']==82 for v in common.values())
    assert (common['three']['hits'],common['one']['hits'],common['adjusted']['hits'])==(21,47,60)


def test_lag_and_gaps(archive):
    b,prior,_=archive
    run=b['runs'][-1]
    code='SP000003195'
    station=b['stations'][code]
    pairs=prior[code,1]
    expected=f.predict(run,code,1,station,pairs)
    assert expected['chance'] is not None
    d=f.iso(run['run'])
    # Neither a recent report nor the target itself may change this issue.
    altered=[(t,{k:50 for k in e} if t>d-14*f.DAY else e) for t,e in pairs]
    altered.append((d+f.DAY,{}))
    assert f.predict(run,code,1,station,altered)==expected
    assert f.predict(run,code,1,station,pairs[:29])['chance'] is None
    assert f.predict(run,code,1,None,pairs)['chance'] is None
    partial=deepcopy(run)
    partial['values'][code]['1'].pop('icon_eu')
    assert f.predict(partial,code,1,station,pairs)['central'] is None
    assert f.score([expected]) is None


def test_hourly_contract():
    d=f.date(2026,12,1)
    times=[str(d+i*f.DAY)+f'T{h:02d}:00' for i in range(4) for h in range(24)]
    items=[dict(location_id=i,latitude=pt[0],longitude=pt[1],utc_offset_seconds=0,
                hourly_units={'temperature_2m':'°C'},hourly=dict(time=times,temperature_2m=[5]*96))
           for i,pt in enumerate(f.src.POINTS.values())]
    items[0]['hourly']['temperature_2m'][28]=None
    items[0]['hourly']['temperature_2m'][48]=-2
    read=lambda:f.src.read_run(d,['icon_eu'],json.dumps(items))
    row=read()[next(iter(f.src.POINTS))]
    assert '1' not in row and row['2']=={'icon_eu':-2}
    items[0]['location_id']=1
    with pytest.raises(ValueError):read()
    items[0]['location_id']=0
    times[1]=times[0]
    with pytest.raises(ValueError):read()


def test_immutable_issue_and_checks(tmp_path,archive):
    b,prior,_=archive
    st=b['stations']
    run=b['runs'][-1]
    stamp=run['received']
    code='SP000003195'
    with closing(f.connect(tmp_path/'f.sqlite')) as db:
        with pytest.raises(ValueError):f.publish(db,run,st,prior,'2026-12-19T10:00:00+00:00')
        with pytest.raises(ValueError):f.publish(db,run,{code:dict(st[code],received='2026-12-19T00:00:00+00:00')},prior,stamp)
        f.publish(db,run,st,prior,stamp)
        f.publish(db,run,st,{},stamp)
        rows=f.ledger(db)
        assert len(rows)==36 and all(r['leadHours']>0 for r in rows)
        p=next(r for r in rows if r['station']==code and r['days']==1)
        assert p['chance'] is not None
        def check(seen,val):
            s=dict(st[code],sha256=seen,lows={p['target']:val},received=seen+'T12:00:00+00:00')
            f.verify(db,{code:s},s['received'])
        check(p['target'],12)
        assert not any(r['verified'] for r in f.ledger(db))
        check('2026-12-20',p['cut'])
        check('2026-12-21',20)
        verified=[r for r in f.ledger(db) if r['verified']]
        assert len(verified)==1 and verified[0]['actual']==p['cut']
        assert f.score(verified)['models']['adjusted']['hits']==0


@pytest.fixture
def forecast_url():
    import serve,threading
    with serve.ThreadingHTTPServer(('127.0.0.1',0),serve.App) as server:
        server.core=False
        thread=threading.Thread(target=server.serve_forever,daemon=True)
        thread.start()
        try:yield f'http://127.0.0.1:{server.server_port}/index.html'
        finally:
            server.shutdown()
            thread.join()


def test_forecast_recovery_and_navigation(tmp_path,archive,monkeypatch,browser,forecast_url):
    b,prior,_=archive
    run=b['runs'][-1]
    service=f.Service(tmp_path/'test.sqlite')
    def unavailable(*a):raise OSError()
    monkeypatch.setattr(f,'collect_stations',lambda:{})
    monkeypatch.setattr(f.src,'fetch_run',unavailable)
    service.refresh()
    assert service.view['current'] is None and service.view['shown'] and not service.view['verified']
    with closing(f.connect(service.path)) as db:
        f.publish(db,run,b['stations'],prior,run['received'])
    service.refresh()
    assert service.view['total']==36 and service.view['settled']==0 and not any(service.view['verified'].values())
    monkeypatch.setattr(f,"service",service)
    page=open_globe(browser,forecast_url,hash='#weather',reduced=True,wait=False)
    try:
        page.route('**/api/forecast*',lambda r:r.continue_())
        page.route('**/api/forecast',lambda r:r.fulfill(status=503),times=1)
        page.click('#forecastLink')
        page.wait_for_selector('#forecast [role=alert]')
        page.click('#fRetry')
        page.click('[data-lead="2"]')
        page.click('[data-site="SP000003195"]')
        page.click('#forecast details summary')
        page.click('[data-review]')
        page.click('[data-region="all"]')
        page.click('[data-lead="1"]')
        assert '464 station-days' in page.inner_text('#forecast')
        page.click('[data-sample="verified"]')
        assert 'No verified' in page.inner_text('#forecast')
        page.click('[data-sample="replay"]')
        page.click('[data-region="PO"]')
        page.click('#forecast .fNext')
        with page.expect_download() as save:page.click('#forecast header a')
        payload=json.loads(gzip.decompress(save.value.path().read_bytes()))
        assert len(payload['issues'])==36 and len(payload['reconstructed'])==1455
        page.set_viewport_size(dict(width=390,height=844))
        page.click('[data-lead="3"]')
        page.click('[data-site="PO000008535"]')
        page.click('#forecast header [data-mode="quality"]')
        assert page.eval_on_selector('#forecast','e=>e.scrollWidth<=e.clientWidth')
        page.click('#fBack')
        page.click('#forecastLink')
        page.click('#fClose')
        page.wait_for_url('**/index.html#weather')
        assert not page.errors
    finally:
        page.context.close()
