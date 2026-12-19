"""Standard-library VIGIA server. Only fixed public data endpoints are enabled by default."""
import gzip, subprocess, sys, signal, os, logging
import sensors, extremes, forecast
import argparse, rooms, europe, gfs
from europe import european
import care
import imagery, lens
from operations import operation
import re, math
from functools import lru_cache

import json
from pathlib import Path

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import urlopen, Request
from urllib.error import HTTPError
from urllib.parse import urlsplit
from datetime import datetime, timezone

BASE = Path(__file__).resolve().parent
ENGINE = "http://127.0.0.1:3900"  # the optional local engine process (engine/server.py)
SOURCES=json.loads((BASE/'feeds.json').read_text())
TYPES = {".mp4":"video/mp4",".png":"image/png",".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript; charset=utf-8",
         ".json": "application/json", ".zip": "application/zip"}
FILES = {"/"+f: f for f in ['cyber.js','cyber.css','names.js', 'vector.js', 'streets.js','reach.js','coverage.js',"coverage.mp4","coverage-sample.json","blackout.mp4","drill.js","locations.js","cities.json","command.js","model.js","rhine.json","relief.png","earth.js","index.html","monitor.js","workspace.css","data.json","ipma.js","fires.js","Vigia.zip","Vigia.html","review.html","controls.js","analysis.js","three.min.js"]}
TYPES[".jpg"]="image/jpeg"
FILES.update({"/"+f:f for f in ["home.js","sensors.js","globe.js","orbits.js","smoke.js","quakes.js","engine.js","satellite.min.js","foresight.js","lens.js","earth-day.jpg","earth-night.jpg","earth-relief.png"]})
FILES["/"]="index.html"
TYPES[".md"]="text/plain; charset=utf-8"
for name in ("forecast.js","forecast.css","FORECAST.md","extremes.js","extremes.css","Intelligence-Audit.md","Intelligence-Audit.html","audit/results.json"):
    FILES["/"+name]=name
def read_source(url, timeout=10):
    headers={"Cache-Control":"no-cache","Accept-Encoding":"identity"}
    if url == FOGOS: headers.update({"User-Agent":"Vigia/1.0 (public incident monitor)","Accept":"application/json"})
    if url in (SOURCES["bc"],SOURCES["record"],SOURCES["hn"]):
        headers.update({"User-Agent":"Vigia/1.0 (public RSS reader)",
                        "Accept":"application/rss+xml, application/xml, text/xml"})
    request = Request(url,headers=headers)
    with urlopen(request,timeout=timeout) as stream:
        raw = stream.read(15000001)
        if len(raw)>15000000:
            raise ValueError("Oversized product")
        return {"body":raw.decode("utf-8-sig"),"modified":stream.headers.get("Last-Modified"),
                "serverDate":stream.headers.get("Date"),"at":datetime.now(timezone.utc).isoformat()}

@lru_cache(maxsize=128)
def terrain(z,x,y):
    # Terrarium tiles are static. Only the small European analysis extent is exposed.
    if not 5<=z<=11 or not (0<=x<2**z and 0<=y<2**z):
        raise ValueError("Tile out of range")
    lon=(x+.5)/2**z*360-180
    lat=math.degrees(math.atan(math.sinh(math.pi*(1-2*(y+.5)/2**z))))
    if not (-44<=lon<=66 and 18<=lat<=81):
        raise ValueError("Outside region")
    url=f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
    with urlopen(url,timeout=10) as stream:
        raw=stream.read(1000000)
        if not raw.startswith(b"\x89PNG"):raise ValueError("Invalid tile")
        return raw


@lru_cache(maxsize=12)
def infrared(slot):
    # The MSG service accepts 15 minute acquisition times, nearest granule.
    t=datetime.fromtimestamp(slot*900,timezone.utc).strftime('%Y-%m-%dT%H:%M:00Z')
    url='https://view.eumetsat.int/geoserver/wms?service=WMS&version=1.1.1&request=GetMap&layers=msg_fes:ir108&styles=&format=image/jpeg&srs=EPSG:4326&bbox=-35,25,65,75&width=1200&height=600&time='+t
    with urlopen(url,timeout=22) as response:
        data=response.read(1500000)
        if not data.startswith(bytes([255,216])) or not data.endswith(bytes([255,217])):raise ValueError()
        return data

def atmosphere(period):
    if europe.forecast_allowed():
        try:
            return open_meteo_grid(period)
        except (ValueError,TypeError,KeyError,IndexError,OSError) as exc:
            europe.record_failure(exc)
    return gfs.forecast([(lat,lon) for lat in range(30,76,5) for lon in range(-30,66,5)],period)


