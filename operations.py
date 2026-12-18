"""Public reference data and time-limited network observations."""
import json, math, time, zipfile, struct, re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from urllib.request import Request, urlopen
from email.utils import parsedate_to_datetime

IP='https://utility.arcgis.com/usrsvcs/servers/98bffc4ef35b4e18a03641918c5d07dd/rest/services/webapps/viajar_na_estrada2024/MapServer/'
SNS='https://transparencia.sns.gov.pt/api/explore/v2.1/catalog/datasets/ocupacao-do-internamento/records?order_by=tempo%20desc&limit=100'
def now():
    return datetime.now(timezone.utc).isoformat()

def public(url,live=False):
    req=Request(url,headers={'User-Agent':'Vigia/1.0 (public data viewer)','Cache-Control':'no-cache'})
    with urlopen(req,timeout=12) as res:
        if live:
            stamp=parsedate_to_datetime(res.headers.get('Date',''))
            if abs(stamp.timestamp()-time.time())>300 or int(res.headers.get('Age',0))>300:
                raise ValueError('Stale source')
        return json.loads(res.read(5000000))

@lru_cache(maxsize=3)
def occupancy(period):
    rows=public(SNS)['results']
    if not rows:raise ValueError('No observations')
    latest=max(r['tempo'] for r in rows)
    return dict(at=now(),month=latest,items=[dict(name=r['instituicao'],beds=r['lotacao_praticada'],
        occupancy=r['taxa_anual_de_ocupacao_em_internamento'],**r['localizacao_geografica'])
        for r in rows if r['tempo']==latest and r.get('localizacao_geografica')])

def notices(records,ms):
    result=[]
    for row in records:
        a=row['attributes']
        if a['estado']!='ativo' or (a.get('datainicio') or 0)>ms or (a.get('datafim') and a['datafim']<=ms):continue
        note=a.get('commentsummary') or ''
        result.append(dict(name=a['description'],note=note[:1500],type=a['tipo'],lat=a['latitude'],lon=a['longitude'],
            direction=a.get('direction'),start=a.get('datainicio'),end=a.get('datafim'),
            closure=bool(re.search(r'\b(corte total|interdição total|encerramento total)\b',note,re.I))))
    return result

@lru_cache(maxsize=3)
def traffic(period):
    def get(i):
        try:
            payload=public(IP+str(i)+'/query?where=1%3D1&outFields=*&outSR=4326&f=json',True)
            if payload.get('exceededTransferLimit'):return None
            return notices(payload['features'],time.time()*1000)
        except (OSError,ValueError,TypeError,KeyError):return None
    with ThreadPoolExecutor(3) as pool: groups=list(pool.map(get,[0,1,2]))
    if all(g is None for g in groups):raise ValueError('No traffic layers')
    return dict(at=now(),layers=sum(g is not None for g in groups),items=[v for g in groups if g for v in g])

def coords(values):
    lat,lon=map(float,values)
    if not (32<=lat<=82 and -32<=lon<=69):raise ValueError('Outside region')
    return lat,lon

@lru_cache(maxsize=8)
def grid(row,col):
    with zipfile.ZipFile(Path(__file__).with_name('population.zip')) as z:
        try:return z.read(f'R{row}_C{col}')
        except KeyError:return None

# GHS-POP 2025, World Mollweide, 1 km. Intersect cell centres with a
# geodesic circle, taking the latitude-dependent cell width into account.
@lru_cache(maxsize=128)
def exposure(lat,lon,cells=False):
    phi=math.radians(lat)
    t=phi
    for _ in range(10):
        t-=(2*t+math.sin(2*t)-math.pi*math.sin(phi))/(2+2*math.cos(2*t))
    width=math.sqrt(2)*6378.137
    cy=width*math.sin(t)
    counts={5:0,10:0,25:0,50:0}
    missing=set()
    samples=[]
    for j in range(math.floor(cy)-68,math.floor(cy)+69):
        theta=math.asin((j+.5)/width)
        p=math.asin((2*theta+math.sin(2*theta))/math.pi)
        if abs(p-phi)*6371>50:continue
        unit=2*width*math.cos(theta)/math.pi
        cx=unit*math.radians(lon)
        dx=math.ceil(51*unit/(6371*math.cos(p)))+1
        for i in range(math.floor(cx)-dx,math.floor(cx)+dx+1):
            delta=(i+.5-cx)/unit
            d=12742*math.asin(math.sqrt(math.sin((p-phi)/2)**2+math.cos(p)*math.cos(phi)*math.sin(delta/2)**2))
            if d>50:continue
            row,y=divmod(8999-j,1000)
            col,x=divmod(i+18041,1000)
            tile=grid(row+1,col+1)
            n=math.expm1(struct.unpack_from('<H',tile,2*(y*1000+x))[0]/5000) if tile else 0
            if cells and d<=10:
                samples.append([round(math.degrees((i+.5)/unit),5),round(math.degrees(p),5),None if not tile else round(n)])
            for r in counts:
                if d<=r:
                    if tile is None:missing.add(r)
                    counts[r]+=n
    if cells:return samples
    return dict(counts={r:None if r in missing else round(n) for r,n in counts.items()},year=2025)

