"""Public European weather, mapped works and defensive advisory sources."""

import csv
import gzip
import io
import json
import math
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import timezone, datetime
from functools import lru_cache
from pathlib import Path
from urllib.parse import quote
from email.utils import parsedate_to_datetime
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from operations import coords, now, public

with Path(__file__).with_name("places.csv").open(encoding="utf-8") as file:
    places = list(csv.reader(file))


def read_gz(name):
    url = (
        "https://aviationweather.gov/data/cache/"
        + name
        + ".cache."
        + ("json" if name == "stations" else "csv")
        + ".gz"
    )
    with urlopen(
        Request(url, headers={"User-Agent": "Vigia Weather Monitor/1.0"}), timeout=7
    ) as r:
        return gzip.decompress(r.read(6000000)).decode()


@lru_cache(maxsize=2)
def airports(day):
    return {s["icaoId"]: s for s in json.loads(read_gz("stations")) if s.get("icaoId")}


def number(value, factor=1):
    try:
        n = float(value) * factor
        return round(n, 1) if math.isfinite(n) else None
    except (ValueError, TypeError):
        return None


def product(items):
    return dict(at=now(), body=json.dumps(items, separators=(",", ":")))


@lru_cache(maxsize=2)
def metar(period):
    names = airports(int(time.time() / 86400))
    items = {}
    for r in csv.DictReader(io.StringIO(read_gz("metars"))):
        k = r["station_id"]
        lat, lon = number(r["latitude"], 10000), number(r["longitude"], 10000)
        if (
            lat is None
            or lon is None
            or not (320000 < lat < 730000 and -260000 < lon < 610000)
        ):
            continue
        s = names.get(k, {})
        when = r["observation_time"]
        if (
            not 0
            <= time.time()
            - datetime.fromisoformat(when.replace("Z", "+00:00")).timestamp()
            < 10800
        ):
            continue
        if k in items and items[k]["when"] >= when:
            continue
        items[k] = dict(
            name=s.get("site") or k,
            code=k,
            country=s.get("country") or "",
            lat=lat / 10000,
            lon=lon / 10000,
            when=when,
            temp=number(r["temp_c"]),
            wind=number(r["wind_speed_kt"], 1.852),
            rain=number(r.get("precip_in"), 25.4),
            category=r.get("flight_category"),
            conditions=r.get("wx_string"),
            raw=r["raw_text"][:240],
        )
    if not items:
        raise ValueError("No fresh METAR")
    return product(list(items.values()))


_primary_retry = 0


def forecast_allowed():
    return time.monotonic() >= _primary_retry


def record_failure(err):
    global _primary_retry
    if isinstance(err,HTTPError) and err.code==429:
        retry=(err.headers or {}).get('Retry-After','')
        _primary_retry=time.monotonic()+max(900,int(retry) if retry.isdecimal() else 3600)


def batch(group):
    if not forecast_allowed():
        return []
    url = (
        "https://api.open-meteo.com/v1/forecast?latitude="
        + ",".join(v[2] for v in group)
        + "&longitude="
        + ",".join(v[3] for v in group)
        + "&hourly=temperature_2m,wind_speed_10m,precipitation,weather_code&past_days=1&forecast_days=1"
    )
    try:
        d = public(url, True)
        rows = []
        for (city, country, lat, lon), data in zip(group, d):
            h = data["hourly"]
            values = {
                stamp: [
                    h[k][i]
                    for k in (
                        "temperature_2m",
                        "wind_speed_10m",
                        "precipitation",
                        "weather_code",
                    )
                ]
                for i, stamp in enumerate(h["time"])
            }
            stamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:00")
            if stamp not in values:
                continue
            t, w, p, c = values[stamp]
            rows.append(
                dict(
                    name=city,
                    country=country,
                    code="model-" + city,
                    lat=float(lat),
                    lon=float(lon),
                    when=stamp + ":00Z",
                    temp=t,
                    wind=w,
                    rain=p,
                    codeWmo=c,
                    series=values,
                )
            )
        return rows
    except HTTPError as err:
        record_failure(err)
        return []
    except (OSError, ValueError, KeyError, TypeError, IndexError):
        return []


# The backup is a separate forecast product. Only fetch configured public city
# coordinates. Honour shared caching and space requests out across the pool.
_met_data={}
_met_lock=threading.Lock()
_met_next=0.
_met_url="https://api.met.no/weatherapi/locationforecast/2.0/compact"
_met_agent="VigiaCrisisMonitor/1.1 (+https://fb889c48ff408191aa9e93107fbc2ec9--3000--preview.chatgpt.site/)"

