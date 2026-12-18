"""On-demand, cloud-screened, co-registered Sentinel-2 L2A windows."""
import base64
import io
import logging
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from threading import Lock

SIDE = 480
BLOCK = 24
SPAN_KM = SIDE / 100
BANDS = ('B04','B03','B02','B08','B12')
INDICES = {'ndvi': ('B08','B04'), 'ndwi': ('B03','B08'), 'nbr': ('B08','B12')}


def encode(rgb):
    from PIL import Image
    out = io.BytesIO()
    Image.fromarray(rgb).save(out, format='PNG', compress_level=2)
    return 'data:image/png;base64,' + base64.b64encode(out.getvalue()).decode('ascii')


def grid(a):
    n = SIDE // BLOCK
    return a.reshape(n, BLOCK, n, BLOCK).transpose(0, 2, 1, 3)


def compare_index(first, last, valid, bands):
    """Only average the same valid pixels in each 240 m block and scene."""
    import numpy as np
    u,v = bands
    ok = valid.copy()
    for scene in (first,last):
        ok &= (scene[u]>0) & (scene[v]>0)
    if ok.mean()<.5:
        return None
    def measure(scene):
        a,b = scene[u],scene[v]
        values = np.divide(a-b, a+b, out=np.zeros_like(a), where=ok)
        return values, float(values[ok].mean())
    a,start = measure(first)
    b,end = measure(last)
    local = grid(ok).sum((2,3))
    def blocks(values):
        return grid(values).sum((2,3))/np.maximum(local,1)
    aa,bb = blocks(a),blocks(b)
    cells = []
    for i,j in np.ndindex(local.shape):
        if local[i,j] < BLOCK**2*.7:
            cells.append(None)
        else:
            cells.append([round(float(aa[i,j]),4),round(float(bb[i,j]),4),int(local[i,j])])
    return dict(start=round(start,4), end=round(end,4), paired=int(ok.sum()), cells=cells)


def extract(scene, box):
    import numpy as np
    from engine import imagery
    data,scl,affine,crs = imagery.read(scene, box, SIDE, bands=BANDS)
    if scl.shape != (SIDE,SIDE):
        raise ValueError('Grid dimensions differ')
    # Only vegetation, bare ground and water. SCL is a coarse screen,
    # including snow/ice or shadows can dominate a short change interval.
    mask = np.isin(scl, [4,5,6]) & np.all(data[:3]>0,axis=0)
    rgb = (np.clip(data[:3].transpose(1,2,0)/.32,0,1)**.65*255).astype('uint8')
    rgb[~mask] = (rgb[~mask]*.25 + [12,18,24]).astype('uint8')
    info = dict(id=scene['id'], date=scene['date'], provider=scene['provider'],
                clear=round(float(mask.mean()),4), rgb=encode(rgb))
    return dict(info=info, mask=mask, reflectance=dict(zip(BANDS,data)), transform=affine, crs=crs)


