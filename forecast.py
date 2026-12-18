"""European shadow forecasts. Archived reconstructions never enter prospective scores."""
from collections import defaultdict
from datetime import date, datetime, timezone
from pathlib import Path
from statistics import median, mean
from contextlib import closing
from concurrent.futures import ThreadPoolExecutor
import gzip
import json
import logging
import sqlite3
import threading
import time

import forecast_sources as src
import rapid
from extremes import DAY, calendar_index

BASE=Path(__file__).resolve().parent
SEED=BASE/'forecast-replay.json.gz'
DB=BASE/'.tmp'/'verification'/'forecasts.sqlite'
VERSION='min-00z-v1'
MIN_N=30
LAG=14
WINDOW=90
THRESHOLD=.5

def iso(x):
    return date.fromisoformat(x)

def limit(station,day):
    return station['normal'][calendar_index(day)] if station else None

def predict(run,code,lead,station,past):
    """Past entries are (target day, errors). Select only earlier complete outcomes."""
    d=iso(run['run'])
    t=d+lead*DAY
    cut=limit(station,t)
    raw=run['values'].get(code,{}).get(str(lead),{})
    p=dict(run=str(d),target=str(t),station=code,days=lead,raw=raw,cut=cut,
           central=None,adjusted=None,chance=None,n=0)
    if len(raw)!=len(src.MODELS):return p
    centre=median(raw.values())
    p['central']=centre
    history=[(when,errors) for when,errors in past if d-WINDOW*DAY<=when<=d-LAG*DAY]
    p['n']=n=len(history)
    if n<MIN_N:return p
    err=sorted(errors['central'] for _,errors in history)
    corrections={k:round(mean(errors[k] for _,errors in history),3) for k in [*src.MODELS,'central']}
    p.update(adjusted=round(centre+corrections['central'],3),bias=corrections,
             trainStart=str(history[0][0]),trainEnd=str(history[-1][0]),
             interval=[round(centre+err[int(q*(n-1))],1) for q in [.1,.9]])
    if cut is not None:
        # Residuals are tenths of a degree. Keep ties at P90 negative.
        count=sum(round(centre+v,1)>cut for v in err)
        p['chance']=round((count+1)/(n+2),6)
        p['above']=count
    return p

def outcome(p,st):
    if not st or p['cut'] is None:return None
    d=iso(p['target'])
    actual=st['lows'].get(str(d))
    if actual is None:return None
    prev=d-DAY
    before=st['lows'].get(str(prev))
    threshold=limit(st,prev)
    return dict(actual=actual,priorHot=(before>threshold if before is not None and threshold is not None else None),
                obsHash=st['sha256'],checked=st.get('received'))

def past_flags(st,target):
    # Retrospective comparator only. Prior days may not have been published on issue.
    flags=[]
    for i in (1,2,3):
        day=target-i*DAY
        actual=st['lows'].get(str(day))
        cut=limit(st,day)
        if actual is None or cut is None:return None
        flags.append(actual>cut)
    return dict(one=flags[0],three=all(flags))

def history(runs,stations,through,scoring=False):
    """Train by station and lead. Archived evaluations replay the issue-day cutoff."""
    samples=defaultdict(list)
    replay=[]
    for run in sorted(runs,key=lambda r:r['run']):
        for code in run['values']:
            st=stations.get(code)
            if not st:continue
            for lead in src.HORIZONS:
                t=iso(run['run'])+lead*DAY
                if t>=through:continue
                raw=run['values'].get(code,{}).get(str(lead),{})
                actual=st['lows'].get(str(t))
                if len(raw)!=len(src.MODELS) or actual is None:continue
                prior=samples[code,lead]
                if scoring:
                    p=predict(run,code,lead,st,prior)
                    if p['chance'] is not None:replay.append({**p,**outcome(p,st),'persistence':past_flags(st,t) if lead==1 else None})
                errors={k:round(actual-val,1) for k,val in raw.items()}
                errors['central']=round(actual-median(raw.values()),1)
                prior.append((t,errors))
    return samples,replay