@lru_cache(maxsize=96)
def journey(lat,lon,lat2,lon2,period):
    if math.hypot(lat-lat2,(lon-lon2)*math.cos(math.radians(lat)))>.55:raise ValueError('Distance')
    url=f'https://router.project-osrm.org/route/v1/driving/{lon},{lat};{lon2},{lat2}?overview=full&geometries=geojson&steps=true'
    data=public(url)
    if data.get('code')!='Ok' or not data.get('routes'):raise ValueError('No path')
    route=data['routes'][0]
    return dict(at=now(),minutes=round(route['duration']/60,1),km=round(route['distance']/1000,1),
        snap=round(max(w['distance'] for w in data['waypoints'])),line=route['geometry']['coordinates'],
        refs=sorted({step.get('ref') for leg in route['legs'] for step in leg['steps'] if step.get('ref')}))

@lru_cache(maxsize=64)
def wind(lat,lon,period):
    """Hourly 10 m wind for the current UTC hour and the next eight, from Open-Meteo."""
    url=(f'https://api.open-meteo.com/v1/forecast?latitude={lat:.4f}&longitude={lon:.4f}'
         '&hourly=wind_speed_10m,wind_direction_10m&wind_speed_unit=kmh&timezone=UTC&past_days=1&forecast_days=2')
    import europe, gfs
    try:
        if not europe.forecast_allowed():
            raise OSError("Provider quota")
        data=public(url)['hourly']
        source='Open-Meteo'
    except OSError as exc:
        europe.record_failure(exc)
        forecast=gfs.forward([(lat,lon)],int(time.time()//3600),8)
        data=dict(forecast['grid'][0],time=forecast['times'])
        source=forecast['source']
    base=datetime.now(timezone.utc).replace(minute=0,second=0,microsecond=0)
    start=base.strftime('%Y-%m-%dT%H:00')
    i=data['time'].index(start)
    hours=[]
    for k in range(9):
        speed,direction=data['wind_speed_10m'][i+k],data['wind_direction_10m'][i+k]
        if not isinstance(speed,(int,float)) or not isinstance(direction,(int,float)):raise ValueError('Gap in model')
        hours.append(dict(t=k,speed=round(speed,1),**{'from':round(direction)}))
    return dict(at=now(),start=base.isoformat(),hours=hours,source=source)

def operation(path):
    point=re.fullmatch(r'/api/ops/wind/(-?\d{1,2}(?:\.\d{1,5})?),(-?\d{1,2}(?:\.\d{1,5})?)',path)
    if point:return wind(*coords(point.groups()),int(time.time()/1800))
    if path=='/api/ops/traffic':return traffic(int(time.time()/120))
    if path=='/api/ops/wards':return occupancy(int(time.time()/3600))
    match=re.fullmatch(r'/api/ops/(population|journey|cells|surface)/(-?\d{1,2}(?:\.\d{1,5})?,-?\d{1,2}(?:\.\d{1,5})?)(?:/(-?\d{1,2}(?:\.\d{1,5})?,-?\d{1,2}(?:\.\d{1,5})?))?',path)
    if not match:raise ValueError('Unknown request')
    origin=coords(match[2].split(','))
    if match[1]=='surface' and not match[3]:return surface(*origin,int(time.time()/86400))
    if match[1]=='cells' and not match[3]:return exposure(*origin,True)
    if match[1]=='population' and not match[3]:return exposure(*origin)
    if match[1]=='journey' and match[3]:return journey(*origin,*coords(match[3].split(',')),int(time.time()/1800))
    raise ValueError('Missing point')

@lru_cache(maxsize=6)
def surface(lat, lon, day):
    """Bounded OSM sample. Failure leaves network reachability unknown."""
    from urllib.parse import quote
    dx = .075 / math.cos(math.radians(lat))
    box = f"{lat-.075:.4f},{lon-dx:.4f},{lat+.075:.4f},{lon+dx:.4f}"
    roads = 'motorway|trunk|primary|secondary|tertiary|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link|unclassified'
    query = f'[out:json][timeout:25];way["highway"~"^({roads})$"]({box});out body geom;'
    for host in ('overpass.openstreetmap.fr','overpass-api.de'):
        req = Request('https://'+host+'/api/interpreter?data='+quote(query),headers={'User-Agent':'VigiaCrisisMonitor/1.1'})
        try:
            with urlopen(req, timeout=27) as stream:
                data=json.loads(stream.read(30000000))
            if data.get('elements') and not data.get('remark'):
                break
        except (OSError,ValueError):
            continue
    else:
        raise ValueError('Network unavailable')
    vertices, ways, ids = [], [], {}
    for way in data['elements']:
        tags=way['tags']
        if any(tags.get(k) in ('no','private') for k in ('access','motor_vehicle')):continue
        chain=[]
        for n,g in zip(way['nodes'],way['geometry']):
            if n not in ids:
                ids[n]=len(vertices)
                vertices.append([round(g['lon'],6),round(g['lat'],6)])
            chain.append(ids[n])
        if tags.get('oneway')=='-1':chain.reverse()
        one=tags.get('oneway') in ('yes','1','-1') or (tags.get('oneway')!='no' and (tags.get('junction')=='roundabout' or tags['highway']=='motorway'))
        ways.append([int(one),chain])
    return dict(vertices=vertices,ways=ways,provider=host,at=data['osm3s']['timestamp_osm_base'])
