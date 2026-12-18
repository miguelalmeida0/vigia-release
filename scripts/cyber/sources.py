"""Public, defensive intelligence. No personal records or network probing."""
import csv
import gzip
import io
import json
import os
import re
import subprocess
import time
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime
from xml.etree import ElementTree as ET

KEV = "https://raw.githubusercontent.com/cisagov/kev-data/main/known_exploited_vulnerabilities.json"
WA = "https://data.wa.gov/resource/sb4j-ca4h.json?$limit=50000"
HIBP = "https://haveibeenpwned.com/api/v3/breaches"
EU = "https://cert.europa.eu/publications/security-advisories-rss"
MS = "https://api.msrc.microsoft.com/cvrf/v3.0/"
RADAR = "https://api.cloudflare.com/client/v4/radar/attacks/layer7/timeseries?dateRange=7d"
SEC = "https://data.sec.gov/submissions/CIK"
FIRST = "https://epss.empiricalsecurity.com/epss_scores-{}.csv.gz"


def now():
    return datetime.now(timezone.utc)


def get(url, token=None):
    cmd = ["curl", "-q", "-fsS", "--proto", "=https", "--max-time", "35",
           "--max-filesize", "75000000", "--connect-timeout", "8",
           "-H", "Accept: application/json" if url.startswith(MS) else "Accept: */*"]
    headers = ""
    if token:
        if not re.fullmatch(r"[a-zA-Z0-9._-]+", token):
            raise ValueError("Token format")
        cmd += ["-H", "@-"]
        headers = "Authorization: Bearer " + token
    if url.startswith("https://isc.sans.edu/"):
        cmd += ["-A", "Vigia/1.0 (+https://github.com/miguelalmeida0/vigia-crisis)"]
    if url.startswith(SEC):
        cmd += ["-A", os.getenv("SEC_USER_AGENT", "Vigia public console github.com/miguelalmeida0/vigia-crisis")]
    return subprocess.run(cmd + [url], input=headers.encode(), capture_output=True,
                          timeout=40, check=True).stdout


def day(value):
    return datetime.fromisoformat(value[:10]).date().isoformat()


def catalog(url=KEV):
    data = json.loads(get(url))
    rows = {}
    for x in data["vulnerabilities"]:
        key = x["cveID"]
        if not re.fullmatch(r"CVE-\d{4}-\d+", key):
            raise ValueError("Invalid catalog key")
        rows[key] = dict(id=key, title=x["vendorProject"]+" · "+x["product"],
                         vendor=x["vendorProject"], product=x["product"],
                         date=day(x["dateAdded"]), kind="Exploitation", source="CISA",
                         label=x["vulnerabilityName"], action=x["requiredAction"],
                         ransomware=x["knownRansomwareCampaignUse"], due=x["dueDate"],
                         url="https://www.cisa.gov/known-exploited-vulnerabilities-catalog?search_api_fulltext="+key)
    if not rows or len(rows) != data["count"]:
        raise ValueError("Incomplete catalog")
    return rows, data["dateReleased"], url


def baseline():
    cutoff = (now().date()-timedelta(days=30)).isoformat()
    query = "https://api.github.com/repos/cisagov/kev-data/commits?path=known_exploited_vulnerabilities.json&until="+cutoff+"T23:59:59Z&per_page=1"
    sha = json.loads(get(query))[0]["sha"]
    if not re.fullmatch("[0-9a-f]{40}", sha):
        raise ValueError()
    return catalog(KEV.replace("/main/", "/"+sha+"/"))


def scores(offset=0):
    for ago in (offset, offset+1):
        date = (now().date()-timedelta(days=ago)).isoformat()
        url = FIRST.format(date)
        try:
            body = get(url)
            break
        except subprocess.CalledProcessError:
            if ago > offset:
                raise
    with gzip.open(io.BytesIO(body), "rt") as f:
        if date not in next(f):
            raise ValueError("Score date mismatch")
        data = {x["cve"]: float(x["epss"]) for x in csv.DictReader(f)}
    if len(data) < 100000 or not all(0 <= n <= 1 for n in data.values()):
        raise ValueError("Incomplete EPSS")
    return data, date, url