@lru_cache(maxsize=2)
def open_meteo_grid(period):
    # Regular request grid, south to north. Preserve nulls for unavailable levels.
    points=[(lat,lon) for lat in range(30,76,5) for lon in range(-30,66,5)]
    url='https://api.open-meteo.com/v1/forecast?latitude='+','.join(str(p[0]) for p in points)+'&longitude='+','.join(str(p[1]) for p in points)+'&hourly=wind_speed_10m,wind_direction_10m,wind_speed_850hPa,wind_direction_850hPa,wind_speed_500hPa,wind_direction_500hPa,cloud_cover_low,cloud_cover_mid,cloud_cover_high&past_hours=25&forecast_hours=6'
    req=Request(url, headers={'User-Agent':'Vigia/1.0','Accept-Encoding':'gzip'})
    with urlopen(req,timeout=18) as res:
        import gzip
        raw=res.read(3500000)
        data=json.loads(gzip.decompress(raw) if raw.startswith(b'\x1f\x8b') else raw)
    if len(data)!=len(points):raise ValueError()
    times=data[0]['hourly']['time']
    if datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:00') not in times:raise ValueError()
    if any(row['hourly']['time']!=times for row in data):raise ValueError()
    return dict(times=times,grid=[r['hourly'] for r in data])

