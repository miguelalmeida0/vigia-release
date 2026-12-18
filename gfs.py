"""NOAA GFS fallback for the European wind and cloud layers.

Only fixed 1 degree products are read. GDAL is optional. Longitude wrapping,
forecast hour, index, range and band count must agree before sampling.
"""
from array import array
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from functools import lru_cache
from importlib.util import find_spec
import math
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
from urllib.request import Request, urlopen

FIELDS = [(field, level) for level in ('10 m above ground', '850 mb', '500 mb')
          for field in ('UGRD', 'VGRD')] + [
    ('LCDC', 'low cloud layer'), ('MCDC', 'middle cloud layer'), ('HCDC', 'high cloud layer')]
LOCK = threading.Lock()
PRODUCT = 'NOAA GFS'
CLOUDS = ['cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high']


def utc(hour):
    return datetime.fromtimestamp(hour * 3600, timezone.utc)


def read_range(url, start, end):
    size = end - start
    if not 0 < size < 800000:
        raise ValueError('Unexpected GFS band size')
    req = Request(url, headers={'Range':f'bytes={start}-{end-1}'})
    with urlopen(req, timeout=7) as res:
        if res.status != 206 or not res.headers.get('Content-Range','').startswith(f'bytes {start}-{end-1}/'):
            raise ValueError('Missing GFS byte range')
        data = res.read(size+1)
        if len(data)!=size or not data.startswith(b'GRIB') or not data.endswith(b'7777'):
            raise ValueError('Incomplete GFS response')
        return data


def decode(raw):
    if not shutil.which("gdal_translate"):
        # Native Python hosts can use the GDAL bundled with rasterio.
        try:
            from rasterio.io import MemoryFile
            with MemoryFile(raw, ext=".grib2") as mem, mem.open(driver="GRIB") as ds:
                if (ds.width, ds.height, ds.count) != (360, 181, 9) or tuple(ds.transform)[:6] != (1, 0, -180.5, 0, -1, 90.5):
                    raise ValueError("Unexpected GFS grid")
                return array('f', ds.read(out_dtype="float32").tobytes())
        except (ImportError, OSError, RuntimeError) as exc:
            raise ValueError("GFS decode failed") from exc
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder)/'fields'
        try:
            subprocess.run(['gdal_translate','-q','-of','ENVI','-ot','Float32','/vsistdin/',str(path)],
                           input=raw,check=True,timeout=8,capture_output=True)
        except subprocess.SubprocessError as exc:
            raise ValueError('GFS decode failed') from exc
        header=path.with_suffix('.hdr').read_text()
        if 'samples = 360' not in header or 'lines   = 181' not in header or 'bands   = 9' not in header or '-180.5, 90.5, 1, 1' not in header:
            raise ValueError('Unexpected GFS grid')
        data=array('f',path.read_bytes())
        if len(data)!=360*181*9:
            raise ValueError('Unexpected GFS data length')
        if ('byte order = 0' in header)!=(sys.byteorder=='little'):
            data.byteswap()
        return data


@lru_cache(maxsize=14)
def frame(hour, published=None):
    # Use a recent cycle with enough publication time, retry one older cycle.
    run = ((hour if published is None else min(published,hour))-6)//6*6
    for cycle in [run, run-6]:
        day = utc(cycle)
        url = (f'https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.{day:%Y%m%d}/{day:%H}/atmos/'
               f'gfs.t{day:%H}z.pgrb2.1p00.f{hour-cycle:03}')
        try:
            with urlopen(url+'.idx',timeout=6) as response:
                index=[r.split(':') for r in response.read(150000).decode('ascii').splitlines()]
            ranges={(r[3],r[4]):(int(r[1]),int(s[1])) for r,s in zip(index,index[1:])
                    if len(r)>5 and r[2]==f'd={day:%Y%m%d%H}' and r[5]==f'{hour-cycle} hour fcst'}
            parts = []
            for start,end in ((0,1),(2,3),(4,5),(6,8)):
                a,b=ranges[FIELDS[start]][0],ranges[FIELDS[end]][1]
                raw=read_range(url,a,b)
                for k in range(start,end+1):
                    left,right=ranges[FIELDS[k]]
                    part=raw[left-a:right-a]
                    if not part.startswith(b'GRIB') or int.from_bytes(part[8:16],'big')!=len(part):
                        raise ValueError('Unexpected message')
                    parts.append(part)
            return decode(b''.join(parts))
        except (ValueError, KeyError, OSError, IndexError):
            if cycle!=run:
                raise ValueError('Forecast not available')
            

def sample(data, point):
    lat,lon=point
    u,v=lon+180,90-lat
    x,y=int(u),int(v)
    if not 0<=x<359 or not 0<=y<180:
        raise ValueError('Outside grid')
    dx,dy=u-x,v-y
    def bilinear(band):
        i=band*360*181+y*360+x
        a=data[i]*(1-dx)+data[i+1]*dx
        b=data[i+360]*(1-dx)+data[i+361]*dx
        return a*(1-dy)+b*dy
    return [bilinear(j) for j in range(9)]


def hourly(data,point,hours):
    result={name:[] for name in CLOUDS}
    levels=['10m','850hPa','500hPa']
    for level in levels:
        for prefix in ['wind_speed_','wind_direction_']:
            result[prefix+level]=[]
    samples={h:sample(grid,point) for h,grid in data.items()}
    for h in hours:
        left=h//3*3
        right=left+(3 if h%3 else 0)
        weight=(h-left)/3
        vals=[a*(1-weight)+b*weight for a,b in zip(samples[left],samples[right])]
        if not all(math.isfinite(x) and abs(x)<500 for x in vals):
            raise ValueError('Missing GFS field')
        for n,level in enumerate(levels):
            u,v=vals[2*n:2*n+2]
            result['wind_speed_'+level].append(round(3.6*math.hypot(u,v),2))
            result['wind_direction_'+level].append(round(math.degrees(math.atan2(-u,-v))%360,2))
            result[CLOUDS[n]].append(round(min(100,max(0,vals[6+n])),2))
    return result


@lru_cache(maxsize=2)
def frames(hour):
    if not shutil.which('gdal_translate') and not find_spec('rasterio'):
        raise ValueError('Install GDAL for the optional GFS fallback')
    required=range((hour-23)//3*3,((hour+3)//3)*3+1,3)
    with ThreadPoolExecutor(5) as pool:
        return dict(zip(required,pool.map(frame,required)))


def forecast(points, hour):
    with LOCK:
        data=frames(hour)
    hours=range(hour-23,hour+2)
    times=[utc(h).strftime('%Y-%m-%dT%H:00') for h in hours]
    return dict(times=times,grid=[hourly(data,p,hours) for p in points],source=PRODUCT)

@lru_cache(maxsize=3)
def forward_frames(hour, horizon):
    """Use one publication cutoff for the whole forward window."""
    if not shutil.which("gdal_translate") and not find_spec("rasterio"):
        raise ValueError("GDAL needed for NOAA wind")
    required = range(hour//3*3, ((hour+horizon+2)//3)*3+1, 3)
    with ThreadPoolExecutor(4) as pool:
        return dict(zip(required, pool.map(lambda h: frame(h, hour), required)))


def forward(points, hour, horizon=0):
    hours = range(hour, hour+horizon+1)
    data = forward_frames(hour, horizon)
    return dict(times=[utc(h).strftime('%Y-%m-%dT%H:00') for h in hours],
                grid=[hourly(data, p, hours) for p in points], source=PRODUCT)