def vendor():
    releases = json.loads(get(MS+"updates"))["value"]
    latest = max((x for x in releases if re.fullmatch(r"\d{4}-[A-Za-z]{3}", x["ID"])),
                 key=lambda x: x["InitialReleaseDate"])
    url = MS+"cvrf/"+latest["ID"]
    doc = json.loads(get(url))
    products = {p["ProductID"]: p["Value"] for p in doc["ProductTree"]["FullProductName"]}
    data = {}
    for v in doc["Vulnerability"]:
        ids = {i for s in v.get("ProductStatuses", []) if s["Type"] == 3 for i in s["ProductID"]}
        data[v["CVE"]] = dict(products=sorted(products[i] for i in ids if i in products),
                              guidance=len(v.get("Remediations", [])))
    if not data:
        raise ValueError()
    return data, latest["CurrentReleaseDate"], url


def breaches():
    rows = {}
    for x in json.loads(get(HIBP)):
        if not x["IsVerified"] or not x["Domain"] or any(x.get(k) for k in
                ("IsSensitive", "IsRetired", "IsSpamList", "IsStealerLog", "IsMalware", "IsFabricated")):
            continue
        key = "hibp-"+x["Name"]
        rows[key] = dict(id=key, title=x["Title"], domain=x["Domain"], date=day(x["AddedDate"]),
                         occurred=day(x["BreachDate"]), kind="Breach", source="HIBP",
                         label="Verified by Have I Been Pwned", classes=x["DataClasses"],
                         count=int(x["PwnCount"]), impact=f'{x["PwnCount"]:,} accounts in this breach record',
                         url="https://haveibeenpwned.com/Breach/"+x["Name"])
    return rows, max(x["date"] for x in rows.values()), HIBP


def notifications():
    rows = {}
    data = json.loads(get(WA))
    if len(data) >= 50000:
        raise ValueError("Pagination required")
    for x in data:
        if x["databreachcause"] != "Cyberattack":
            continue
        key = "wa-"+x["id"]
        attack = x.get("cyberattacktype") or "Cyberattack"
        n = x.get("washingtoniansaffected")
        rows[key] = dict(id=key, title=x["name"], kind="Notification", source="WA",
                         label=attack, sector=x.get("industrytype"), date=day(x["datesubmitted"]),
                         occurred=(x.get("datestart") or "")[:10], detected=(x.get("dateaware") or "")[:10],
                         count=int(n) if n else None, impact=f"{int(n):,} Washington residents affected" if n else None,
                         url="https://data.wa.gov/resource/sb4j-ca4h.json?id="+x["id"])
    return rows, max(x["date"] for x in rows.values()), WA


def advisories():
    rows = {}
    for item in ET.fromstring(get(EU)).findall("./channel/item"):
        url = item.findtext("link").strip()
        if not url.startswith("https://cert.europa.eu/"):
            raise ValueError()
        key = item.findtext("guid")
        rows[key] = dict(id=key, title=item.findtext("title").split(": ", 1)[-1],
                         date=parsedate_to_datetime(item.findtext("pubDate")).date().isoformat(),
                         label="European security advisory", kind="Advisory", source="CERT-EU", url=url)
    return rows, max(x["date"] for x in rows.values()), EU