def met_series(body, current):
    props=body['properties']
    meta=props['meta']
    updated=datetime.fromisoformat(meta['updated_at'].replace('Z','+00:00'))
    if not -300 <= (current-updated).total_seconds() <= 12*3600:
        raise ValueError('Old forecast')
    units=meta['units']
    if units.get('wind_speed')!='m/s' or units.get('air_temperature')!='celsius':
        raise ValueError('Unexpected forecast units')
    values={}
    for step in props['timeseries']:
        stamp=step['time'][:16]
        if stamp>current.strftime('%Y-%m-%dT%H:00'):
            continue
        data=step['data']
        obs=data['instant']['details']
        # Use the one-hour precipitation total ending at this time, if supplied.
        values[stamp]=[obs['air_temperature'],round(3.6*obs['wind_speed'],1),None,None]
    for step in props['timeseries']:
        t=datetime.fromisoformat(step['time'].replace('Z','+00:00'))
        end=datetime.fromtimestamp(t.timestamp()+3600,timezone.utc).strftime('%Y-%m-%dT%H:%M')
        if end in values and units.get('precipitation_amount')=='mm':
            values[end][2]=step['data'].get('next_1_hours',{}).get('details',{}).get('precipitation_amount')
    return values,meta['updated_at']


def met_city(place):
    global _met_next
    city,country,lat,lon=place
    key=(lat,lon)
    try:
        until,data=_met_data.get(key,(0,None))
        if time.time()>=until:
            with _met_lock:
                delay=max(0.,_met_next-time.monotonic())
                _met_next=time.monotonic()+delay+.11
            if delay:time.sleep(delay)
            req=Request(f"{_met_url}?lat={lat}&lon={lon}",headers={'User-Agent':_met_agent,'Accept':'application/json'})
            with urlopen(req,timeout=6) as res:
                expires=res.headers.get('Expires')
                expiry=parsedate_to_datetime(expires).timestamp() if expires else 0
                data=json.loads(res.read(500000))
            _met_data[key]=(max(time.time()+900,expiry),data)
        current=datetime.now(timezone.utc)
        stamp=current.strftime('%Y-%m-%dT%H:00')
        values,issued=met_series(data,current)
        t,w,p,_=values[stamp]
        return dict(name=city,country=country,code='model-'+city,lat=float(lat),lon=float(lon),
                    when=stamp+':00Z',temp=t,wind=w,rain=p,codeWmo=None,series=values,issued=issued)
    except (OSError,ValueError,TypeError,KeyError,IndexError):
        return None


@lru_cache(maxsize=2)
def models(period):
    with ThreadPoolExecutor(4) as pool:
        rows = [
            r
            for group in pool.map(
                batch, [places[i : i + 30] for i in range(0, len(places), 30)]
            )
            for r in group
        ]
    if rows:
        return dict(product(rows),incomplete=len(rows)!=len(places))
    with ThreadPoolExecutor(8) as pool:
        rows=[r for r in pool.map(met_city,places) if r]
        missing=[p for p in places if p[0] not in {r['name'] for r in rows}]
        if 0<len(missing)<=5:
            rows.extend(r for r in pool.map(met_city,missing) if r)
    if not rows:
        raise ValueError("Missing model")
    gaps=[p[0] for p in places if p[0] not in {r['name'] for r in rows}]
    return dict(product(rows),backup="metno",incomplete=bool(gaps),missing=gaps)


@lru_cache(maxsize=2)
def advisories(period):
    data = public(
        "https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json"
    )
    keys = [
        "cveID",
        "vendorProject",
        "product",
        "vulnerabilityName",
        "dateAdded",
        "dueDate",
        "requiredAction",
        "knownRansomwareCampaignUse",
    ]
    return dict(
        at=now(),
        release=data["dateReleased"],
        items=[
            {k: v.get(k, "") for k in keys}
            for v in data["vulnerabilities"]
            if re.fullmatch("CVE-[0-9]{4}-[0-9]+", v["cveID"])
        ],
    )


@lru_cache(maxsize=2)
def sweden(period):
    data = public(
        "https://api.sr.se/api/v2/traffic/messages?format=json&pagination=false", True
    )
    items = []
    for r in data["messages"]:
        if r["category"] != 0:
            continue
        t = int(re.search(r"\d+", r["createddate"]).group())
        if not 0 <= time.time() * 1000 - t < 86400000:
            continue
        items.append(
            dict(
                name=r["title"],
                type=r["subcategory"],
                note=r["description"],
                lat=r["latitude"],
                lon=r["longitude"],
                start=t,
                closure=False,
                direction=r["exactlocation"],
            )
        )
    return dict(
        items=items,
        at=now(),
        layers=1,
        source="Sveriges Radio",
        url="https://www.sverigesradio.se/trafik",
        live=True,
    )