def score(rows,threshold=THRESHOLD):
    """All candidates share the very same paired station-days."""
    valid=[r for r in rows if r.get('chance') is not None and r.get('actual') is not None]
    if not valid:return None
    n=len(valid)
    metrics={}
    for key in ['adjusted','central',*src.MODELS]:
        hits=fp=miss=first=first_hits=0
        err=0
        for row in valid:
            val=row[key] if key in row else row['raw'][key]
            y=row['actual']>row['cut']
            alert=row['chance']>=threshold if key=='adjusted' else val>row['cut']
            err+=abs(val-row['actual'])
            hits+=alert and y
            fp+=alert and not y
            miss+=y and not alert
            if y and row['priorHot'] is False:
                first+=1
                first_hits+=alert
        metrics[key]=dict(hits=hits,false=fp,missed=miss,first=first,firstHits=first_hits,
                          mae=round(err/n,3),precision=hits/(hits+fp) if hits+fp else None,
                          recall=hits/(hits+miss) if hits+miss else None)
    pairs=[(p['chance'],int(p['actual']>p['cut'])) for p in valid]
    reliability=[]
    for i in range(5):
        bucket=[(v,y) for v,y in pairs if min(int(v*5),4)==i]
        reliability.append(dict(n=len(bucket),predicted=mean(x for x,y in bucket) if bucket else None,
                                observed=mean(y for x,y in bucket) if bucket else None))
    matched=[r for r in valid if r.get('persistence')]
    persistence={}
    for key in ('one','three','adjusted') if matched else ():
        tp=fp=miss=0
        for r in matched:
            y=r['actual']>r['cut']
            flag=r['chance']>=threshold if key=='adjusted' else r['persistence'][key]
            tp+=flag and y
            fp+=flag and not y
            miss+=y and not flag
        persistence[key]=dict(n=len(matched),hits=tp,false=fp,missed=miss,
                              recall=tp/(tp+miss) if tp+miss else None,
                              precision=tp/(tp+fp) if tp+fp else None)
    return dict(n=n,models=metrics,persistence=persistence,brier=mean((p-y)**2 for p,y in pairs),
                reference=mean((.1-y)**2 for _,y in pairs),reliability=reliability,
                start=min(r['target'] for r in valid),end=max(r['target'] for r in valid))

def connect(path):
    path.parent.mkdir(parents=True,exist_ok=True)
    db=sqlite3.connect(path,timeout=10)
    db.executescript("""
    CREATE TABLE IF NOT EXISTS cycles (run TEXT PRIMARY KEY, source TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS evidence (digest TEXT PRIMARY KEY, payload BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS issues (id TEXT PRIMARY KEY, issued TEXT NOT NULL, payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS checks (id TEXT PRIMARY KEY, verified TEXT NOT NULL, payload TEXT NOT NULL);
    """)
    return db

def publish(db,run,stations,prior,issued,points=None,suffix=''):
    """First capture wins. Never back-date an issue or score an already-started day."""
    stamp=datetime.fromisoformat(issued).astimezone(timezone.utc)
    if not (str(stamp.date())==run['run'] and datetime.fromisoformat(run['received'])<=stamp):
        raise ValueError('Run not from the issue date')
    if any(s.get('received') and datetime.fromisoformat(s['received'])>stamp for s in stations.values()):
        raise ValueError('Observation arrived after issue')
    with db:
        inserted=db.execute('INSERT OR IGNORE INTO cycles VALUES (?,?)',(run['run']+suffix,json.dumps(run)))
        if not inserted.rowcount:return
        save_stations(db,stations)
        for code in (points or src.POINTS):
            st=stations.get(code)
            for lead in src.HORIZONS:
                p=predict(run,code,lead,st,prior.get((code,lead),[]))
                start=datetime.fromisoformat(p['target']).replace(tzinfo=timezone.utc)
                key=f"{VERSION}/{run['run']}/{code}/{lead}"
                p.update(id=key,version=VERSION,issued=issued,leadHours=round((start-stamp).total_seconds()/3600,2),
                         forecastHash=run['sha256'],obsInput=st['sha256'] if st else None)
                db.execute('INSERT INTO issues VALUES (?,?,?)',(key,issued,json.dumps(p)))

def save_stations(db,stations):
    for st in stations.values():
        db.execute('INSERT OR IGNORE INTO evidence VALUES (?,?)',
                   (st['sha256'],gzip.compress(json.dumps(st).encode())))

