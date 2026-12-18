"""Vigia engine HTTP server. Run: python3 engine/server.py [--text e5-small|hash] [--image ms-clip|hash]"""
import argparse, json, re, sys, threading, traceback, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from engine import change, chips as chipmod, encoders, imagery, planner
from engine.gazetteer import Gazetteer
from engine.records import RecordIndex
from datetime import datetime, timedelta, timezone


def make_app(text, image, store_dir, clock=lambda: datetime.now(timezone.utc)):
    store_dir = Path(store_dir)
    state = {"text": text, "image": image, "store": store_dir, "lock": threading.Lock(),
             "records": RecordIndex(text), "chips": chipmod.ChipIndex(image, store_dir / "chips"), "jobs": {},
             "places": Gazetteer.from_data(), "find_scenes": imagery.search, "read_scene": imagery.read,
             "index_gate": threading.Semaphore(1)}
    # Incoming rows are searchable immediately. Build expensive vectors in
    # small batches outside the lock. A newer revision always wins.
    dense = bool(getattr(text, "semantic", False))
    ix = state["records"]
    ix.load(store_dir, defer=dense)
    ix.prune(clock() - timedelta(days=7))
    if dense:
        pending = threading.Event()
        def encode_pending():
            while True:
                pending.wait()
                with state["lock"]:
                    group = [(k, v) for k,v in ix.text.items() if k not in ix.vec][:32]
                    if not group:
                        pending.clear()
                        continue
                try:
                    vs = text.embed([v for _,v in group], "passage")
                    with state["lock"]:
                        for (k,v),vec in zip(group,vs):
                            if ix.text.get(k) == v: ix.vec[k] = vec
                except Exception:
                    pending.clear()
                    traceback.print_exc()
        threading.Thread(target=encode_pending, daemon=True).start()
        pending.set()

    routes = []

    def route(method, pattern):
        def deco(fn):
            routes.append((method, re.compile("^" + pattern + "$"), fn))
            return fn
        return deco

    @route("GET", r"/health")
    def health(body, m):
        return {"ok": True, "encoders": {"text": text.name, "image": image.name}, "notes": state.get("notes", []),
                "records": state["records"].size if state["records"] else 0,
                "chips": state["chips"].size if state["chips"] else 0}

    @route("POST", r"/records")
    def records(body, m):
        ix = state["records"]
        with state["lock"]:
            rows = body["rows"]
            if not isinstance(rows,list) or len(rows) > 1600 or any(not isinstance(r,dict) or
                    not isinstance(r.get("id"),str) or not isinstance(r.get("kind"),str)
                    or any(r.get(k) is not None and not isinstance(r[k],(float,int)) for k in ("lon","lat"))
                    for r in rows):
                raise ValueError("Invalid records")
            added = ix.upsert(rows, defer=dense)
            if dense: pending.set()
            removed = ix.prune(clock() - timedelta(days=7))
            if added or removed:
                ix.save(store_dir)
        return {"added": added, "size": ix.size}

    @route("POST", r"/search")
    def search(body, m):
        q = str(body.get("q") or "").strip()[:500]
        if not q:
            raise ValueError("Ask a question")
        now = datetime.fromisoformat(body["now"].replace("Z", "+00:00")) if body.get("now") else datetime.now(timezone.utc)
        if now.tzinfo is None:
            now = now.replace(tzinfo=timezone.utc)
        p = planner.plan(q, now, state["places"], text)
        active = set(body["active"]) if "active" in body else None
        with state["lock"]:
            rec = state["records"]
            hits = rec.search(q, p, now, k=max(1,min(int(body.get("k") or 30),100)), active=active)
            rank = "hybrid" if dense and rec.size == len(rec.vec) else "indexing" if dense else "words"
        ix, found = state["chips"], []
        inside = sum(1 for c in ix.meta if ix._inside(c, p)) if p["place"] else ix.size
        if not state.get("image_off") and p["imagery"] and p["concepts"]:
            found = ix.search_text([c["label"] for c in p["concepts"]], p, k=12)
        return {"plan": p, "ranking": rank, "imageAvailable":not state.get("image_off"), "records": hits, "chips": found, "imagery": {"indexed": inside}}

    @route("POST", r"/chips/index")
    def chips_index(body, m):
        if state.get("image_off"):
            return {"error":"Satellite comparison requires the MS-CLIP model."}, 503
        if sum(j["state"] in ("queued","running") for j in list(state["jobs"].values())) >= 3:
            return {"error":"Three image jobs are already running. Try again shortly."},429
        lon, lat = float(body["lon"]), float(body["lat"])
        if not (-180 <= lon <= 180 and -85 <= lat <= 85):
            raise ValueError("Point outside the map")
        km = max(2.24, min(float(body.get("km") or 22.4), 44.8))
        end = str(body.get("end") or datetime.now(timezone.utc).date().isoformat())[:10]
        start = str(body.get("start") or (datetime.fromisoformat(end) - timedelta(days=30)).date().isoformat())[:10]
        job = {"id": uuid.uuid4().hex[:12], "state": "queued", "scenes": 0, "done": 0, "added": 0, "skipped": 0,
               "message": "Looking for Sentinel-2 scenes", "lon": lon, "lat": lat, "km": km, "start": start, "end": end}
        jobs = state["jobs"]
        jobs[job["id"]] = job
        for old in list(jobs)[:-50]:
            jobs.pop(old, None)
        threading.Thread(target=_index, args=(job, max(1,min(int(body.get("scenes") or 2), 6)),
                                              float(body.get("max_cloud") or 40)), daemon=True).start()
        return {"job": job["id"]}

    def _imagery_error(job, exc):
        # GDAL may put signed asset URLs into exceptions. Keep credentials and
        # internal paths out of job responses and the process log.
        print("Sentinel-2 job", job["id"], type(exc).__name__, file=sys.stderr)
        if isinstance(exc, OSError):
            message = "Could not retrieve Sentinel-2 data. Retry the request or check saved images."
        else:
            message = "Could not process this Sentinel-2 scene. Try a smaller area or different dates."
        status = re.search(r"\bHTTP(?:Error)?(?:\s+(?:Error|response code))?[: ]+([45]\d{2})\b", str(exc), re.I)
        if status:
            message = f"Sentinel-2 provider returned HTTP {status[1]}. Retry later or check saved images."
        job.update(state="error", message=message)

    def _index(job, n, max_cloud):
        with state["index_gate"]:  # one window in memory at a time
            _index_now(job, n, max_cloud)

    def _index_now(job, n, max_cloud):
        try:
            job["state"] = "running"
            bbox = imagery.window(job["lon"], job["lat"], job["km"])
            _index_window(job, bbox, job["start"], job["end"], n, max_cloud)
            if not job["scenes"]:
                job.update(state="done", message=f"No Sentinel-2 scene under {max_cloud:.0f} % cloud between {job['start']} and {job['end']}")
                return
            job.update(state="done", message=_summary(job))
        except Exception as e:
            _imagery_error(job, e)

    def _summary(job):
        msg = f"{job['added']} clear chips from {job['scenes']} scene{'s' * (job['scenes'] != 1)}"
        return msg + (f" · {job['skipped']} under cloud skipped" if job["skipped"] else "")

    def _index_window(job, bbox, start, end, n, max_cloud):
        """Index the n clearest scenes (one per day) of a date window into the chip index; returns how many."""
        scenes = state["find_scenes"](bbox, start, end, max_cloud=max_cloud)
        picked, days = [], set()
        for sc in scenes:
            d = str(sc.get("date") or "")[:10]
            if d not in days:
                picked.append(sc)
                days.add(d)
            if len(picked) == n:
                break
        job["scenes"] += len(picked)
        for sc in picked:
            job["message"] = f"Reading the {str(sc.get('date'))[:10]} scene"
            bands, scl, t, crs = state["read_scene"](sc, bbox, max_px=int(round(job["km"] * 100)))
            r = state["chips"].add(chipmod.cut(bands, scl, t, crs), sc)
            del bands, scl
            job["added"] += r["added"]
            job["skipped"] += r["skipped"]
            job["done"] += 1
        return len(picked)

    @route("POST", r"/change")
    def change_job(body, m):
        if state.get("image_off"):
            return {"error":"Satellite comparison requires the MS-CLIP model."}, 503
        if sum(j["state"] in ("queued","running") for j in list(state["jobs"].values())) >= 3:
            return {"error":"Three image jobs are already running. Try again shortly."},429
        lon, lat = float(body["lon"]), float(body["lat"])
        if not (-180 <= lon <= 180 and -85 <= lat <= 85):
            raise ValueError("Point outside the map")
        (b0, b1), (a0, a1) = [tuple(datetime.fromisoformat(str(x)[:10]).date().isoformat() for x in body[k]) for k in ("before", "after")]
        if not (b0 <= b1 < a0 <= a1):
            raise ValueError("The before window must end before the after window starts")
        km = max(2.24, min(float(body.get("km") or 22.4), 44.8))
        job = {"id": uuid.uuid4().hex[:12], "state": "queued", "scenes": 0, "done": 0, "added": 0, "skipped": 0,
               "message": "Looking for a clear look before and after", "lon": lon, "lat": lat, "km": km,
               "before": [b0, b1], "after": [a0, a1], "result": None}
        job["savedOnly"] = body.get("savedOnly") is True
        if job["savedOnly"]:
            job["message"] = "Checking previously acquired Sentinel-2 images"
        state["jobs"][job["id"]] = job
        threading.Thread(target=_change, args=(job, float(body.get("max_cloud") or 40)), daemon=True).start()
        return {"job": job["id"]}

    def _change(job, max_cloud):
        with state["index_gate"]:
            try:
                job["state"] = "running"
                bbox = imagery.window(job["lon"], job["lat"], job["km"])
                if job["savedOnly"]:
                    res = change.run(state["chips"], bbox, job["before"], job["after"], [c["label"] for c in planner.CONCEPTS])
                    job.update(state="done", result=res,
                               message=f"Saved images only · {res['scanned']} areas compared · {res['skipped']} unpaired")
                    return
                got = [_index_window(job, bbox, *job[w], 1, max_cloud) for w in ("before", "after")]
                if not all(got):
                    missing = " and ".join(w for w, g in zip(("before", "after"), got) if not g)
                    job.update(state="done", message=f"No Sentinel-2 scene under {max_cloud:.0f} % cloud {missing}",
                               result={"cells": [], "scanned": 0, "skipped": 0, "note": change.NOTE})
                    return
                res = change.run(state["chips"], bbox, job["before"], job["after"], [c["label"] for c in planner.CONCEPTS])
                res["cloudy_chips"] = job["skipped"]
                job.update(state="done", result=res,
                           message=f"{res['scanned']} areas compared · {res['skipped']} unpaired · {job['skipped']} images below quality threshold")
            except Exception as e:
                _imagery_error(job, e)

    @route("GET", r"/jobs/(\w+)")
    def job(body, m):
        j = state["jobs"].get(m.group(1))
        return (j, 200) if j else ({"error": "No such job"}, 404)

    @route("GET", r"/chip/([\w\-]+@\d{4}-\d{2}-\d{2})\.png")
    def chip_png(body, m):
        try:
            return state["chips"].preview(m.group(1)), "image/png"
        except KeyError:
            return {"error": "No such chip"}, 404

    class App(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _handle(self, method):
            path = self.path.split("?")[0]
            for meth, rx, fn in routes:
                m = rx.match(path)
                if meth == method and m:
                    try:
                        size = int(self.headers.get("Content-Length") or 0)
                        if not 0 <= size <= 2_000_000: return self._send({"error":"Invalid request size"},413)
                        body = json.loads(self.rfile.read(size) or b"{}") if size else {}
                        out = fn(body, m)
                    except (ValueError, KeyError, TypeError) as e:
                        return self._send({"error": str(e) or "Bad request"}, 400)
                    except Exception:
                        traceback.print_exc()
                        return self._send({"error": "Engine error"}, 500)
                    if isinstance(out, tuple):
                        return self._send(out[0], out[1]) if isinstance(out[1], int) else self._send(out[0], 200, out[1])
                    return self._send(out)
            self._send({"error": "Not found"}, 404)

        def _send(self, obj, code=200, mime="application/json"):
            data = obj if isinstance(obj, (bytes, bytearray)) else json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            self._handle("GET")

        def do_POST(self):
            self._handle("POST")

    App.state = state
    App.route = staticmethod(route)
    return App


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=3900)
    ap.add_argument("--text", default="e5-small")
    ap.add_argument("--image", default="ms-clip")
    ap.add_argument("--store", default=str(Path(__file__).resolve().parent / "data"))
    a = ap.parse_args()
    (text, t_note), (image, i_note) = encoders.load_or_fallback("text", a.text), encoders.load_or_fallback("image", a.image)
    app = make_app(text, image, a.store)
    app.state["image_off"] = image.name == "hash"
    app.state["notes"] = [n for n in (t_note, i_note) if n]
    for n in app.state["notes"]:
        print("warning:", n, flush=True)
    print(f"Vigia engine on http://127.0.0.1:{a.port}  text={text.name} image={image.name}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", a.port), app).serve_forever()


if __name__ == "__main__":
    main()