def map_query(query, *, budget=15, per_host=8, opener=None):
    """Allow one mirror attempt within a single client deadline."""
    deadline = time.monotonic() + budget
    for host in ('overpass.openstreetmap.fr', 'overpass-api.de'):
        timeout = min(per_host, deadline - time.monotonic())
        if timeout < 1:
            break
        request = Request(
            'https://' + host + '/api/interpreter?data=' + quote(query),
            headers={'User-Agent': 'Vigia/1.1 (public map viewer)'},
        )
        try:
            with (opener or urlopen)(request, timeout=timeout) as response:
                data = json.loads(response.read(30_000_000))
            if isinstance(data, dict) and not data.get('remark') and isinstance(data.get('elements'), list):
                return data
        except HTTPError as exc:
            if exc.code not in (408, 429, 500, 502, 503, 504):
                raise
        except (OSError, ValueError):
            continue
    raise ValueError('No complete response from the map providers')


@lru_cache(maxsize=48)
def works(lat, lon, period):
    query = f'[out:json][timeout:12];way["highway"="construction"](around:52000,{lat},{lon});out tags center 800;'
    data = map_query(query)
    items = []
    for r in data["elements"]:
        tags = r.get("tags", {})
        if tags.get("construction") in [
            "footway",
            "path",
            "cycleway",
            "steps",
            "pedestrian",
        ]:
            continue
        items.append(
            dict(
                name=tags.get("ref") or tags.get("name") or "Roadworks",
                note="OpenStreetMap way "
                + str(r["id"])
                + " · mapped construction, verify current restrictions.",
                type="Mapped works",
                closure=False,
                **r["center"],
            )
        )
    return dict(
        items=items,
        at=now(),
        layers=1,
        source="OpenStreetMap",
        url="https://www.openstreetmap.org/copyright",
        live=False,
        capped=len(data["elements"]) >= 800,
    )


# Natural Earth, 1:50m administrative boundaries. Feed selection only.
swedish_rings = json.loads(Path(__file__).with_name("sweden.json").read_text())


finnish_rings = json.loads(Path(__file__).with_name("finland.json").read_text())


def in_sweden(lat, lon):
    return in_region(lat, lon, swedish_rings)


def in_region(lat, lon, rings):
    for ring in rings:
        inside = False
        for (x, y), (a, b) in zip(ring, ring[1:]):
            if (y > lat) != (b > lat) and lon < x + (a - x) * (lat - y) / (b - y):
                inside = not inside
        if inside:
            return True
    return False


