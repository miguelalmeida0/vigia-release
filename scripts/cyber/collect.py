"""One writer. Keep source snapshots independently and publish atomically."""
import gzip
from urllib.parse import urlsplit
from datetime import datetime
import json
import hashlib
import os
import time
import sys
import subprocess
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
import sources as s

ROOT = Path(__file__).resolve().parents[2]/".tmp"/"cyber"
FEEDS = {
    "CISA": (s.catalog, 30), "Baseline": (s.baseline, 1440),
    "FIRST": (s.scores, 360), "Microsoft": (s.vendor, 360),
    "WA": (s.notifications, 360), "HIBP": (s.breaches, 180),
    "CERT-EU": (s.advisories, 180), "EU brief": (s.europe, 1440),
    "ISC": (s.network, 30), "Earlier EPSS": (lambda: s.scores(7), 360),
    "SEC": (s.filings, 120), "Radar": (s.radar, 15),
}
PRIMARY = ("CISA", "WA", "HIBP", "SEC", "CERT-EU", "EU brief")


def write(path, data):
    tmp = path.with_suffix(".part")
    tmp.write_bytes(data)
    tmp.replace(path)


def encode(data):
    return json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()


def compare(before, after):
    labels = {"title": "Name", "ransomware": "Ransomware use", "action": "Guidance",
              "due": "Federal deadline", "impact": "Reported impact", "label": "Classification",
              "occurred": "Event date", "date": "Source date", "classes": "Data categories",
              "detected": "Detection date", "sector": "Sector"}
    return [{"field": label, "before": before.get(key), "after": after.get(key)}
            for key, label in labels.items() if before.get(key) != after.get(key)]


def validate(name, data, published):
    s.day(published)
    if not isinstance(data, dict):
        raise ValueError("Invalid collection")
    if name not in PRIMARY and name != "Baseline":
        return
    for key, row in data.items():
        url = urlsplit(row["url"])
        if (not key or key != row["id"] or row["source"] != ("CISA" if name == "Baseline" else name)
                or not row["title"].strip() or url.scheme != "https" or not url.hostname
                or url.username or url.password or not row["kind"]):
            raise ValueError("Incomplete record")
        for field in ("date","occurred","detected","reported","due"):
            if row.get(field) and s.day(row[field]) != row[field]:
                raise ValueError("Invalid date")
        if not row["date"] or row.get("count",0) is not None and row.get("count",0) < 0:
            raise ValueError("Invalid count or date")


# On small hosts, keep complete score snapshots on disk. The browser only
# consumes scores joined against the CISA catalogue. Serialize the two large
# updates and rejoin if new CISA IDs arrive between score publications.
COMPACT = os.getenv("VIGIA_COMPACT_FEEDS") == "1"
SCORES = ("FIRST", "Earlier EPSS")
score_lock = threading.Lock()


def joined(feed, ids):
    data = feed.get("data", {})
    return {**feed, "total": len(data), "data": {k:data[k] for k in ids if k in data}}


def from_disk(name):
    return json.loads(gzip.decompress((ROOT/(name+".gz")).read_bytes()))


def refresh_scores(name, ids):
    with score_lock:
        try:
            old = from_disk(name)
        except (OSError, EOFError, ValueError):
            old = {}
        return joined(update(name, old), ids)


def update(name, old):
    checked = s.now().isoformat()
    try:
        data, published, url = FEEDS[name][0]()
        if not data and name != "SEC":
            raise ValueError()
        validate(name, data, published)
        previous = old.get("data", {})
        if name in ("CISA", "WA", "FIRST", "Earlier EPSS", "Baseline") and len(data) < .9*len(previous):
            raise ValueError("Unexpected loss of coverage")
        if name in ("CISA", "FIRST", "Earlier EPSS", "Baseline", "ISC", "Microsoft") and old.get("published", "") > published:
            raise ValueError("Older snapshot")
        digest = hashlib.sha256(encode(data)).hexdigest()
        history = {k: list(v) for k,v in old.get("history", {}).items() if k in data}
        retired = {}
        if name in PRIMARY and name != "HIBP":
            retired = {k:t for k,t in old.get("retired", {}).items() if k not in data and
                       (s.now()-datetime.fromisoformat(t)).days < 90}
            retired.update({k:checked for k in previous.keys()-data.keys()})
        if name in PRIMARY:
            for key in previous.keys() & data.keys():
                changes = compare(previous[key], data[key])
                if changes:
                    history.setdefault(key, []).append(dict(at=checked, changes=changes, digest=digest))
        result = dict(checked=checked, received=s.now().isoformat(), retired=retired, published=published, digest=digest,
                      url=url, data=data, history=history)
    except Exception as exc:
        error = "Provider request failed" if isinstance(exc, subprocess.SubprocessError) else "Invalid or incomplete response"
        print(name, error, type(exc).__name__, flush=True)
        failures = old.get("failures", 0) + 1
        result = {**old, "checked": checked, "error": error, "failures":failures,
                  "retrySeconds": min(FEEDS[name][1]*60, 30*2**min(6, failures-1))}
    write(ROOT/(name+".gz"), gzip.compress(encode(result), compresslevel=2))
    return result