def survey(lat,lon,end,progress):
    from engine import imagery
    from rasterio.warp import transform
    # Allow for the latitude-dependent conversion from geographic to UTM.
    # read() clips this slightly larger query to the central SIDE pixels.
    box=imagery.window(lon,lat,SPAN_KM+.06)
    start=end-timedelta(days=44)
    scenes=imagery.earth_search(box,start.isoformat(),end.isoformat(),101,80)
    # Discard off-centre tile intersections and constrain reads on shared infrastructure.
    def covers(s):
        w,south,e,north=s['bbox']
        return w<=lon<=e and south<=lat<=north and start<=date.fromisoformat(s['date'][:10])<=end
    candidates=sorted((s for s in scenes if covers(s)),key=lambda s:(
        (end-date.fromisoformat(s['date'][:10])).days + s['cloud']*.35,s['cloud']))
    used=[]
    checks=[]
    failed=0
    best=None
    for scene in candidates:
        if len(checks)>=5:break
        stamp=date.fromisoformat(scene['date'][:10])
        if used and abs((stamp-used[0][0]).days)<5:continue
        progress['step']='Checking cloud cover · '+stamp.isoformat()
        row={'id':scene['id'],'date':scene['date']}
        checks.append(row)
        try:
            frame=extract(scene,box)
        except (OSError,ValueError,RuntimeError):
            failed+=1
            row['error']='Band unavailable'
            continue
        row['clear']=frame['info']['clear']
        if best is None or row['clear']>best['info']['clear']:best=frame
        if row['clear']<.60:continue
        if used and (frame['mask'] & used[0][1]['mask']).mean()<.5:continue
        used.append((stamp,frame))
        if len(used)==2:break
    if not used and best is not None and best['info']['clear']>.05:used=[(None,best)]
    response=dict(centre=[lat,lon],side=SIDE,block=BLOCK,start=start.isoformat(),end=end.isoformat(),
                  checks=checks,scenes=[],metrics={})
    if not used:
        response['reason']=('Satellite bands unavailable. Retry the search.' if failed and failed==len(checks)
                            else 'No usable Sentinel-2 view in the checked scenes.')
        return response
    frames=[f for _,f in sorted(used,key=lambda t:t[0])]
    response['scenes']=[f['info'] for f in frames]
    last=frames[-1]
    trans=last['transform']
    response['grid']={'epsg':last['crs'].to_epsg(),'transform':list(trans)[:6]}
    n=SIDE//BLOCK
    # Explicit affine coefficients work across rasterio's affine 2 and 3.
    centres=[(i+.5)*BLOCK for i in range(n)]
    coords=[(trans.a*x+trans.b*y+trans.c,trans.d*x+trans.e*y+trans.f)
            for y in centres for x in centres]
    xs,ys=transform(last['crs'],'EPSG:4326',*zip(*coords))
    response['centres']=[[round(y,6),round(x,6)] for x,y in zip(xs,ys)]
    if len(frames)==1:
        response['reason']='One view available. A comparison needs two usable scenes at least five days apart.'
        return response
    first=frames[0]
    if first['crs']!=last['crs'] or first['transform']!=trans:raise ValueError('Unaligned scenes')
    valid=first['mask'] & last['mask']
    for name,pair in INDICES.items():
        metric=compare_index(first['reflectance'],last['reflectance'],valid,pair)
        if metric is not None:response['metrics'][name]=metric
    if not response['metrics']:response['reason']='Too few matched pixels to compare indices.'
    return response


# Per-server bounds on downloads, threads and retained imagery. Polling a
# pending or completed selection never starts another catalogue request.
_lock=Lock()
_jobs={}
_pool=ThreadPoolExecutor(2,thread_name_prefix='vigia-scene')


def request(lat,lon,day):
    end=date.fromisoformat(day)
    today=datetime.now(timezone.utc).date()
    if not (today-timedelta(days=60)<=end<=today and 32<=lat<=82 and -32<=lon<=69):
        raise ValueError('Outside the European study area or supported dates')
    key=(lat,lon,end)
    with _lock:
        now=time.monotonic()
        for k,(job,at,_) in list(_jobs.items()):
            if job.done() and now-at>900:del _jobs[k]
        if key not in _jobs:
            if sum(not j.done() for j,_,_ in _jobs.values())>=4:
                return dict(step='Waiting for a satellite reader'),202
            if len(_jobs)>=16:
                del _jobs[next(k for k,(j,_,_) in _jobs.items() if j.done())]
            progress={'step':'Searching the Sentinel-2 archive'}
            _jobs[key]=(_pool.submit(survey,lat,lon,end,progress),now,progress)
        job,_,progress=_jobs[key]
        if not job.done():return dict(progress),202
        try:
            data=job.result()
        except ImportError:
            del _jobs[key]
            return dict(error='Sentinel-2 needs NumPy, rasterio and Pillow on this server.'),503
        except Exception as exc:
            logging.warning('Scene acquisition failed: %s',type(exc).__name__)
            del _jobs[key]
            return dict(error='The satellite archive did not respond. Try again.'),503
        if not data['scenes'] and any(c.get('error') for c in data['checks']):del _jobs[key]
        return data,200
