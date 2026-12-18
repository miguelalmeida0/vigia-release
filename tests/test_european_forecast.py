"""Network integrity, replay isolation and provisional observations."""
from datetime import datetime,timezone,timedelta
from contextlib import closing
import gzip
import json
import sqlite3

import forecast as f
import rapid


def test_airport_matching_outage_and_partial_day():
    now=datetime(2026,12,18,12,tzinfo=timezone.utc)
    def feed(url):
        if url==rapid.URLS['NOAA']:
            return gzip.compress(('station_id,observation_time,latitude,longitude,temp_c\n'
                'LEMD,2026-12-18T11:50:00Z,40.4667,-3.5556,11\n'
                'LEMD,2026-12-18T11:51:00Z,51.4775,-0.4614,-10\n'
                'LEMD,2026-12-18T12:50:00Z,40.4667,-3.5556,20\n').encode())
        return ('station,valid,lon,lat,tmpc\nLEMD,2026-12-18 11:50,-3.5556,40.4667,15\n'+
                ''.join(f'LEMD,2026-12-17 {h:02d}:00,-3.5556,40.4667,{h}\n' for h in range(1,24))).encode()
    def fail(url):raise OSError()
    with closing(sqlite3.connect(':memory:')) as db:
        data,rows=rapid.update(db,now,feed)
        assert len(rows)==24
        point=data['points']['SPE00120278']
        assert point['temp']==11 and point['provider']=='NOAA'
        assert point['yesterday']['hours']==23 and point['yesterday']['minimum'] is None
        outage,retained=rapid.update(db,now+timedelta(minutes=30),fail)
        assert not any(m['received'] for m in outage['feeds'].values()) and retained==rows
        cached,previous=rapid.update(db,now,lambda url:1/0,offline=True)
        assert not cached['checked'] and previous==rows and cached['points']==data['points']
        def supply(url):
            if url==rapid.URLS['IEM']:return feed(url)+b'LEMD,2026-12-17 00:00,-3.5556,40.4667,-1\n'
            return feed(url)
        complete,rows=rapid.update(db,now,supply)
        assert complete['points']['SPE00120278']['yesterday']['minimum']==-1
        assert rapid.update(db,now+timedelta(days=8),fail)[1]==[]


def test_separate_summer():
    seed=f.load_europe()
    rows=f.summer_replay(seed)
    codes={r['station'] for r in rows}
    assert len(codes)==9 and not codes.intersection(f.src.POINTS)
    assert 'BUM00015502' not in codes
    assert len(seed['runs'])==60 and len(rapid.EU)==29
    assert len(rapid.SITES)==41 and len({s['country'] for s in rapid.SITES.values()})==30
    assert all('2026-06-01'<=r['target']<='2026-08-31' for r in rows)
    assert all(f.iso(r['trainEnd'])<=f.iso(r['run'])-f.LAG*f.DAY for r in rows)
    assert not {r['run'] for r in rows}&{r['run'] for r in seed['runs']}
    assert len(rows)==len({(r['station'],r['target'],r['days']) for r in rows})
    for d in (1,2,3):
        data=f.score([r for r in rows if r['days']==d])
        assert data['n']>650 and data['models']['adjusted']['first']>0


def test_two_regions_share_ledger_without_replacing_issues(tmp_path):
    ib=f.load_seed()
    eu=f.load_europe()
    path=tmp_path/'ledger.sqlite'
    run=eu['runs'][-1]
    other=next(a for a in ib['runs'] if a['run']==run['run'])
    with closing(f.connect(path)) as db:
        stamp=run['run']+'T12:00:00+00:00'
        # Independent test database, controlled issue times on matching archived runs.
        f.publish(db,dict(other,received=stamp),ib['stations'],{},stamp)
        base=f.ledger(db)
        f.publish(db,dict(run,received=stamp),eu['stations'],{},stamp,rapid.EU,'/EU')
        out=f.ledger(db)
        assert len(out)==123 and all(r in out for r in base)
        assert len(set(r['forecastHash'] for r in out))==2
        assert all(r.get('verified') is None for r in out)
    service=f.Service(path,continental=True)
    service.refresh(offline=True)
    assert service.view['network']==41 and len(service.view['sources'])==2
    assert service.view['settled']==0
    assert len(json.loads(gzip.decompress(service.file))['issues'])==123