def cloud_product(z,x,y):
    if not (5<=z<=11 and 0<=x<2**z and 0<=y<2**z):raise ValueError("Grid out of range")
    latitudes, longitudes=[],[]
    for j in range(5):
        for i in range(5):
            lat=math.degrees(math.atan(math.sinh(math.pi*(1-2*(y+j/4)/2**z))))
            lon=(x+i/4)/2**z*360-180
            if not (18<=lat<=81 and -44<=lon<=66):raise ValueError("Outside region")
            latitudes.append(f"{lat:.4f}")
            longitudes.append(f"{lon:.4f}")
    url=("https://api.open-meteo.com/v1/forecast?latitude="+",".join(latitudes)+
         "&longitude="+",".join(longitudes)+
         "&hourly=cloud_cover_low,cloud_cover_mid,cloud_cover_high&past_days=1&forecast_days=1")
    if europe.forecast_allowed():
        try:
            return read_source(url)
        except (ValueError,OSError) as exc:
            europe.record_failure(exc)
    points=[(float(a),float(b)) for a,b in zip(latitudes,longitudes)]
    data=gfs.forecast(points,int(time.time()//3600))
    return europe.product([dict(source=gfs.PRODUCT,hourly={'time':data['times'],**field}) for field in data['grid']])

import time, threading
from datetime import timedelta

# Small time-based cache for the globe proxies. Keys hold (value, expiry).
CACHE = {}

GLOBE_CACHE = None
CACHE_LOCKS = {"orbits": threading.Lock(), "wind": threading.Lock()}

def cached(key, now, build, ttl):
    """Reuse measurements across restarts without renewing their original lifetime."""
    def expiry(value, stamp, lifetime):
        until = stamp + lifetime
        # A single GFS slice belongs to a UTC hour. A late request cannot
        # extend that hour, even if the proxy is restarted in the meantime.
        if key == 'wind' and len(value.get('times') or []) == 1:
            return min(until, stamp.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1))
        return until
    with CACHE_LOCKS[key]:
        hit = CACHE.get(key)
        if hit and hit[1] > now:
            return hit[0]
        path = GLOBE_CACHE / (key + ".json") if GLOBE_CACHE else None
        if not hit and path:
            try:
                value = json.loads(path.read_text())
                stamp = datetime.fromisoformat(value["at"])
                life = timedelta(minutes=15) if value.get("missing") else ttl
                until = expiry(value, stamp, life)
                if stamp <= now < until:
                    if key == "orbits" and not value.get("satellites"):
                        raise ValueError("Empty orbit cache")
                    if key == "wind" and not all(value.get(k) for k in ("times", "u", "v", "grid")):
                        raise ValueError("Incomplete wind cache")
                    CACHE[key] = (value, until)
                    return value
            except (OSError, KeyError, TypeError, ValueError, OverflowError):
                pass
        value, life = build()
        CACHE[key] = (value, expiry(value, now, life or ttl))
        if path:
            try:
                path.parent.mkdir(parents=True, exist_ok=True)
                work = path.with_suffix(f".{os.getpid()}.tmp")
                work.write_text(json.dumps(value, allow_nan=False))
                work.replace(path)
            except (OSError, ValueError):
                pass
        return value

# Fire satellites still observing: NOAA-20, NOAA-21 (VIIRS) and Aqua (MODIS).
# Suomi NPP data ended on 1 Nov 2026 and it was deorbited in December; Terra stopped observing on 1 Dec 2026.
SATELLITES = [43013, 54234, 27424]

def orbits(now=None):
    """Current two-line element sets from CelesTrak, six hours per download."""
    now = now or datetime.now(timezone.utc)
    def build():
        found, missing = [], []
        for cat in SATELLITES:
            try:
                req = Request(f"https://celestrak.org/NORAD/elements/gp.php?CATNR={cat}&FORMAT=TLE",
                              headers={"User-Agent": "Vigia/1.0 (orbit viewer)"})
                with urlopen(req, timeout=10) as r:
                    lines = [l.rstrip() for l in r.read(4000).decode("ascii", "replace").splitlines() if l.strip()]
                if len(lines) < 3 or not (lines[1].startswith("1 ") and lines[2].startswith("2 ")) or len(lines[2]) < 69:
                    raise ValueError("Not a TLE")
                found.append(dict(name=lines[0].strip(), catnr=cat, line1=lines[1], line2=lines[2]))
            except (OSError, ValueError, HTTPError):
                missing.append(cat)
        if not found:
            raise ValueError("No orbit data")
        result = dict(at=now.isoformat(), source="CelesTrak", satellites=found, missing=missing)
        # A partial answer is retried sooner than a complete one.
        return result, (timedelta(minutes=15) if missing else None)
    return cached("orbits", now, build, timedelta(hours=6))

WIND_GRID = dict(lat0=33, lon0=-27, step=3, nlat=14, nlon=25)

def wind(now=None):
    """850 hPa wind on a 3° grid over Europe, as u/v components, one hour per download."""
    now = now or datetime.now(timezone.utc)
    g = WIND_GRID
    points = [(g["lat0"] + j * g["step"], g["lon0"] + i * g["step"]) for j in range(g["nlat"]) for i in range(g["nlon"])]
    def primary():
        rows = []
        for k in range(0, len(points), 100):
            chunk = points[k:k + 100]
            url = ("https://api.open-meteo.com/v1/forecast?latitude=" + ",".join(str(p[0]) for p in chunk) +
                   "&longitude=" + ",".join(str(p[1]) for p in chunk) +
                   "&hourly=wind_speed_850hPa,wind_direction_850hPa&wind_speed_unit=ms&past_days=1&forecast_days=2")
            with urlopen(Request(url, headers={"User-Agent": "Vigia/1.0 (wind viewer)"}), timeout=15) as r:
                data = json.loads(r.read(20000000))
            rows += data if isinstance(data, list) else [data]
        if len(rows) != len(points):
            raise ValueError("Incomplete grid")
        return [r["hourly"] for r in rows]

    def build():
        hour = now.replace(minute=0, second=0, microsecond=0).strftime("%Y-%m-%dT%H:%M")
        try:
            if not europe.forecast_allowed():
                raise OSError("Provider quota")
            rows = primary()
            times = rows[0]["time"]
            if hour not in times or any(r["time"] != times for r in rows):
                raise ValueError("Missing or inconsistent forecast hour")
            source, factor = "Open-Meteo", 1
        except (OSError,ValueError,TypeError,KeyError,IndexError) as err:
            europe.record_failure(err)
            model = gfs.forward(points, int(now.timestamp()//3600))
            rows, times, source, factor = model["grid"], model["times"], model["source"], 1/3.6
        hour = now.replace(minute=0, second=0, microsecond=0).strftime("%Y-%m-%dT%H:%M")
        i = times.index(hour)
        lo, hi = max(0, i - 12), min(len(times), i + 13)
        u, v = [], []
        for t in range(lo, hi):
            uu, vv = [], []
            for row in rows:
                s, d = row["wind_speed_850hPa"][t], row["wind_direction_850hPa"][t]
                if s is None or d is None:
                    uu.append(None); vv.append(None)
                else:
                    a = math.radians(d)
                    s *= factor
                    uu.append(round(-s * math.sin(a), 1) + 0.0); vv.append(round(-s * math.cos(a), 1) + 0.0)
            u.append(uu); v.append(vv)
        return dict(at=now.isoformat(), source=source, level="850 hPa", grid=dict(g),
                    times=times[lo:hi], u=u, v=v), None
    return cached("wind", now, build, timedelta(hours=1))

slots=threading.BoundedSemaphore(4)

def infrastructure(kind,z,x,y):
    if not (8<=z<=11 and 0<=x<2**z and 0<=y<2**z):
        raise ValueError("Invalid area")
    # Start each tile's lifetime on successful receipt. A wall-clock boundary
    # should never evict a complete tile acquired only seconds ago.
    tile=tile_slot(kind,z,x,y)
    with tile['lock']:
        if tile['expires']<=time.monotonic():
            result=osm(kind,z,x,y)
            tile.update(value=result,expires=time.monotonic()+1800)
        return tile['value']


@lru_cache(maxsize=32)
def tile_slot(kind,z,x,y):
    return dict(lock=threading.Lock(),expires=0)


def map_query(query):
    return europe.map_query(query, budget=25, per_host=19, opener=urlopen)


def osm(kind,z,x,y):
    def lat(k):return math.degrees(math.atan(math.sinh(math.pi*(1-2*k/2**z))))
    def lon(k):return k/2**z*360-180
    south,west,north,east=lat(y+1),lon(x),lat(y),lon(x+1)
    if not (18<=south<north<=81 and -44<=west<east<=66):raise ValueError("Outside region")
    bounds=f"({south:.5f},{west:.5f},{north:.5f},{east:.5f})"
    classes='motorway|trunk|primary'+('|secondary' if z>=9 else '')
    query='[out:json][timeout:18];'+(
        f'nwr["amenity"="hospital"]{bounds};out tags center;' if kind=='hospitals'
        else f'way["highway"~"^({classes})$"]{bounds};out tags geom{bounds};')
    with slots:
        data=map_query(query)
    items=[]
    for row in data['elements']:
        tags=row.get('tags',{})
        name=tags.get('ref') or tags.get('name')
        common=dict(id=str(row['type'])+'/'+str(int(row['id'])))
        if kind=='hospitals':
            p=row.get('center',row)
            if 'lat' in p and south<=p['lat']<=north and west<=p['lon']<=east:
                items.append(dict(**common,names=care.names(tags),name=tags.get("name") or tags.get("name:en") or "Hospital",lon=p['lon'],lat=p['lat'],emergency=tags.get('emergency','unknown')))
        else:
            line=[]
            for p in row.get('geometry',[])+[None]:
                if p:
                    line.append([round(p['lon'],5),round(p['lat'],5)])
                else:
                    if len(line)>1:
                        items.append(dict(**common,names={} if tags.get("ref") else care.names(tags),name=name or tags['highway'].capitalize(),road=tags['highway'],line=line))
                    line=[]
    return dict(items=items,base=data.get('osm3s',{}).get('timestamp_osm_base'),at=datetime.now(timezone.utc).isoformat())


# Keep at most one successful public response per configured feed. Concurrent
# tabs share work, but an outage never advances the original retrieval time.
from zoneinfo import ZoneInfo
FOGOS = 'https://api.fogos.pt/v2/incidents/active'
feed_locks = {k:threading.Lock() for k in (*SOURCES,'alerts','aviation','models')}
snapshots = {}

history_lock = threading.Lock()

def history_product():
    # Allow one transient failure inside Compare's 14 second client deadline.
    url = "https://api.ipma.pt/open-data/observation/meteorology/stations/observations.json"
    with history_lock:
        previous = snapshots.get("history")
        if previous and time.monotonic() - previous[0] < 35:
            return previous[1]
        for attempt in range(2):
            try:
                result = read_source(url, timeout=6)
                data = json.loads(result["body"])
                if not isinstance(data, dict) or not any(isinstance(v,dict) and v for v in data.values()):
                    raise ValueError("Invalid history")
                snapshots["history"] = time.monotonic(), result
                return result
            except (OSError,ValueError) as error:
                if attempt or (isinstance(error, HTTPError) and error.code not in (502,503,504)):
                    raise
                time.sleep(0.35)

def fire_backup():
    receipt = read_source(FOGOS)
    feed = json.loads(receipt['body'])
    if not isinstance(feed,dict) or feed.get('success') is not True or not isinstance(feed.get('data'),list):
        raise ValueError('Invalid incident response')
    # One malformed incident used to reject the whole backup feed, so a single bad
    # row upstream left Portugal blank. Keep every valid row and count the rest.
    rows, skipped = [], 0
    for item in feed['data']:
        try:
            if not isinstance(item,dict) or not (item.get('concelho') or item.get('district')):
                raise ValueError('Missing incident fields')
            nature=item.get('nature') or item.get('natureza')
            if not isinstance(nature,str) or not nature.strip():
                raise ValueError('Missing incident type')
            start = None
            if item.get('date') and item.get('hour'):
                if re.fullmatch(r'\d{2}-\d{2}-\d{4}',item['date']):
                    start = datetime.strptime(item['date']+' '+item['hour'],'%d-%m-%Y %H:%M')
                else:
                    start = datetime.fromisoformat(item['date']+'T'+item['hour'])
                if not start.tzinfo:
                    start = start.replace(tzinfo=ZoneInfo('Europe/Lisbon'))
                start = start.isoformat()
        except (ValueError,TypeError):
            skipped += 1
            continue
        rows.append(dict(id=item.get('id'),district=item.get('district'),municipality=item.get('concelho'),
                         nature=nature,status=item.get('status'),started_at=start,
                         lat=item.get('lat'),lng=item.get('lng')))
    if feed['data'] and not rows:
        raise ValueError('No valid incidents in backup response')
    return {**receipt,'body':json.dumps(rows),'backup':'fogos','skipped':skipped,
            'incomplete':skipped>0 or (feed.get('paginator') or {}).get('totalPages',1)>1}

def read_feed(key):
    url=SOURCES[key]
    if key not in ('bc','record','hn'):
        return read_source(url)
    # A slow publisher still needs to finish inside the browser's 17 s budget.
    # Retry a transient gateway failure once. Respect rate limits and denials.
    for attempt in range(2):
        try:
            return read_source(url,timeout=7)
        except OSError as exc:
            if attempt or isinstance(exc,HTTPError) and (exc.code not in (502,503,504) or
                    (exc.headers or {}).get('Retry-After')):
                raise
            time.sleep(.4)


def source_product(key):
    with feed_locks[key]:
        previous = snapshots.get(key)
        if previous and time.monotonic()-previous[0]<35:
            return previous[1]
        try:
            if key not in SOURCES:
                data = european('/api/source/'+key)
            else:
                try:
                    data = read_feed(key)
                    if data['body'].lstrip().lower().startswith(('<html','<!doctype html')):
                        raise ValueError('Provider returned HTML')
                    if key=='civil':
                        json.loads(data['body'])
                except (ValueError,OSError) as primary:
                    if key!='civil':raise
                    try:
                        data = fire_backup()
                    except (ValueError,OSError,TypeError,KeyError) as backup:
                        logging.warning('Portugal fires: PTData failed (%s); Fogos.pt backup failed (%s)',primary,backup)
                        raise
                    logging.warning('Portugal fires: PTData failed (%s); serving Fogos.pt backup',primary)
        except (ValueError,OSError,TypeError,KeyError,IndexError):
            if previous and time.monotonic()-previous[0]<290:
                return {**previous[1],'retained':True}
            raise
        snapshots[key]=(time.monotonic(),data)
        return data

def care_product(lat,lon,radius):
    if radius not in (5,10,25,50):
        raise ValueError('Unknown search radius')
    try:
        return care.facilities(lat,lon,radius,int(time.time()//1800))
    except (ValueError,OSError):
        # The independent map tile can still locate hospitals when the broad
        # directory query fails. Never infer that an empty tile proves absence.
        x=int((lon+180)/360*256)
        y=int((1-math.asinh(math.tan(math.radians(lat)))/math.pi)*128)
        tile=infrastructure('hospitals',8,x,y)
        sites=[dict(h,category='Hospital') for h in tile['items']
               if care.distance(lat,lon,h['lat'],h['lon'])<=radius]
        if not sites:raise
        return dict(tile,items=sites,partial=True,sources=['OSM hospital tile · partial area'])

HOSTED = os.getenv("VIGIA_HOSTED") == "1"
# Origins of a static copy of the app (build_static.py) allowed to call this API,
# e.g. VIGIA_ALLOWED_ORIGINS=https://miguelalmeida0.github.io
ALLOWED_ORIGINS = {o.strip().rstrip("/") for o in os.getenv("VIGIA_ALLOWED_ORIGINS","").split(",") if o.strip()}
STATIC_CACHE = {}
COMPRESSIBLE = {".js",".css",".html",".json",".svg",".md"}
if HOSTED:
    for artifact in ("/Vigia.zip", "/Vigia.html"):
        FILES.pop(artifact, None)


class App(BaseHTTPRequestHandler):
    def end_headers(self):
        origin=self.headers.get("Origin","") if self.headers else ""
        if origin and origin in ALLOWED_ORIGINS and self.path.startswith(("/api/","/backend/","/healthz")):
            self.send_header("Access-Control-Allow-Origin",origin)
            self.send_header("Vary","Origin")
        if HOSTED:
            self.send_header("Referrer-Policy","same-origin")
            self.send_header("X-Robots-Tag","noindex, nofollow")
        super().end_headers()


    def log_message(self, fmt, *args):
        if HOSTED: return  # Keep request locations out of application logs.
        # A detached preview can lose its terminal while serving requests.
        try:
            super().log_message(fmt, *args)
        except (OSError, ValueError):
            pass

    def do_GET(self):
        path = urlsplit(self.path).path
        if path=="/healthz":
            return self.send_payload(b"ok", "text/plain")
        if path=="/backend/api/cyber":
            return self.cyber()
        if path.startswith("/api/engine/"):return self.proxy_engine()
        if path.startswith('/api/scene/'):
            sel = re.fullmatch(r"/api/scene/(-?\d{1,2}\.\d{4}),(-?\d{1,2}\.\d{4})/(\d{4}-\d{2}-\d{2})",path)
            try:
                if not sel:raise ValueError('Invalid selection')
                body,status=lens.request(float(sel[1]),float(sel[2]),sel[3])
            except ValueError:
                return self.send_json({'error':'Choose a point in Europe and a recent date.'},400)
            return self.send_json(body,status)
        if path=='/api/forecast':
            return self.send_json(forecast.service.view,200)
        if path=='/api/forecast/evidence':
            evidence=forecast.service.file
            if evidence is None:return self.send_json({'error':'Forecast archive not ready'},503)
            return self.send_payload(evidence,'application/gzip','vigia-forecasts.json.gz')
        if path=='/api/extremes':
            return self.send_payload(json.dumps(extremes.snapshot(),allow_nan=False).encode(),'application/json')
        if path in FILES:
            f=BASE/FILES[path]
            if not f.is_file():return self.send_error(404)
            if not f.name.startswith("Vigia."):return self.send_static(f)
            body=f.read_bytes()
            return self.send_payload(body,TYPES[f.suffix],f.name)
        try:
            sensor=re.fullmatch(r'/api/sensors/(fire|gnss|sky|radar|danger|flood|day[0-6])/(-?\d{1,2}\.\d{4}),(-?\d{1,2}\.\d{4})',path)
            if sensor:
                result=sensors.sample(sensor[1],float(sensor[2]),float(sensor[3]))
                if isinstance(result,bytes):return self.send_payload(result,'image/png')
                return self.send_payload(json.dumps(result,allow_nan=False).encode(),'application/json')
            if path.startswith('/api/infrared/'):
                slot=int(path.split('/')[-1])
                if not 1<=int(time.time()//900)-slot<=105:raise ValueError()
                return self.send_payload(infrared(slot),'image/jpeg')
            if path=="/api/atmosphere":return self.send_payload(json.dumps(atmosphere(int(time.time()//3600))).encode(),"application/json")
            match=re.fullmatch(r"/api/streets/([0-9]+)/([0-9]+)/([0-9]+)",path)
            if match:return self.send_payload(care.street_tile(*map(int,match.groups())),"application/vnd.mapbox-vector-tile")
            match=re.fullmatch(r"/api/basemap/([0-9]+)/([0-9]+)/([0-9]+)",path)
            if match:return self.send_payload(care.tile(*map(int,match.groups())),"image/png")
            if path.startswith("/api/hospitals/around/"):
                point,radius=path.split("/")[-2:]
                result=care_product(*care.coords(point.split(",")),int(radius))
                return self.send_payload(json.dumps(result).encode(),"application/json")
            shot=re.fullmatch(r"/api/imagery/([a-z0-9]{2,12})/(\d{4}-\d{2}-\d{2})/(\d{1,2})/(\d{1,4})/(\d{1,4})",path)
            if shot:
                # every failure says why, so the viewer can tell an ended satellite from an empty day or a dead link
                try:
                    args=(shot[1],shot[2],*map(int,shot.groups()[2:]))
                    imagery.gibs_url(*args)  # refuse unknown, ended or out-of-range requests before any fetch
                    raw=imagery.tile(*args)
                except imagery.Ended as exc:
                    return self.send_json({"error":str(exc)},410)
                except HTTPError as exc:
                    if exc.code != 404:
                        return self.send_json({"error":f"NASA GIBS request failed (HTTP {exc.code}). Try again later."},502)
                    return self.send_json({"error":f"NASA GIBS has no image for this layer, date and place (HTTP {exc.code})"},404)
                except ValueError as exc:
                    return self.send_json({"error":str(exc)},400)
                except OSError as exc:
                    return self.send_json({"error":"NASA GIBS did not answer: "+str(getattr(exc,"reason",exc))[:120]},502)
                return self.send_payload(raw,"image/png" if raw.startswith(b"\x89PNG") else "image/jpeg")
            grid=re.fullmatch(r"/api/(dem|cloud|hospitals|roads)/(\d{1,2})/(\d{1,4})/(\d{1,4})",path)
            if grid:
                args=list(map(int,grid.groups()[1:]))
                if grid[1]=="dem":
                    return self.send_payload(terrain(*args),"image/png")
                result=cloud_product(*args) if grid[1]=="cloud" else infrastructure(grid[1],*args)
            elif path.startswith('/api/source/') and path[12:] in feed_locks:
                result=source_product(path[12:])
            elif path=='/api/defence'  or path.startswith(('/api/ops/regional/','/api/ops/streets/')):
                result=european(path)
            elif path.startswith("/api/ops/"):
                result=operation(path)
            elif path=="/api/orbits":
                result=orbits()
            elif path=="/api/wind":
                result=wind()
            elif path=="/api/history":
                result=history_product()
            elif path=="/api/v10/events" and getattr(self.server,"core",False):
                result=json.loads(read_source("http://127.0.0.1:4173/api/v10/events?projection=operator")["body"])
            else:
                return self.send_error(404)
            return self.send_payload(json.dumps(result).encode(),"application/json")
        except HTTPError as exc:
            self.send_error(503 if exc.code==503 else 502, "Provider unavailable")
        except (BrokenPipeError,ConnectionResetError):
            return
        except (ValueError, OSError, TypeError,KeyError,IndexError):
            return self.send_error(502, "Provider unavailable")
    def cyber(self):
        try:
            with (BASE/".tmp/cyber/snapshot.json").open("rb") as file:
                stat=os.fstat(file.fileno())
                tag=f'W/"cy-{stat.st_mtime_ns:x}-{stat.st_size:x}"'
                same=tag in self.headers.get("If-None-Match","").split(", ")
                compress=bool(re.search(r"(?:^|,)\s*gzip\s*(?:,|$)",self.headers.get("Accept-Encoding",""),re.I))
                if not same:
                    body=file.read()
                    if compress:body=gzip.compress(body,compresslevel=2,mtime=0)
        except FileNotFoundError:
            self.send_response(503)
            self.send_header("Retry-After","3")
            self.send_header("Cache-Control","no-store")
            self.end_headers()
            return
        self.send_response(304 if same else 200)
        self.send_header("ETag",tag)
        self.send_header("Cache-Control","private, no-cache")
        self.send_header("Vary","Accept-Encoding")
        self.send_header("X-Content-Type-Options","nosniff")
        if not same:
            self.send_header("Content-Type","application/json")
            self.send_header("Content-Length",str(len(body)))
            if compress:self.send_header("Content-Encoding","gzip")
        self.end_headers()
        if not same and self.command!="HEAD":self.wfile.write(body)

    def proxy_engine(self):
        """Forward /api/engine/<path> to the local engine; 503 when it is not running."""
        if not re.fullmatch(r"/api/engine/[a-zA-Z0-9_@/-]+(?:\.png)?",self.path):
            return self.send_json({"error":"Invalid engine path"},400)
        size=int(self.headers.get("Content-Length") or 0) if self.command=="POST" else 0
        if not 0<=size<=2_000_000:return self.send_json({"error":"Invalid request size"},413)
        body=self.rfile.read(size) if size else None
        target=ENGINE+self.path[len("/api/engine"):]
        req=Request(target,data=body,method=self.command,headers={"Content-Type":"application/json"})
        try:
            with urlopen(req,timeout=15) as r:
                data=r.read(60_000_000);code=r.status;mime=r.headers.get("Content-Type","application/json")
        except HTTPError as exc:
            data=exc.read();code=exc.code;mime=exc.headers.get("Content-Type","application/json")
        except (OSError,ValueError):
            return self.send_json({"error":"engine offline"},503)
        self.send_response(code)
        self.send_header("Content-Type",mime)
        self.send_header("Content-Length",str(len(data)))
        self.send_header("Cache-Control","no-store")
        self.end_headers()
        self.wfile.write(data)
    def do_OPTIONS(self):
        # CORS preflight from an allowed static origin; everything else is refused.
        if self.headers.get("Origin","") not in ALLOWED_ORIGINS or not self.path.startswith(("/api/","/backend/")):
            return self.send_error(403)
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods","GET, POST, HEAD")
        self.send_header("Access-Control-Allow-Headers","Content-Type")
        self.send_header("Access-Control-Max-Age","600")
        self.end_headers()
    def do_POST(self):
        if self.path=="/api/room":return rooms.respond(self)
        if not (self.headers.get("Content-Length") or "0").isdigit():
            return self.send_json({"error":"Invalid request size"},400)
        if urlsplit(self.path).path.startswith("/api/engine/"):return self.proxy_engine()
        self.close_connection=True
        return self.send_error(404)
    def send_json(self,obj,code):
        body=json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type","application/json")
        self.send_header("Content-Length",str(len(body)))
        self.send_header("Cache-Control","no-store")
        self.end_headers()
        self.wfile.write(body)
    def send_static(self, f):
        """App files: gzip text once per file version, revalidate with an ETag."""
        st=f.stat()
        entry=STATIC_CACHE.get(f)
        if not entry or entry[0]!=(st.st_mtime_ns,st.st_size):
            raw=f.read_bytes()
            if HOSTED and f.name=="index.html":
                raw=raw.replace(b'<script src="engine.js"></script>', b'')
            packed=gzip.compress(raw,6,mtime=0) if f.suffix in COMPRESSIBLE and len(raw)>1024 else None
            tag='W/"%x-%x-%d"'%(st.st_mtime_ns,st.st_size,HOSTED)
            entry=STATIC_CACHE[f]=((st.st_mtime_ns,st.st_size),tag,raw,packed)
        _,tag,raw,packed=entry
        modified=self.date_time_string(int(entry[0][0]//1_000_000_000))
        # This server answers HTTP/1.0, and Chrome ignores ETags on 1.0 responses, so
        # Last-Modified is the validator browsers actually send back.
        inm=self.headers.get("If-None-Match")
        if (tag in [t.strip() for t in inm.split(",")]) if inm else self.headers.get("If-Modified-Since")==modified:
            self.send_response(304)
            self.send_header("ETag",tag)
            self.send_header("Last-Modified",modified)
            self.send_header("Cache-Control","no-cache")
            self.end_headers()
            return
        gz=packed is not None and re.search(r"(?:^|,)\s*gzip\s*(?:;|,|$)",self.headers.get("Accept-Encoding",""),re.I)
        body=packed if gz else raw
        self.send_response(200)
        self.send_header("Content-Type",TYPES[f.suffix])
        self.send_header("Content-Length",str(len(body)))
        self.send_header("ETag",tag)
        self.send_header("Last-Modified",modified)
        self.send_header("Cache-Control","public, max-age=604800" if f.name.startswith("earth-") else "no-cache")
        self.send_header("Vary","Accept-Encoding")
        self.send_header("X-Content-Type-Options","nosniff")
        if gz:self.send_header("Content-Encoding","gzip")
        self.end_headers()
        if self.command!="HEAD":self.wfile.write(body)
    def send_payload(self, body, mime, filename=None):
        self.send_response(200)
        self.send_header("Content-Type",mime)
        self.send_header("Content-Length",str(len(body)))
        cache="public, max-age=604800" if self.path.startswith(("/api/basemap/","/api/streets/","/earth-")) else "no-store"
        if self.path.startswith("/api/imagery/"):cache="public, max-age=300"
        self.send_header("Cache-Control",cache)
        self.send_header("X-Content-Type-Options","nosniff")
        if filename:self.send_header("Content-Disposition",'attachment; filename="'+filename+'"')
        self.end_headers()
        if self.command!="HEAD":self.wfile.write(body)
    do_HEAD=do_GET

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--host",default="127.0.0.1")
    parser.add_argument("--port",default=3000,type=int)
    parser.add_argument("--core",action="store_true",help="Allow reading public VIGIA v10 events on localhost:4173")
    args=parser.parse_args()
    GLOBE_CACHE = BASE / ".tmp" / "globe"
    if args.core and args.host!="127.0.0.1":parser.error("--core requires a loopback server")
    ThreadingHTTPServer.request_queue_size=64
    httpd=ThreadingHTTPServer((args.host,args.port),App)
    httpd.core=args.core
    forecast.start()
    print(f"Vigia is running at http://{args.host}:{args.port}  ·  open it in your browser  ·  Ctrl+C to stop",flush=True)
    def stop(*_):
        raise SystemExit
    signal.signal(signal.SIGTERM,stop)
    worker=subprocess.Popen([sys.executable,"-B",str(BASE/"scripts/cyber/collect.py")], start_new_session=True)
    try:
        httpd.serve_forever()
    finally:
        httpd.server_close()
        if worker.poll() is None:
            if os.name=="posix":os.killpg(worker.pid,signal.SIGTERM)
            else:worker.terminate()
            worker.wait()
