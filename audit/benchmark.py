"""Run from the application root. Optional directory of frozen .dly inputs."""
from datetime import date
from pathlib import Path
from collections import Counter
import hashlib, json, sys, time, math
from urllib.request import urlopen
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import extremes as e

start=date(2021,1,1)
end=date(2025,12,31)
last=date(2026,12,17)
codes=[*e.STATIONS,'SPE00120278']
data={}
stats={}
legacy={}
files={}
for i,code in enumerate(codes):
    url=e.ROOT+code+'.dly'
    blob=(Path(sys.argv[1])/(code+'.dly')).read_bytes() if len(sys.argv)>1 else urlopen(url,timeout=30).read()
    tic=time.perf_counter()
    v=e.decode(blob,code)
    data[code]=e.series(v,start,last)
    files[code]=dict(url=url,sha256=hashlib.sha256(blob).hexdigest(),through=str(max(v)),bytes=len(blob),
                     seconds=round(time.perf_counter()-tic,4))
    # ECA&D TN90p-inspired comparator. Unblended NOAA data, our QC and quantile.
    history=e.decode(blob,code,since=1961)
    buckets=[[] for _ in range(366)]
    for d,v in history.items():
        if 1961<=d.year<=1990:
            buckets[e.calendar_index(d)].append(v)
    legacy[code]=[]
    for i in range(366):
        window=sorted(v for j in range(i-2,i+3) for v in buckets[j%366])
        legacy[code].append(window[math.ceil(.9*len(window))-1] if len(window)>=100 else None)
def count(label,r,y,sign):
    c=stats.setdefault(label,Counter())
    c['eligible']+=1
    c['positives']+=y
    for name,p in [('one',sign*r[6]>0),('three',sign*r[6]>=3),('fixed20',r[0]>20)]:
        if name=='fixed20' and sign<0: continue
        if p: c[name+('_tp' if y else '_fp')]+=1
for code in e.STATIONS:
    rows=data[code]
    for i,r in enumerate(rows[:(end-start).days]):
        t=rows[i+1]
        if not r or r[6] is None or not t or t[6] is None: continue
        threshold=legacy[code][e.calendar_index(start+i*e.DAY)]
        if threshold is not None:
            label=code[:2]+'common'
            count(label,r,t[6]>0,1)
            if r[0]>threshold: stats[label]['legacy_tp' if t[6]>0 else 'legacy_fp']+=1
        for sign,direction in [(1,'warm'),(-1,'cold')]:
            count(code[:2]+direction,r,sign*t[6]>0,sign)
            if code=='SP000003195':
                other=data[codes[-1]][i]
                if other and other[6] is not None:
                    count('MadridOtherStationSameDay'+direction,r,sign*other[6]>0,sign)
def signals(i):
    return {c:data[c][i] for c in e.STATIONS if data[c][i] and abs(data[c][i][6] or 0)>=3}
best=max(range((last-start).days-364,(last-start).days+1),key=lambda i:(len(signals(i)),i))
print(json.dumps(dict(version=e.VERSION,first=str(start),last=str(end),inputs=files,results=stats,
                      widest=str(start+best*e.DAY),barajas=data[codes[-1]][best-2:best+1],runs={c:data[c][best-2:best+1] for c in signals(best)}),indent=2))