def european(path):
    tick = int(time.time())
    if path == "/api/source/aviation":
        return metar(tick // 120)
    if path == "/api/source/models":
        return models(tick // 300)
    if path == "/api/source/alerts":
        with alarm_lock:
            return alarm_product(tick // 240)
    if path == "/api/defence":
        return advisories(tick // 900)
    lat, lon = coords(path.split("/")[-1].split(","))
    if "/streets/" in path:
        return streets(round(lat, 3), round(lon, 3), tick // 86400)
    import os

    if os.getenv("TOMTOM_API_KEY"):
        try:
            return incidents(lat, lon, tick // 120)
        except (OSError, ValueError, TypeError, KeyError):
            pass
    from care import london, finland

    for enabled, provider in [
        (51.25 < lat < 51.72 and -0.52 < lon < 0.34, london),
        (in_region(lat, lon, finnish_rings), finland),
    ]:
        if enabled:
            try:
                return provider(tick // 120)
            except (OSError, ValueError, TypeError, KeyError):
                pass
    if in_sweden(lat, lon):
        try:
            return sweden(tick // 120)
        except (OSError, ValueError, KeyError):
            pass
    return works(round(lat, 2), round(lon, 2), tick // 1800)


@lru_cache(maxsize=24)
def streets(lat, lon, period):
    query = f'[out:json][timeout:9];way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|service)$"](around:1700,{lat},{lon});out tags geom 2500;'
    data = map_query(query)
    return dict(
        at=now(),
        lines=[
            [[p["lon"], p["lat"]] for p in r["geometry"]]
            for r in data["elements"]
            if r.get("geometry")
        ],
    )


@lru_cache(maxsize=48)
def incidents(lat, lon, period):
    import os
    from urllib.parse import urlencode

    dx = 0.44 / math.cos(math.radians(lat))
    fields = "{incidents{type,geometry{type,coordinates},properties{iconCategory,events{description},startTime,endTime,from,to,roadNumbers}}}"
    params = dict(
        key=os.environ["TOMTOM_API_KEY"],
        bbox=",".join(map(str, [lon - dx, lat - 0.44, lon + dx, lat + 0.44])),
        fields=fields,
        language="en-GB",
        timeValidityFilter="present",
    )
    response = public(
        "https://api.tomtom.com/traffic/services/5/incidentDetails?"
        + urlencode(params),
        True,
    )
    items = []
    for r in response["incidents"]:
        p = r["properties"]
        line = r["geometry"]["coordinates"]
        if not line:
            continue
        x, y = min(
            line if isinstance(line[0], list) else [line],
            key=lambda a: (a[1] - lat) ** 2 + ((a[0] - lon) * 0.44 / dx) ** 2,
        )
        closed = p["iconCategory"] == 8
        items.append(
            dict(
                name=", ".join(p.get("roadNumbers") or [])
                or p.get("from")
                or "Incident",
                type="Road closed" if closed else "Incident",
                closure=closed,
                lat=y,
                lon=x,
                note=" · ".join(e["description"] for e in p["events"]),
                direction=p.get("to"),
                start=p.get("startTime"),
            )
        )
    return dict(
        at=now(),
        items=items,
        layers=1,
        live=True,
        source="TomTom",
        url="https://www.tomtom.com/traffic-index/",
    )


# Country codes follow the MeteoAlarm feed directory. IPMA supplies Portugal separately.
ALERTS = dict(
    zip(
        [
            "AD",
            "AT",
            "BE",
            "BA",
            "BG",
            "HR",
            "CY",
            "CZ",
            "DK",
            "EE",
            "FI",
            "FR",
            "DE",
            "GR",
            "HU",
            "IS",
            "IE",
            "IT",
            "LV",
            "LT",
            "LU",
            "MT",
            "MD",
            "ME",
            "NL",
            "NO",
            "PL",
            "MK",
            "RO",
            "RS",
            "SK",
            "SI",
            "ES",
            "SE",
            "CH",
            "UA",
            "GB",
        ],
        [
            "andorra",
            "austria",
            "belgium",
            "bosnia-herzegovina",
            "bulgaria",
            "croatia",
            "cyprus",
            "czechia",
            "denmark",
            "estonia",
            "finland",
            "france",
            "germany",
            "greece",
            "hungary",
            "iceland",
            "ireland",
            "italy",
            "latvia",
            "lithuania",
            "luxembourg",
            "malta",
            "moldova",
            "montenegro",
            "netherlands",
            "norway",
            "poland",
            "republic-of-north-macedonia",
            "romania",
            "serbia",
            "slovakia",
            "slovenia",
            "spain",
            "sweden",
            "switzerland",
            "ukraine",
            "united-kingdom",
        ],
        strict=True,
    )
)


def warnings_for(code):
    from email.utils import parsedate_to_datetime
    from xml.etree import ElementTree as ET

    url = "https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-" + ALERTS[code]
    try:
        with urlopen(
            Request(url, headers={"User-Agent": "Vigia Weather Monitor/1.0"}), timeout=4
        ) as response:
            if (
                abs(
                    time.time()
                    - parsedate_to_datetime(response.headers["Date"]).timestamp()
                )
                > 300
            ):
                raise ValueError()
            root = ET.fromstring(response.read(8000000))
        if not root.tag.endswith("}feed"):
            raise ValueError()
        result = []
        for entry in root.findall("{*}entry"):

            def field(k, entry=entry):
                return entry.findtext("{*}" + k, "")

            if (
                field("status") != "Actual"
                or field("message_type") not in ("Alert", "Update")
                or field("scope") != "Public"
            ):
                continue
            end = field("expires")
            if (
                not end
                or datetime.fromisoformat(end.replace("Z", "+00:00")).timestamp()
                <= time.time()
            ):
                continue
            result.append(
                dict(
                    country=code,
                    id=field("identifier"),
                    area=field("areaDesc"),
                    event=field("event"),
                    severity=field("severity"),
                    when=field("onset") or field("effective") or field("sent"),
                    until=end,
                    sent=field("sent"),
                    certainty=field("certainty"),
                )
            )
        return result
    except (OSError, ValueError, TypeError, ET.ParseError):
        return None


alarm_lock = threading.Lock()


@lru_cache(maxsize=2)
def alarm_product(period):
    with ThreadPoolExecutor(7) as pool:
        results = dict(zip(ALERTS, pool.map(warnings_for, ALERTS)))
    ok = [k for k, v in results.items() if v is not None]
    if not ok:
        raise ValueError("Warnings unavailable")
    return product(
        dict(
            available=ok,
            missing=[k for k in ALERTS if k not in ok],
            items=[r for k in ok for r in results[k]],
        )
    )
