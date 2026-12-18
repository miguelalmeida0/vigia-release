"""Public care locations and road bulletins. No inference of receiving capacity."""

from datetime import datetime
from functools import lru_cache
import gzip, json, math, time, zipfile
from pathlib import Path
from urllib.request import urlopen, Request
from urllib.parse import quote
from threading import BoundedSemaphore
from operations import coords, now, public

limit = BoundedSemaphore(3)


def distance(lat, lon, y, x):
    return math.hypot(
        (lat - y) * 111.2, (lon - x) * 111.2 * math.cos(math.radians(lat))
    )


@lru_cache(maxsize=2)
def norwegian(day):
    return public(
        "https://ws.geonorge.no/stedsnavn/v1/sted?navneobjekttype=sykehus&treffPerSide=500"
    )["navn"]


types = {
    "hospital": "Hospital",
    "clinic": "Clinic",
    "doctors": "Medical practice",
    "health_centre": "Health centre",
    "urgent_care": "Urgent care",
    "nursing_home": "Nursing home",
    "hospice": "Hospice",
    "rehabilitation": "Rehabilitation",
    "dentist": "Dental care",
    "pharmacy": "Pharmacy",
    "midwife": "Midwifery",
    "physiotherapist": "Physiotherapy",
    "dialysis": "Dialysis",
    "birthing_centre": "Birth centre",
    "psychotherapist": "Mental health",
    "laboratory": "Laboratory",
    "blood_donation": "Blood donation",
    "mental_health": "Mental health",
    "day_care": "Day care",
    "assisted_living": "Assisted living",
    "residential_home": "Residential care",
}

directory = Path(__file__).with_name("directory.zip")
with zipfile.ZipFile(directory) as z:
    datasets = json.loads(z.read("sources.json"))


@lru_cache(maxsize=36)
def cell(key, directory=directory):
    with zipfile.ZipFile(directory) as z:
        return json.loads(z.read(key)) if key in z.namelist() else []


def nearby(lat, lon, radius, archive=directory):
    dx = radius / 109 / math.cos(math.radians(lat + 1))
    for y in range(int(lat - 1), int(lat + 1) + 1):
        for x in range(int(lon - dx), int(lon + dx) + 1):
            for r in cell(f"{y}_{x}", archive):
                if distance(lat, lon, *r[:2]) <= radius:
                    yield r


@lru_cache(maxsize=2)
def german(day):
    results = []
    for h in public("https://bundes-klinik-atlas.de/fileadmin/json/locations.json"):
        try:
            y, x = float(h["latitude"]), float(h["longitude"])
            if not h["link"].startswith("https://bundes-klinik-atlas.de/"):
                continue
            results.append(
                [
                    y,
                    x,
                    "bka/" + h["link"].rstrip("/").split("/")[-1],
                    h["name"],
                    "Hospital",
                    h["street"] + ", " + h["city"],
                    "Bundes-Klinik-Atlas",
                    None,
                    h["link"],
                ]
            )
        except (ValueError, TypeError, KeyError):
            continue
    return results