def filings():
    # Recent filings for a disclosed list of issuers. Match amendments only to
    # a unique original with the same issuer, item and reporting date.
    rows = {}
    latest = ""
    ciks = os.getenv("VIGIA_CIKS", "731766,789019,1045810,1535527,1018724,1321655,1652044").split(",")
    if len(ciks) > 40:
        raise ValueError()
    for cik in ciks:
        time.sleep(.25)
        cik = str(int(cik))
        data = json.loads(get(SEC+cik.zfill(10)+".json"))
        f = data["filings"]["recent"]
        latest = max(latest, max(f["filingDate"]))
        for i in reversed(range(len(f["form"]))):
            form = f["form"][i]
            if form not in ("8-K", "8-K/A") or "1.05" not in f["items"][i].split(","):
                continue
            report = f["reportDate"][i]
            acc = f["accessionNumber"][i]
            date = day(f["filingDate"][i])
            url = "https://www.sec.gov/Archives/edgar/data/"+cik+"/"+acc.replace("-", "")+"/"+f["primaryDocument"][i]
            candidates = [x for x in rows.values() if x["issuer"] == cik and report and x["reported"] == report and x["filings"][0]["form"] == "8-K"]
            if form == "8-K/A" and len(candidates) == 1:
                row = candidates[0]
            else:
                key = "sec-"+acc
                row = rows[key] = dict(id=key, issuer=cik, title=data["name"], reported=report,
                                       kind="Filing", label="Material cyber incident · Item 1.05",
                                       source="SEC", filings=[])
            row.update(date=date, url=url)
            row["filings"].append(dict(date=date, form=form, url=url))
    return rows, max((r["date"] for r in rows.values()), default=latest), "https://www.sec.gov/edgar/search/"


def radar():
    result = json.loads(get(RADAR, os.environ["CLOUDFLARE_RADAR_TOKEN"]))["result"]
    series = result["serie_0"]
    values = [float(v) for v in series["values"]]
    if not all(0 <= v < float("inf") for v in values):
        raise ValueError("Invalid Radar value")
    for ts in series["timestamps"]:
        datetime.fromisoformat(ts.replace("Z","+00:00"))
    if not values or len(values) != len(series["timestamps"]):
        raise ValueError()
    return dict(times=series["timestamps"], values=values, units=result["meta"]["units"],
                normalization=result["meta"]["normalization"]), result["meta"]["lastUpdated"], RADAR


def europe():
    """Only indexed titles and topic metadata from public European brief sections."""
    import html
    import hashlib
    rss = "https://cert.europa.eu/publications/threat-intelligence-rss"
    rows = {}
    for item in ET.fromstring(get(rss)).findall("./channel/item"):
        url = item.findtext("link").strip()
        if not re.fullmatch(r"https://cert.europa.eu/publications/threat-intelligence/cb\d+-\d+/", url):
            continue
        page = get(url).decode()
        if 'id="europe"' not in page or "TLP:CLEAR" not in page:
            continue
        region = page.split('id="europe"', 1)[1].split("<h2", 1)[0]
        parts = re.split(r'<h3 id="([\w-]+)">(.*?)</h3>', region, flags=re.S)
        for anchor, topic, section in zip(parts[1::3], parts[2::3], parts[3::3]):
            for title, body in re.findall(r'<p>\s*<strong>(.*?)</strong><br\s*/?>(.*?)</p>', section, re.S):
                title = html.unescape(re.sub("<[^>]+>", "", title)).strip()
                key = "eu-"+hashlib.sha256((url+title).encode()).hexdigest()[:20]
                rows[key] = dict(id=key, title=title, label=html.unescape(topic), source="EU brief",
                                 kind="Assessment", date=parsedate_to_datetime(item.findtext("pubDate")).date().isoformat(),
                                 portugal=bool(re.search(r'\b(Portugal|Portuguese)\b', title+re.sub("<[^>]+>", "", body), re.I)),
                                 url=url+"#"+anchor)
        time.sleep(.25)
    return rows, max(x["date"] for x in rows.values()), rss


def network():
    start = now().date()-timedelta(days=29)
    url = f"https://isc.sans.edu/api/dailysummary/{start}?json"
    rows = {}
    for entry in json.loads(get(url)):
        key = day(entry["date"])
        if key in rows or not start <= datetime.fromisoformat(key).date() <= now().date():
            raise ValueError()
        rows[key] = {k: int(entry[k]) for k in ("records", "sources", "targets")}
        if min(rows[key].values()) < 0:
            raise ValueError()
    if len(rows) < 29:
        raise ValueError("Missing daily observations")
    return rows, max(rows), url
