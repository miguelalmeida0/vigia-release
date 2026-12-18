"""Synthetic provider responses for the current views.

Everything here is a test fixture: plausible shapes and values, never real
observations. Orbits are generated two-line element sets for the five fire
satellites, with valid checksums and an epoch at the test's clock.
"""
import json, math
from datetime import datetime, timedelta, timezone


def _checksum(line):
    return str(sum(int(c) if c.isdigit() else c == '-' for c in line[:68]) % 10)


def _tle(name, catnr, epoch, incl, raan, ecc, argp, ma, mm):
    year = epoch.year % 100
    start = datetime(epoch.year, 1, 1, tzinfo=timezone.utc)
    day = (epoch - start).total_seconds() / 86400 + 1
    l1 = f"1 {catnr:05d}U 00000A   {year:02d}{day:012.8f}  .00000000  00000-0  00000-0 0  999"
    l2 = (f"2 {catnr:05d} {incl:8.4f} {raan % 360:8.4f} {int(round(ecc * 1e7)):07d} "
          f"{argp:8.4f} {ma % 360:8.4f} {mm:11.8f}{1:5d}")
    return name, l1 + _checksum(l1), l2 + _checksum(l2)


def _sun_ra(when):
    d = (when - datetime(2000, 1, 1, 12, tzinfo=timezone.utc)).total_seconds() / 86400
    g = math.radians(357.529 + 0.98560028 * d)
    q = 280.459 + 0.98564736 * d
    lam = math.radians(q + 1.915 * math.sin(g) + 0.020 * math.sin(2 * g))
    eps = math.radians(23.439 - 0.00000036 * d)
    return math.degrees(math.atan2(math.cos(eps) * math.sin(lam), math.cos(lam))) % 360


# name, catalogue number, inclination, mean motion, ascending-node local time, phase
SATELLITES = [
    ("NOAA 20 (JPSS-1)", 43013, 98.74, 14.1955, 13.5, 20),
    ("NOAA 21 (JPSS-2)", 54234, 98.75, 14.1954, 13.5, 200),
    ("AQUA", 27424, 98.20, 14.5710, 13.5, 290),
]


def tle_text(now):
    ra = _sun_ra(now)
    out = []
    for name, cat, incl, mm, ltan, phase in SATELLITES:
        out += _tle(name, cat, now, incl, ra + (ltan - 12) * 15, 0.0001, 90, phase, mm)
    return "\n".join(out) + "\n"


def orbits_payload(now):
    lines = tle_text(now).strip().split("\n")
    sats = [dict(name=lines[i].strip(), catnr=int(lines[i + 1][2:7]), line1=lines[i + 1], line2=lines[i + 2])
            for i in range(0, len(lines), 3)]
    return dict(at=now.isoformat(), source="CelesTrak", satellites=sats, missing=[])


QUAKES = [  # region, lon, lat, depth km, magnitude, minutes ago
    ("AEGEAN SEA", 25.71, 38.62, 11, 4.4, 34),
    ("CENTRAL ITALY", 13.19, 42.79, 9, 3.2, 150),
    ("ROMANIA", 26.58, 45.68, 128, 3.7, 400),
    ("ICELAND", -22.31, 63.93, 5, 2.9, 610),
    ("WESTERN TURKEY", 28.47, 37.95, 8, 3.4, 820),
    ("CRETE, GREECE", 25.02, 35.08, 22, 3.0, 1100),
]


def seismic_body(now, quakes=QUAKES):
    feats = []
    for i, (region, lon, lat, depth, mag, ago) in enumerate(quakes):
        t = (now - timedelta(minutes=ago)).strftime("%Y-%m-%dT%H:%M:%S.0Z")
        feats.append(dict(id=f"2026fx{i:03d}", geometry=dict(coordinates=[lon, lat, -depth]),
                          properties=dict(time=t, lastupdate=t, evtype="ke", flynn_region=region, mag=mag,
                                          depth=depth, auth="EMSC")))
    return json.dumps(dict(features=feats))


FIRES = [  # lon, lat, number of pixels, typical FRP MW
    (-6.02, 37.41, 9, 38), (-8.31, 41.62, 6, 22), (-0.62, 39.31, 12, 64), (23.71, 38.21, 7, 41),
    (16.91, 41.12, 4, 18), (44.12, 41.02, 5, 26), (30.31, 46.42, 3, 12), (12.41, 37.91, 5, 30),
]


def heat_csv(now, sat="N21", fires=FIRES, ago=45):
    rows = ["latitude,longitude,acq_date,acq_time,confidence,satellite,frp"]
    when = now - timedelta(minutes=ago)
    for f, (lon, lat, n, frp) in enumerate(fires):
        for k in range(n):
            a = k * 2.399
            r = 0.012 * math.sqrt(k)
            rows.append(f"{lat + r * math.sin(a):.4f},{lon + r * math.cos(a):.4f},{when:%Y-%m-%d},{when:%H%M},n,{sat},"
                        f"{frp * (0.6 + 0.8 * ((k * 37 + f) % 10) / 10):.1f}")
    return "\n".join(rows) + "\n"


def wind_payload(now, uniform=None):
    lat0, lon0, step, nlat, nlon = 33, -27, 3, 14, 25
    base = now.replace(minute=0, second=0, microsecond=0)
    times = [(base + timedelta(hours=h - 12)).strftime("%Y-%m-%dT%H:%M") for h in range(25)]
    u, v = [], []
    for h in range(len(times)):
        uu, vv = [], []
        for j in range(nlat):
            lat = lat0 + j * step
            for i in range(nlon):
                lon = lon0 + i * step
                if uniform:
                    uu.append(uniform[0]); vv.append(uniform[1]); continue
                jet = 4 + 11 * math.exp(-((lat - 54) / 7) ** 2)
                dx, dy = lon + 8 - h * .4, lat - 56
                swirl = 9 * math.exp(-(dx * dx + dy * dy) / 90)
                uu.append(round(jet + swirl * -dy / 9, 1))
                vv.append(round(swirl * dx / 9 - 1.5 * math.sin(math.radians(lon * 4)), 1))
        u.append(uu); v.append(vv)
    return dict(at=now.isoformat(), source="Open-Meteo", level="850 hPa",
                grid=dict(lat0=lat0, lon0=lon0, step=step, nlat=nlat, nlon=nlon), times=times, u=u, v=v)


def install(page, now=None, wind=True, orbits=True, uniform_wind=None, quakes=QUAKES, fires=FIRES):
    """Route every /api request: feeds, orbits and wind. Other providers answer 503."""
    now = now or datetime.now(timezone.utc)

    def respond(route):
        url = route.request.url.split("?")[0]
        key = url.rstrip("/").split("/")[-1]
        stamp = now.isoformat()  # receipt and acquisition share the page clock
        if url.endswith("/api/orbits"):
            return route.fulfill(json=orbits_payload(now)) if orbits else route.fulfill(status=503)
        if url.endswith("/api/wind"):
            return route.fulfill(json=wind_payload(now, uniform_wind)) if wind else route.fulfill(status=503)
        if "/api/source/" in url:
            if key == "seismic":
                return route.fulfill(json=dict(body=seismic_body(now, quakes), at=stamp))
            if key in ("noaa20", "noaa21", "modis"):
                sat = dict(noaa20="N20", noaa21="N21", modis="T")[key]
                chosen = fires if key == "noaa21" else []
                return route.fulfill(json=dict(body=heat_csv(now, sat, chosen), at=stamp))
        return route.fulfill(status=503)

    page.route("**/api/**", respond)
    return now