@lru_cache(maxsize=36)
def facilities(lat, lon, radius, period):
    if radius not in (5, 10, 25, 50):
        raise ValueError()
    dy = radius / 110
    dx = dy / math.cos(math.radians(lat + dy))
    bounds = f"({lat - dy:.4f},{lon - dx:.4f},{lat + dy:.4f},{lon + dx:.4f})"
    query = (
        "[out:json][timeout:16];("
        + "".join(
            'nwr["' + k + '"~"^(' + v + ')$"]' + bounds + ";"
            for k, v in [
                (
                    "amenity",
                    "hospital|clinic|doctors|nursing_home|dentist|pharmacy|hospice|health_centre",
                ),
                ("healthcare", "|".join(types)),
                (
                    "social_facility",
                    "nursing_home|assisted_living|hospice|residential_home",
                ),
            ]
        )
        + ");out tags center;"
    )
    data = None
    local = list(nearby(lat, lon, radius))
    registers = list(nearby(lat, lon, radius, directory.with_name("registers.zip")))
    if 46.8 < lat < 55.7 and 5 < lon < 16:
        try:
            registers.extend(
                r
                for r in german(int(time.time() / 86400))
                if distance(lat, lon, *r[:2]) <= radius
            )
        except (OSError, ValueError, TypeError):
            pass
    for host in ["overpass-api.de"] if not local and not registers else []:
        try:
            with (
                limit,
                urlopen(
                    Request(
                        "https://" + host + "/api/interpreter?data=" + quote(query),
                        headers={"User-Agent": "Vigia/1.0 care directory"},
                    ),
                    timeout=11,
                ) as response,
            ):
                v = json.loads(response.read(40000000))
                if not v.get("remark") and "elements" in v:
                    data = v
                    break
        except (OSError, ValueError):
            pass
    # Supplemental OSM hospital/clinic extract, only after live lookup fails.
    if data is None and not local and not registers and 61.48 <= lat <= 61.88 and 50.52 <= lon <= 51.25:
        data = json.loads(directory.with_name("syktyvkar-osm.json").read_text())
        data["extract"] = True
    rows = []
    seen = set()
    sources = []
    dates = []
    for y, x, id, name, category, address, authority, date, registry in registers:
        if date:
            dates.append(date)
        if authority not in sources:
            sources.append(authority)
        rows.append(
            dict(
                id=id,
                name=name,
                category=category,
                address=address,
                lat=y,
                lon=x,
                emergency="unknown",
                registry=registry,
                authority=authority,
                edition=date,
            )
        )

    if local:
        sources.append("Healthsites / HDX")
        for y, x, id, name, category, emergency, address, hours, country in local:
            key = (name.casefold(), round(y, 4), round(x, 4))
            if key in seen:
                continue
            seen.add(key)
            date = datasets[country]["date"][:10]
            dates.append(date)
            rows.append(
                dict(
                    id=id,
                    name=name,
                    category=category,
                    emergency=emergency,
                    lat=y,
                    lon=x,
                    address=address,
                    countryKey=country,
                    hours=hours,
                    edition=date,
                )
            )
    if data is not None:
        sources.append("OSM local extract · "+data["osm3s"]["timestamp_osm_base"][:10] if data.get("extract") else "OpenStreetMap")
        for r in data["elements"]:
            t = r["tags"]
            p = r.get("center", r)
            kind = next(
                (
                    k
                    for k in (
                        t.get("healthcare"),
                        t.get("amenity"),
                        t.get("social_facility"),
                    )
                    if k in types
                ),
                None,
            )
            if (
                not kind
                or "lat" not in p
                or distance(lat, lon, p["lat"], p["lon"]) > radius * 1.02
                or t.get("disused") == "yes"
                or t.get("access") == "no"
            ):
                continue
            name = t.get("name") or t.get("operator") or t.get("name:en") or types[kind]
            key = (name.casefold(), round(p["lat"], 4), round(p["lon"], 4))
            if key in seen:
                continue
            seen.add(key)
            rows.append(
                dict(
                    id=r["type"] + "/" + str(r["id"]),
                    name=name,
                    names=names(t),
                    lat=p["lat"],
                    lon=p["lon"],
                    category=types[kind],
                    emergency=t.get("emergency", "unknown"),
                    address=" ".join(
                        t.get("addr:" + k, "")
                        for k in ["street", "housenumber", "city"]
                    ).strip(),
                    phone=t.get("contact:phone") or t.get("phone"),
                    hours=t.get("opening_hours"),
                )
            )
    if 57.4 < lat < 72 and 3 < lon < 32:
        try:
            for n in norwegian(int(time.time() / 86400)):
                y, x = (
                    n["representasjonspunkt"]["nord"],
                    n["representasjonspunkt"]["øst"],
                )
                if distance(lat, lon, y, x) > radius + 1 or n["stedstatus"] != "aktiv":
                    continue
                name = n["stedsnavn"][0]["skrivemåte"]
                match = next(
                    (
                        r
                        for r in rows
                        if r["category"] == "Hospital"
                        and distance(y, x, r["lat"], r["lon"]) < 0.6
                        and r["name"].lower().replace(".", "")
                        == name.lower().replace(".", "")
                    ),
                    None,
                )
                if match is None:
                    match = dict(
                        id="kartverket/" + str(n["stedsnummer"]),
                        name=name,
                        lat=y,
                        lon=x,
                        category="Hospital site",
                        emergency="unknown",
                        referenceOnly=True,
                    )
                    rows.append(match)
                match["registry"] = (
                    "https://ws.geonorge.no/stedsnavn/v1/sted?sok=" + quote(name)
                )
                if "Kartverket" not in sources:
                    sources.append("Kartverket")
        except (OSError, ValueError, KeyError):
            pass
    import re
    rows=[h for h in rows if not re.search(r'veterin|tierklinik|tierarzt|animal hospital|dierkliniek|weterynar|dierenarts|eläinsair|dyrehospital|dyreklinikk',h.get('name',''),re.I)]
    if not sources or (data and data.get("extract") and not rows):
        raise ValueError("Care directory unavailable")
    return dict(
        at=now(),
        items=rows,
        sources=sources,
        partial=True,
        base=min(dates)
        if dates
        else (data or {}).get("osm3s", {}).get("timestamp_osm_base"),
    )


@lru_cache(maxsize=512)
def tile(z, x, y):
    if not (5 <= z <= 18 and 0 <= x < 2**z and 0 <= y < 2**z):
        raise ValueError()
    url = f"https://tile.openstreetmap.org/{z}/{x}/{y}.png"
    with urlopen(
        Request(
            url,
            headers={
                "User-Agent": "VigiaCrisisMonitor/1.1 (+https://fb889c48ff408191aa9e93107fbc2ec9--3000--preview.chatgpt.site/)"
            },
        ),
        timeout=8,
    ) as response:
        b = response.read(500000)
        if not b.startswith(b"\x89PNG"):
            raise ValueError()
        return b


