"""Fixed public sources, UTC 00Z runs. Temperatures in degrees C."""
from datetime import datetime, date, timezone
from urllib.request import Request, urlopen
from urllib.parse import urlencode
from hashlib import sha256
import math
import json
import extremes as climate

# NOAA ghcnd-stations.txt, latitude, longitude and metres above sea level.
# SP000008416 held back for longitude review. Madrid Barajas is a separate check.
POINTS = {
    'PO000008535': (38.7167,-9.1500,77),
    'PO000008546': (41.1331,-8.6000,93),
    'POM00008570': (39.8330,-7.4830,384),
    'SP000003195': (40.4117,-3.6781,667),
    'SP000004452': (38.8831,-6.8292,185),
    'SP000006155': (36.6667,-4.4881,7),
    'SP000008027': (43.3075,-2.0392,251),
    'SP000008181': (41.2928,2.0697,4),
    'SP000008202': (40.9592,-5.4981,790),
    'SP000008410': (37.8442,-4.8458,90),
    'SPE00120278': (40.4667,-3.5556,609.0),
    'SP000009434': (41.6617,-1.0081,247),
}
MODELS={'ecmwf_ifs025':'ECMWF IFS','gfs_global':'NOAA GFS','icon_eu':'DWD ICON'}
NAMES={**climate.STATIONS,'SPE00120278':'Madrid · Barajas'}
HORIZONS=(1,2,3)

def now():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')

def get_bytes(url):
    with urlopen(Request(url,headers={'User-Agent':'Vigia/1.0 (European climate research)'}),timeout=30) as resp:
        data=resp.read(4000001)
    if len(data)>4000000: raise ValueError('Response too large')
    return data

def run_url(day, models, points=None):
    points=points or POINTS
    query=dict(latitude=','.join(str(p[0]) for p in points.values()),
               longitude=','.join(str(p[1]) for p in points.values()),
               elevation=','.join(str(p[2]) for p in points.values()),
               models=','.join(models),hourly='temperature_2m',timezone='GMT',run=str(day)+'T00:00')
    return 'https://single-runs-api.open-meteo.com/v1/forecast?'+urlencode(query,safe=',:')

def read_run(day,models,raw,points=None):
    points=points or POINTS
    response=json.loads(raw)
    if not isinstance(response,list) or len(response)!=len(points):
        raise ValueError('Unexpected station count')
    result={}
    for i,((code,(lat,lon,height)),item) in enumerate(zip(points.items(),response)):
        if not (item.get('location_id',0)==i and abs(item['latitude']-lat)<.4 and
                abs(item['longitude']-lon)<.4 and item.get('utc_offset_seconds')==0):
            raise ValueError('Station order, position or timezone mismatch')
        times=item['hourly']['time']
        if not times or times[0]!=str(day)+'T00:00' or len(times)!=len(set(times)):
            raise ValueError('Run calendar mismatch')
        for model in models:
            key='temperature_2m'+('_'+model if len(models)>1 else '')
            temps=item['hourly'].get(key,[])
            if item['hourly_units'].get(key)!='°C' or len(temps)!=len(times): continue
            lookup=dict(zip(times,temps))
            for lead in HORIZONS:
                target=str(day+lead*climate.DAY)
                values=[lookup.get(f'{target}T{h:02d}:00') for h in range(24)]
                if all(type(t) in (float,int) and math.isfinite(t) and -80<=t<=65 for t in values):
                    result.setdefault(code,{}).setdefault(str(lead),{})[model]=min(values)
    if not result:raise ValueError('No complete forecast days')
    return result

def fetch_run(day,models=tuple(MODELS),points=None):
    url=run_url(day,models,points)
    raw=get_bytes(url)
    return dict(run=str(day),received=now(),url=url,sha256=sha256(raw).hexdigest(),
                values=read_run(day,models,raw,points))

def station(code,raw=None):
    url=climate.ROOT+code+'.dly'
    if raw is None: raw=get_bytes(url)
    values=climate.decode(raw,code)
    if not values: raise ValueError('Missing observations')
    return dict(sha256=sha256(raw).hexdigest(),received=now(),url=url,
                normal=[b[2] if b else None for b in climate.baseline(values)],
                lows={str(d):v for d,v in values.items() if d>=date(2026,4,1)})

def seed(path,run_dir,obs_dir):
    """Build portable replay inputs from saved run summaries and verified NOAA files."""
    import gzip
    from pathlib import Path
    audit=json.loads(Path('audit/results.json').read_text())
    stations={}
    for code in POINTS:
        raw=(Path(obs_dir)/(code+'.dly')).read_bytes()
        assert sha256(raw).hexdigest()==audit['inputs'][code]['sha256']
        stations[code]=station(code,raw)
        # Frozen files have an audit date, no known publication timestamp.
        stations[code]['received']=None
    runs=[json.loads(f.read_text()) for f in sorted(Path(run_dir).glob('*.json'))]
    path.write_bytes(gzip.compress(json.dumps(dict(runs=runs,stations=stations),separators=(',',':')).encode(),mtime=0))
