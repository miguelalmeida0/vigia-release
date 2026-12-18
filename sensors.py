"""Public observation adapters. No aircraft identifiers leave the aggregator."""
import datetime as dt, json, math, time, threading, functools, os
from concurrent.futures import ThreadPoolExecutor
from urllib.request import urlopen,Request
from urllib.error import HTTPError
from urllib.parse import urlencode
from xml.etree import ElementTree as xml
from io import BytesIO

def read(url,**params):
    req=Request(url+('?' + urlencode(params) if params else ''),headers={'User-Agent':'Vigia/1.0'})
    with urlopen(req,timeout=12) as res:
        data=res.read(10000001)
        if len(data)>10000000: raise ValueError('Response too large')
        return data

def attempt(fn,*args):
    try:return fn(*args)
    except Exception:return None

def sky(y,x,now):
    def group(param):
        lines=read('https://celestrak.org/NORAD/elements/gp.php',FORMAT='TLE',**param).decode().splitlines()
        return {int(a[2:7]):[a,b] for a,b in zip(lines,lines[1:]) if a.startswith('1 ') and b.startswith('2 ')}
    def cloud():
        return json.loads(read('https://api.open-meteo.com/v1/forecast',latitude=y,longitude=x,hourly='cloud_cover',forecast_days=3))['hourly']
    groups=[{'GROUP':'resource'},{'NAME':'SENTINEL-1'},{'GROUP':'weather'}]
    with ThreadPoolExecutor(4) as pool:
        forecast=pool.submit(attempt,cloud)
        data={}
        for part in pool.map(lambda p:attempt(group,p),groups): data.update(part or {})
    ids=[62261,66315,40697,42063,60989,39084,49260,43013,54234,27424]
    return dict(elements={k:data[k] for k in ids if k in data},cloud=forecast.result())

