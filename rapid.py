"""Near-real-time METAR observations. Always separate from the GHCN-Daily target."""
import csv
from datetime import datetime, timezone, timedelta
from hashlib import sha256
import gzip
import zlib
import io
import json
import math
from pathlib import Path

import forecast_sources as src

SITES=json.loads(Path(__file__).with_name('forecast-sites.json').read_text())
EU={k:v['point'] for k,v in SITES.items() if k not in src.POINTS}
AIRPORTS={v['airport']:(k,v['point']) for k,v in SITES.items() if v['airport']}
URLS={
    'NOAA':'https://aviationweather.gov/data/cache/metars.cache.csv.gz',
    'IEM':'https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station='+
          '&station='.join(sorted(AIRPORTS))+'&data=tmpc&hours=48&tz=Etc%2FUTC&format=onlycomma&latlon=yes'
}

def decode(provider,body,now):
    if provider=='NOAA':
        with gzip.GzipFile(fileobj=io.BytesIO(body)) as fh:
            body=fh.read(8000001)
            if len(body)>8000000:raise ValueError('Oversized METAR feed')
    reader=csv.DictReader(io.StringIO(body.decode('utf-8-sig')))
    if provider=='NOAA':
        keys=('station_id','observation_time','latitude','longitude','temp_c')
    else:
        keys=('station','valid','lat','lon','tmpc')
    if not set(keys).issubset(reader.fieldnames or []):raise ValueError('METAR schema changed')
    readings=[]
    for row in reader:
        airport,stamp,lat,lon,t=(row.get(k) for k in keys)
        if airport not in AIRPORTS:continue
        station,(x,y,_) = AIRPORTS[airport]
        try:
            val=float(t)
            if provider=='IEM':
                when=datetime.strptime(stamp,'%Y-%m-%d %H:%M').replace(tzinfo=timezone.utc)
            else:
                when=datetime.fromisoformat(stamp.replace('Z','+00:00')).astimezone(timezone.utc)
            if not (timedelta(0)<=now-when<=timedelta(hours=49) and -80<=val<=65):continue
            lat,lon=float(lat),float(lon)
            if not (-90<=lat<=90 and -180<=lon<=180):continue
            hav=math.sin(math.radians(lat-x)/2)**2+math.cos(math.radians(lat))*math.cos(math.radians(x))*math.sin(math.radians(lon-y)/2)**2
            distance=12742*math.asin(math.sqrt(hav))
            if distance>25:continue
        except (ValueError,TypeError,AttributeError):continue
        readings.append((station,when.isoformat(timespec='minutes'),val,round(distance,1)))
    if not readings:raise ValueError('No valid airport readings')
    return readings

def update(db,now,fetch=None,offline=False):
    """Deduplicate mirrored METARs by observation minute. Retain one week for checks."""
    db.execute('CREATE TABLE IF NOT EXISTS airport (site TEXT, stamp TEXT, temp REAL, km REAL, provider TEXT, received TEXT, digest TEXT, PRIMARY KEY(site,stamp))')
    fetch=fetch or src.get_bytes
    health={}
    for provider,url in (() if offline else URLS.items()):
        try:
            body=fetch(url)
            readings=decode(provider,body,now)
        except (OSError,ValueError,zlib.error,EOFError,csv.Error,UnicodeError):
            health[provider]=dict(url=url,received=False)
            continue
        digest=sha256(body).hexdigest()
        health[provider]=dict(url=url,received=True,rows=len(readings),sha256=digest)
        with db:
            db.executemany("""INSERT INTO airport VALUES (?,?,?,?,?,?,?)
                ON CONFLICT(site,stamp) DO UPDATE SET temp=excluded.temp,km=excluded.km,
                provider=excluded.provider,received=excluded.received,digest=excluded.digest
                WHERE airport.provider='IEM' AND excluded.provider='NOAA'""",
                [(*r,provider,now.isoformat(timespec='seconds'),digest) for r in readings])
    with db:
        db.execute('DELETE FROM airport WHERE stamp<?',((now-timedelta(days=7)).isoformat(timespec='minutes'),))
    points={}
    evidence=[]
    for code,stamp,t,km,provider,received,digest in db.execute('SELECT * FROM airport ORDER BY stamp'):
        when=datetime.fromisoformat(stamp)
        if when>now:continue
        evidence.append([code,stamp,t,km,provider,received,digest])
        view=points.setdefault(code,{'airport':SITES[code]['airport'],'daily':{}})
        view.update(time=stamp,temp=t,km=km,provider=provider)
        day=view['daily'].setdefault(stamp[:10],{})
        day[when.hour]=min(day.get(when.hour,t),t)
    yesterday=str(now.date()-src.climate.DAY)
    for code,v in points.items():
        v['daily']={k:{'hours':len(h),'minimum':min(h.values()) if len(h)==24 and k<str(now.date()) else None}
                    for k,h in v['daily'].items()}
        v['yesterday']=v['daily'].get(yesterday,dict(hours=0,minimum=None))
        v['yesterday']['date']=yesterday
    return dict(checked=None if offline else now.isoformat(timespec='seconds'),feeds=health,points=points),evidence