def verify(db,stations,at):
    """Freeze first valid post-target observation. A missing day is never a negative."""
    with db:
        save_stations(db,stations)
        for key,payload in db.execute('SELECT id,payload FROM issues WHERE id NOT IN (SELECT id FROM checks)'):
            p=json.loads(payload)
            st=stations.get(p['station'])
            seen=st and st.get('received')
            if not seen or not p['target']<seen[:10] or seen>at:continue
            obs=outcome(p,st)
            if obs:db.execute('INSERT OR IGNORE INTO checks VALUES (?,?,?)',(key,at,json.dumps(obs)))

def ledger(db):
    return [{**json.loads(p),**(json.loads(c) if c else {}),'verified':at}
            for p,c,at in db.execute('SELECT issues.payload,checks.payload,verified FROM issues LEFT JOIN checks USING(id) ORDER BY issued DESC,issues.id')]

def load_seed():
    return json.loads(gzip.decompress(SEED.read_bytes()))

def load_europe():
    return json.loads(gzip.decompress((BASE/'forecast-europe.json.gz').read_bytes()))

def summer_replay(data):
    # Locked Day 1–3 rules. No fitting to summer outcomes ahead of their embargo.
    _,rows=history(data['summer'],data['stations'],date(2026,9,1),True)
    return [r for r in rows if r['target']>='2026-06-01']

def summaries(rows):
    by=defaultdict(list)
    for r in rows:
        code=r['station']
        for k in ('all',code[:2],code):
            by[k,str(r['days'])].append(r)
    return {f'{group}-{days}':score(group_rows) for (group,days),group_rows in by.items()}

def evidence_url(source):
    return {k:v for k,v in source.items() if k not in ('values','lows','normal')}

def collect_stations(points=None):
    fresh={}
    with ThreadPoolExecutor(max_workers=5) as pool:
        jobs={code:pool.submit(src.station,code) for code in (points or src.POINTS)}
        for code,job in jobs.items():
            try:fresh[code]=job.result()
            except Exception:logging.warning('NOAA station unavailable %s',code)
    return fresh

def current_runs(db,seed):
    index={r['run']:r for r in seed['runs']}
    index.update({r['run']+'/EU':r for r in seed.get('regional',[])})
    for r,body in db.execute('SELECT run,source FROM cycles'):
        index[r]=json.loads(body)
    return list(index.values())