history={}
guard=threading.Lock()
def integrity(y,x,now):
    url=f'https://api.adsb.lol/v2/lat/{y}/lon/{x}/dist/150'
    try:
        data=json.loads(read(url))
    except (HTTPError,TimeoutError) as err:
        if isinstance(err,HTTPError) and err.code not in (502,503,504):raise
        time.sleep(1)
        data=json.loads(read(url))
    at=data['now']
    if at>1e11:at/=1000
    if abs(now.timestamp()-at)>300:raise ValueError('Expired')
    hour=int(at//3600)
    with guard:
        for t in list(history):
            if t<hour-23:del history[t]
        cells=history.setdefault(hour,{})
        sample=int(at//60)
        key=(y,x)
        if key not in cells:
            if len(cells)>=64:del cells[next(iter(cells))]
            cells[key]={}
        batch=cells[key].setdefault(sample,{})
        if not batch:
            for a in data['ac']:
                if a.get('seen_pos',999)>60 or not all(isinstance(a.get(k),(int,float)) for k in ['lat','lon','nic']):continue
                if not 0<=a['nic']<=11:continue
                c=(math.floor(a['lat']*2)/2+.25,math.floor(a['lon']*2)/2+.25)
                v=batch.setdefault(c,[0,0]);v[0]+=1;v[1]+=a['nic']<7
        out=[]
        for h in sorted(history,reverse=True):
            counts={}
            for snap in history[h].get(key,{}).values():
                for c,(n,l) in snap.items():
                    v=counts.setdefault(c,[0,0]);v[0]+=n;v[1]+=l
            if counts:out.append(dict(hour=h,cells=[[*k,*v] for k,v in counts.items()]))
        return dict(at=at,hours=out)

def layer(kind,y,x,date,point=False):
    flood=kind=='flood'
    url='https://geoserver.gfm.eodc.eu/geoserver/gfm/wms' if flood else 'https://maps.effis.emergency.copernicus.eu/effis'
    name='observed_flood_extent' if flood else 'mf010.fwi'
    dx=.65/math.cos(math.radians(y))
    box=','.join(str(a) for a in (x-dx,y-.65,x+dx,y+.65))
    params=dict(service='WMS',version='1.1.1',request='GetMap',srs='EPSG:4326',layers=name,bbox=box,width=513,height=513,time=date,styles='',format='image/png',transparent='TRUE')
    if point:
        params.update(request='GetFeatureInfo',query_layers=name,x=256,y=256,info_format='application/json')
        rows=json.loads(read(url,**params))['features']
        return rows[0]['properties']['GRAY_INDEX'] if rows else None
    raw=read(url,**params)
    if not raw.startswith(b'\x89PNG'):raise ValueError('Tile')
    return raw

def floods(y,x,now):
    days=[str(now.date()-dt.timedelta(days=i)) for i in range(7)]
    with ThreadPoolExecutor(3) as pool:
        values=list(pool.map(lambda d:attempt(layer,'flood',y,x,d,True),days))
    return dict(days=list(zip(days,values)))

def lightning(y,x,now):
    # FMI cloud-to-ground observations cover Finland and its vicinity.
    data=[]
    if 58<=y<=71 and 19<=x<=33:
        root=xml.fromstring(read('https://opendata.fmi.fi/wfs',request='getFeature',storedquery_id='fmi::observations::lightning::simple',
            bbox=f'{x-1},{y-.65},{x+1},{y+.65}',starttime=(now-dt.timedelta(hours=24)).strftime('%Y-%m-%dT%H:%M:%SZ')))
        if root.get('numberReturned') is None:raise ValueError()
        for item in root.findall('.//{*}BsWfsElement'):
            if item.findtext('{*}ParameterName')!='cloud_indicator' or float(item.findtext('{*}ParameterValue'))!=0:continue
            a,b=map(float,item.findtext('.//{*}pos').split())
            data.append([a,b,item.findtext('{*}Time')])
    else:data=None
    return dict(strikes=data,date=str(now.date()),flashes=attempt(flash_areas,y,x,now))

def radar(y,x,now):
    base='https://planetarycomputer.microsoft.com/api/stac/v1/search'
    entries=json.loads(read(base,collections='sentinel-1-rtc',bbox=f'{x-.01},{y-.01},{x+.01},{y+.01}',limit=60))['features']
    pairs={}
    for e in sorted(entries,key=lambda r:r['properties']['datetime'],reverse=True):
        p=e['properties'];key=(p.get('sat:relative_orbit'),p.get('sat:orbit_state'))
        if None in key or 'vv' not in e['assets']:continue
        if key not in pairs:pairs[key]=e;continue
        late=pairs[key]
        if late['properties']['datetime'][:10]==p['datetime'][:10]:continue
        return dict(orbit=key,scenes=[q['id'] for q in (e,late)],dates=[q['properties']['datetime'] for q in (e,late)],cells=attempt(compare,y,x,e,late))
    return dict(scenes=[])

def compare(y,x,*entries):
    import numpy as np
    # Request a shared geographic window from the provider's tiler. Keep
    # linear power and validity separately. PNG contrast stretches are invalid.
    dy=10.08/111.32
    dx=dy/math.cos(math.radians(y))
    box=','.join(f'{v:.7f}' for v in (x-dx,y-dy,x+dx,y+dy))
    def tile(e):
        raw=read(f'https://planetarycomputer.microsoft.com/api/data/v1/item/bbox/{box}/1008x1008.npy',
                 collection='sentinel-1-rtc',item=e['id'],assets='vv',resampling='average')
        data=np.load(BytesIO(raw),allow_pickle=False)
        if data.shape!=(2,1008,1008):raise ValueError('Missing mask')
        return np.where(data[1]==255,data[0],np.nan)
    with ThreadPoolExecutor(2) as pool:
        arrays=list(pool.map(tile,entries))
    a,b=arrays
    mask=(a>0)&(b>0)&np.isfinite(a)&np.isfinite(b)
    def blocks(v):return v.reshape(9,112,9,112).transpose(0,2,1,3)
    def power(v):return blocks(np.where(mask,v,0)).sum((2,3),dtype=float)
    with np.errstate(all='ignore'): diff=10*np.log10(power(b)/power(a))
    return [round(float(d),2) if c>=.9 and np.isfinite(d) else None for d,c in zip(diff.flat,blocks(mask).mean((2,3)).flat)]

@functools.lru_cache(maxsize=48)
def acquire(name,y,x,slot):
    now=dt.datetime.now(dt.timezone.utc)
    if name.startswith('day'):
        return layer('flood',y,x,str(now.date()-dt.timedelta(days=int(name[-1]))))
    if name=='danger':return layer('danger',y,x,str(now.date()))
    v={'sky':sky,'gnss':integrity,'flood':floods,'fire':lightning,'radar':radar}[name](y,x,now)
    return dict(v,checked=now.isoformat())

def sample(name,y,x):
    if not (34<=y<=72 and -26<=x<=46):raise ValueError()
    return acquire(name,y,x,int(time.time()//(60 if name=='gnss' else 300)))

def flash_areas(y,x,now):
    from PIL import Image
    if y>69.35:return None
    dx=.65/math.cos(math.radians(y))
    box=','.join(str(a) for a in (x-dx,y-.65,x+dx,y+.65))
    # Request a trailing half hour, allowing 20 minutes for publication.
    end=int(now.timestamp()//300)*300-1200
    def scan(sec):
        stamp=dt.datetime.fromtimestamp(sec,dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:00Z')
        raw=read('https://view.eumetsat.int/geoserver/wms',service='WMS',version='1.1.1',request='GetMap',
           layers='mtg_fd:li_afa',srs='EPSG:4326',bbox=box,width=513,height=513,format='image/png',transparent='true',time=stamp)
        im=Image.open(BytesIO(raw)).convert('RGBA')
        if im.size!=(513,513):raise ValueError()
        alpha=im.getchannel('A')
        # Bin displayed flash footprints at ~9 km. Never count them as strikes.
        return [[y+.65-(j+.5)*1.3/16,x-dx+(i+.5)*2*dx/16,stamp] for j in range(16) for i in range(16)
                if alpha.crop((i*32,j*32,i*32+32,j*32+32)).getbbox()]
    with ThreadPoolExecutor(3) as pool:
        parts=list(pool.map(lambda sec:attempt(scan,sec),range(end-1500,end+1,300)))
    return dict(received=sum(p is not None for p in parts),end=end,areas=[a for p in parts if p for a in p])