def project(cache):
    def data(name):
        return cache.get(name, {}).get("data", {})
    rows = []
    health = {}
    for name, (_, interval) in FEEDS.items():
        feed = cache.get(name, {})
        health[name] = {k: v for k, v in feed.items() if k not in ("data", "history", "retired")}
        health[name]["departed"] = len(feed.get("retired", {}))
        health[name].update(interval=interval, count=feed.get("total", len(data(name))) if name != "Radar" else len(data(name).get("values", [])))
    for name in PRIMARY:
        for key, raw in data(name).items():
            row = dict(raw)
            row["history"] = cache[name].get("history", {}).get(key, [])
            if name == "CISA":
                row["score"] = data("FIRST").get(key)
                row["scoreDate"] = cache.get("FIRST",{}).get("published")
                if key in data("Earlier EPSS") and row["scoreDate"] and cache["Earlier EPSS"]["published"] < row["scoreDate"]:
                    row.update(previous=data("Earlier EPSS")[key], previousDate=cache["Earlier EPSS"]["published"])
                if key in data("Microsoft"):
                    row["ms"] = data("Microsoft")[key]
                if data("Baseline") and cache["Baseline"]["published"] < cache["CISA"]["published"]:
                    if key in data("Baseline"):
                        row["baseline"] = compare(data("Baseline")[key], raw)
                    elif row["date"] >= cache["Baseline"]["published"][:10]:
                        row["addition"] = True
            rows.append(row)
    return dict(schema=1, generated=s.now().isoformat(), feeds=health,
                rows=rows, radar=data("Radar"), network=data("ISC"))


def publish(cache):
    if not any(cache.get(name,{}).get("received") for name in PRIMARY):
        return
    write(ROOT/"snapshot.json", encode(project(cache)))


def main():
    ROOT.mkdir(exist_ok=True, parents=True)
    lock = (ROOT/"writer.lock").open("a+b")
    try:
        if os.name == "posix":
            import fcntl
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        else:
            import msvcrt
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
    except OSError:
        print("Another collector owns this cache", flush=True)
        return
    cache = {}
    due = {}
    once = "--once" in sys.argv
    for name in FEEDS:
        path = ROOT/(name+".gz")
        if name == "Radar" and not os.getenv("CLOUDFLARE_RADAR_TOKEN"):
            cache[name] = {"disabled": "Requires a Cloudflare Radar token"}
            continue
        if path.exists():
            try:
                cache[name] = from_disk(name)
                if COMPACT and name in SCORES:
                    cache[name] = joined(cache[name], cache.get("CISA", {}).get("data", {}))
            except (OSError, EOFError, ValueError):
                pass
        previous = cache.get(name,{})
        due[name] = 0 if once or not previous.get("received") or previous.get("error") else (
            datetime.fromisoformat(previous["received"]).timestamp()+FEEDS[name][1]*60)
    publish(cache)
    with ThreadPoolExecutor(5) as pool:
        while True:
            ids = cache.get("CISA", {}).get("data", {}).keys()
            pending = {}
            for n, at in due.items():
                if at > time.time():
                    continue
                if COMPACT and n in SCORES:
                    pending[pool.submit(refresh_scores, n, ids)] = n
                else:
                    pending[pool.submit(update, n, cache.get(n, {}))] = n
            for future in as_completed(pending):
                name = pending[future]
                result = cache[name] = future.result()
                if COMPACT and (name in SCORES or name == "CISA"):
                    current = cache.get("CISA", {}).get("data", {}).keys()
                    if current - ids:
                        for key in (SCORES if name == "CISA" else (name,)):
                            if not cache.get(key, {}).get("received"):
                                continue
                            # A parallel refresh will join its own revision.
                            with score_lock:
                                try:
                                    full = from_disk(key)
                                    if full.get("digest") == cache[key].get("digest"):
                                        cache[key] = joined(full, current)
                                    del full
                                except (OSError, EOFError, ValueError):
                                    pass
                due[name] = time.time() + result.get("retrySeconds",60*FEEDS[name][1])
                print(name, result.get("total", len(result.get("data", {}))), flush=True)
                publish(cache)
            if once:
                return
            time.sleep(5)


if __name__ == "__main__":
    main()
