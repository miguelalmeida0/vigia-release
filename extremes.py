"""Station-level persistence of unusual daily minima, independent of alert feeds."""
from http.client import HTTPException
import calendar
import hashlib
import math
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from urllib.request import Request, urlopen

STATIONS = {
    'PO000008535':'Lisbon · Geofísica', 'PO000008546':'Porto',
    'POM00008570':'Castelo Branco', 'SP000003195':'Madrid · Retiro',
    'SP000004452':'Badajoz · Talavera', 'SP000006155':'Málaga Airport',
    'SP000008027':'San Sebastián · Igueldo', 'SP000008181':'Barcelona Airport',
    'SP000008202':'Salamanca Airport', 'SP000008410':'Córdoba Airport',
    'SP000008416':'Valencia', 'SP000009434':'Zaragoza Airport'
}
ROOT='https://www.ncei.noaa.gov/pub/data/ghcn/daily/all/'
DAY=timedelta(days=1)
VERSION='ghcnd-tmin-1991-2020-v1'


def decode(blob, station, since=1991):
    values={}
    for line in blob.decode('ascii').splitlines():
        if len(line)!=269 or line[:11]!=station:
            raise ValueError('Invalid GHCN-Daily file')
        if line[17:21]!='TMIN':
            continue
        y,m=int(line[11:15]),int(line[15:17])
        if y<since:
            continue
        for i in range(calendar.monthrange(y,m)[1]):
            cell=line[21+i*8:29+i*8]
            raw=int(cell[:5])
            if cell[6]==' ' and -900<=raw<=600:
                values[date(y,m,i+1)]=raw/10
    if not values:
        raise ValueError('No valid daily minima')
    return values


def calendar_index(d):
    return date(2000,d.month,d.day).timetuple().tm_yday-1


def baseline(values):
    # Circular leap calendar. For every comparison date use a centred 15-day
    # historical window. Require 20 different years and at least 300 days.
    buckets=[[] for _ in range(366)]
    for d,v in values.items():
        if 1991<=d.year<=2020:
            buckets[calendar_index(d)].append((d.year,v))
    result=[]
    for i in range(366):
        sample=[p for j in range(i-7,i+8) for p in buckets[j%366]]
        n=len(sample)
        years=len({y for y,v in sample})
        if n<300 or years<20:
            result.append(None)
            continue
        ordered=sorted(v for y,v in sample)
        result.append([ordered[math.ceil(q*n/100)-1] for q in (10,50,90)]+[n,years])
    return result


def series(values, first, last):
    """Rows are measured low, P10, P50, P90, sample size, years, signed streak.
    A gap invalidates every three-day decision touching it, even after a reset.
    """
    limits=baseline(values)
    d=first-2*DAY
    out=[]
    streak=valid=0
    while d<=last:
        x=values.get(d)
        bounds=limits[calendar_index(d)]
        if x is None or bounds is None:
            valid=streak=0
            row=None if x is None else [x,None,None,None,0,0,None]
        else:
            valid+=1
            sign=1 if x>bounds[2] else -1 if x<bounds[0] else 0
            streak=streak+sign if sign*streak>0 else sign
            row=[x,*bounds,streak if valid>=3 else None]
        if d>=first:
            out.append(row)
        d+=DAY
    return out


def station_data(code,last,first):
    url=ROOT+code+'.dly'
    with urlopen(Request(url,headers={'User-Agent':'Vigia climate research 1.0'}),timeout=10) as response:
        blob=response.read(3000001)
    if len(blob)>3000000:
        raise ValueError('Oversized station file')
    values=decode(blob,code)
    return dict(url=url,sha256=hashlib.sha256(blob).hexdigest(),
                through=max(d for d in values if d<=last).isoformat(),
                rows=series(values,first,last),retrieved=datetime.now(timezone.utc).isoformat())


_lock=threading.Lock()
_cache={}
_workers=ThreadPoolExecutor(max_workers=4,thread_name_prefix='climate')


def snapshot():
    """Only explicit reads start work. Concurrent GETs share station jobs."""
    last=datetime.now(timezone.utc).date()-DAY
    first=last-366*DAY
    with _lock:
        rows=[]
        for code,name in STATIONS.items():
            state=_cache.setdefault(code,{})
            job=state.get('job')
            if job and job.done():
                try:
                    state.update(data=job.result(),retry=time.monotonic()+21600,failed=False)
                except (OSError,ValueError,TypeError,HTTPException):
                    state.update(retry=time.monotonic()+300,failed=True)
                finally:
                    state.pop('job')
            if state.get('last')!=last:
                state.clear()
            if 'job' not in state and time.monotonic()>=state.get('retry',0):
                state.update(job=_workers.submit(station_data,code,last,first),last=last)
            data=state.get('data',{})
            status='checking' if 'job' in state else 'received'
            if state.get('failed'):
                status='retained' if data else 'unavailable'
            rows.append(dict(code=code,name=name,status=status,**data))
    return dict(version=VERSION,start=first.isoformat(),end=last.isoformat(),stations=rows,
                fields=['minimum_C','p10_C','median_C','p90_C','days','years','signed_run'])