class Service:
    def __init__(self,path=DB,continental=False):
        self.continental=continental
        self.points={**src.POINTS,**(rapid.EU if continental else {})}
        self.rapid={}
        self.samples=[]
        self.summer=[]
        self.path=path
        self.view={'state':'starting'}
        self.file=None
        self.recent={}
        self.last_obs=0
        self.failures=0

    def refresh(self,offline=False):
        if not hasattr(self,'seed'):
            self.seed=load_seed()
            through=max(iso(r['run']) for r in self.seed['runs'])
            _,self.replay=history(self.seed['runs'],self.seed['stations'],through,True)
            self.archive=summaries(self.replay)
            self.published={}
            self.retrieved=[]
            self.summerScores={}
            if self.continental:
                data=load_europe()
                self.seed['regional']=data['runs']
                self.seed['stations'].update(data['stations'])
                self.seed['summer']=data['summer']
                self.summer=summer_replay(data)
                self.summerScores=summaries(self.summer)
        tick=time.time()
        today=datetime.now(timezone.utc).date()
        with closing(connect(self.path)) as db:
            if not self.recent:
                for blob, in db.execute('SELECT payload FROM evidence ORDER BY rowid'):
                    st=json.loads(gzip.decompress(blob))
                    code=st['url'].split('/')[-1][:-4]
                    if code in self.points:self.recent[code]=st
            if self.continental:
                self.rapid,self.samples=rapid.update(db,datetime.now(timezone.utc),offline=offline)
            if not offline and tick-self.last_obs>=21600:
                retrieved=collect_stations(self.points) if self.continental else collect_stations()
                self.recent.update(retrieved)
                self.retrieved=list(retrieved)
                self.last_obs=tick if len(retrieved)==len(self.points) else tick-19800
                verify(db,retrieved,src.now())
            stations={**self.seed['stations'],**self.recent}
            parts=[('',src.POINTS)]
            if self.continental:parts.append(('/EU',rapid.EU))
            statuses=[]
            for suffix,points in parts:
                if db.execute('SELECT run FROM cycles WHERE run=?',(str(today)+suffix,)).fetchone():
                    statuses.append('recorded')
                    continue
                if offline or datetime.now(timezone.utc).hour<8:
                    statuses.append('awaiting')
                    continue
                try:
                    run=src.fetch_run(today,points=points) if suffix else src.fetch_run(today)
                    if any(len(run['values'].get(c,{}).get(str(h),{}))!=len(src.MODELS)
                           for c in points for h in src.HORIZONS):
                        raise ValueError('Run incomplete')
                except Exception as exc:
                    logging.warning('Forecast cycle unavailable %s',exc)
                    statuses.append('unavailable')
                else:
                    prior,_=history(current_runs(db,self.seed),stations,today)
                    publish(db,run,stations,prior,src.now(),points,suffix)
                    statuses.append('recorded')
            status='unavailable' if 'unavailable' in statuses else 'awaiting' if 'awaiting' in statuses else 'recorded'
            rows=ledger(db)
            runs=current_runs(db,self.seed)
        latest=rows[0]['run'] if rows else None
        shown=[r for r in rows if r['run']==latest]
        source=next((evidence_url(r) for r in runs if r['run']==latest),None)
        if not shown:
            # Archives never stand in for live issues. Show a clearly dated replay.
            last=max((r['run'] for r in self.replay if r['days']==3),default=None)
            shown=[r for r in self.replay if r['run']==last]
            source=next((evidence_url(r) for r in self.seed['runs'] if r['run']==last),None)
        sites={k:dict(name=rapid.SITES[k]['name'],country=rapid.SITES[k]['country'],point=pt,last=max(stations[k]['lows'],default=None),
                      refreshed=k in self.retrieved,**evidence_url(stations[k])) for k,pt in self.points.items()}
        sources={r['sha256']:evidence_url(r) for r in runs if r['run']==latest}
        for row in shown:
            point=self.rapid.get('points',{}).get(row['station'])
            if point:sites[row['station']]['nearby']=point
        updated=src.now()
        view=dict(state='ready',version=VERSION,updated=updated,status=status,today=str(today),
                  current=latest,shown=shown,sites=sites,source=source,models=src.MODELS,
                  replay=self.archive,summer=self.summerScores,verified=summaries(rows),total=len(rows),
                  summerSites=sorted({r['station'] for r in self.summer}),
                  summerDays=len(self.seed.get('summer',[])),sources=sources,
                  rapid={k:v for k,v in self.rapid.items() if k!='points'},
                  network=len(self.points),
                  pending=sum(r['chance'] is not None and r.get('actual') is None for r in rows),
                  settled=sum(r['chance'] is not None and r.get('actual') is not None for r in rows),
                  gaps=sum(r['chance'] is None for r in rows),days=len(self.seed['runs']),
                  replayDates=sorted(r['run'] for r in self.seed['runs']),
                  recent=[r for r in rows if r.get('actual') is not None][:120])
        key=(latest,len(rows),view['settled'],self.last_obs,self.rapid.get('checked'),status)
        if key!=self.published:
            with closing(connect(self.path)) as db:
                observations=[json.loads(gzip.decompress(b)) for b, in db.execute('SELECT payload FROM evidence')]
            bundle=dict(summary=view,summer=self.summer,summerRuns=self.seed.get('summer',[]),
                        airportFields=['station','utc','celsius','km','provider','received','sha256'],
                        airportSamples=self.samples,issues=rows,reconstructed=self.replay,inputs=runs,observations=observations,
                        frozenStations=self.seed['stations'],rules=dict(window=WINDOW,embargo=LAG,minPairs=MIN_N,
                        decision=THRESHOLD,normal='1991-2020 P90',unit='Celsius',zone='UTC'))
            self.file=gzip.compress(json.dumps(bundle,separators=(',',':'),allow_nan=False).encode(),compresslevel=3)
            self.published=key
        self.view=view
        return 900 if status=='unavailable' else 600

    def run(self):
        try:self.refresh(offline=True)
        except Exception:logging.exception('Unable to restore the previous forecast')
        while True:
            try: delay=self.refresh()
            except Exception:
                logging.exception('Forecast update failed')
                self.view={**self.view,'state':'retained' if self.file else 'failed'}
                delay=900
            time.sleep(delay)

service=Service(continental=True)

def start():
    threading.Thread(target=service.run,daemon=True,name='forecast-verification').start()