def millis(t):
    return (
        int(datetime.fromisoformat(t.replace("Z", "+00:00")).timestamp() * 1000)
        if t
        else None
    )


@lru_cache(maxsize=2)
def london(period):
    items = []
    for r in public("https://api.tfl.gov.uk/Road/all/Disruption", True):
        if r["status"] != "Active" or not r.get("point"):
            continue
        x, y = json.loads(r["point"])
        start, end = millis(r.get("startDateTime")), millis(r.get("endDateTime"))
        if (start and start > time.time() * 1000) or (end and end < time.time() * 1000):
            continue
        items.append(
            dict(
                name=r.get("location") or r["id"],
                note=r["comments"] + " " + (r.get("currentUpdate") or ""),
                type=r.get("subCategory") or r["category"],
                lat=y,
                lon=x,
                start=start,
                end=end,
                closure=False,
            )
        )
    return dict(
        at=now(),
        items=items,
        layers=1,
        live=True,
        source="Transport for London",
        url="https://tfl.gov.uk/traffic/status/",
    )


@lru_cache(maxsize=2)
def finland(period):
    req = Request(
        "https://tie.digitraffic.fi/api/traffic-message/v1/messages",
        headers={
            "Accept-Encoding": "gzip",
            "Accept": "application/geo+json",
            "Digitraffic-User": "Vigia/1.0",
        },
    )
    with urlopen(req, timeout=9) as f:
        blob = f.read(8000000)
        data = json.loads(
            gzip.decompress(blob) if blob.startswith(b"\x1f\x8b") else blob
        )
    if abs(time.time() - millis(data["dataUpdatedTime"]) / 1000) > 900:
        raise ValueError()
    items = []
    for r in data["features"]:
        line = (r.get("geometry") or {}).get("coordinates")
        if not line:
            continue
        while line and isinstance(line[0], list):
            line = line[0]
        if len(line) < 2:
            continue
        a = r["properties"]["announcements"]
        if not a:
            continue
        msg = next((v for v in a if v["language"] == "EN"), a[0])
        times = msg.get("timeAndDuration", {})
        start, end = millis(times.get("startTime")), millis(times.get("endTime"))
        if (start and start > time.time() * 1000) or (end and end < time.time() * 1000):
            continue
        items.append(
            dict(
                name=msg.get("title") or "Road bulletin",
                note=msg.get("location", {}).get("description", ""),
                type=r["properties"]["situationType"].replace("_", " ").title(),
                lat=line[1],
                lon=line[0],
                start=start,
                end=end,
                closure=False,
            )
        )
    return dict(
        at=now(),
        items=items,
        layers=1,
        live=True,
        source="Fintraffic · Digitraffic",
        url="https://liikennetilanne.fintraffic.fi/",
    )


def names(tags):
    """Retain the provider's language variants alongside the immutable directory name."""
    return {lang: tags["name:" + lang].strip() for lang in ("en", "de", "fr", "it", "es", "pt", "uk")
            if isinstance(tags.get("name:" + lang), str) and tags["name:" + lang].strip()}


# Discover the active OpenFreeMap extract. Do not follow arbitrary URL templates.
from threading import Lock
import re
_manifest_lock = Lock()
_map_headers = {"User-Agent": "VigiaCrisisMonitor/1.1", "Accept-Encoding": "identity"}


@lru_cache(maxsize=2)
def _extract(hour):
    with urlopen(Request("https://tiles.openfreemap.org/planet", headers=_map_headers), timeout=5) as r:
        template = json.loads(r.read(256000))["tiles"][0]
    if not re.fullmatch(r"https://tiles\.openfreemap\.org/planet/[\w-]+/\{z\}/\{x\}/\{y\}\.pbf", template):
        raise ValueError("Invalid map endpoint")
    return template


@lru_cache(maxsize=128)
def _vector(template, z, x, y):
    import io
    url = template.format(z=z, x=x, y=y)
    with urlopen(Request(url, headers=_map_headers), timeout=8) as r:
        body = r.read(6_000_001)
    if body.startswith(b"\x1f\x8b"):
        with gzip.GzipFile(fileobj=io.BytesIO(body)) as compressed:
            body = compressed.read(6_000_001)
    if len(body)>6_000_000 or (body and body[0] != 26):
        raise ValueError("Invalid vector data")
    return body


def street_tile(z, x, y):
    if not (5 <= z <= 14 and 0 <= x < 2**z and 0 <= y < 2**z):
        raise ValueError("Invalid tile")
    with _manifest_lock:
        template = _extract(int(time.time() // 3600))
    return _vector(template, z, x, y)
