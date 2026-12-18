"""serve.py forwards /api/engine/* to the local engine process."""
import json, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from http.client import HTTPConnection
import serve


class Echo(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        out = json.dumps({"path": self.path, "got": json.loads(body)}).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(out))); self.end_headers(); self.wfile.write(out)
    do_GET = lambda self: (self.send_response(200), self.send_header("Content-Type", "application/json"),
                           self.send_header("Content-Length", "2"), self.end_headers(), self.wfile.write(b"{}"))


def run(handler):
    s = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s


def post(app_server, path, obj):
    c = HTTPConnection(*app_server.server_address, timeout=10)
    body = json.dumps(obj)
    c.request("POST", path, body=body, headers={"Content-Type": "application/json"})
    r = c.getresponse()
    return r.status, json.loads(r.read())


def test_proxy_forwards_post_body(monkeypatch):
    eng = run(Echo)
    monkeypatch.setattr(serve, "ENGINE", f"http://127.0.0.1:{eng.server_address[1]}")
    app = run(serve.App)
    status, out = post(app, "/api/engine/search", {"q": "fires near Lisbon"})
    assert status == 200 and out == {"path": "/search", "got": {"q": "fires near Lisbon"}}
    app.shutdown(); eng.shutdown()


def test_engine_down_is_503(monkeypatch):
    monkeypatch.setattr(serve, "ENGINE", "http://127.0.0.1:9")
    app = run(serve.App)
    status, out = post(app, "/api/engine/search", {"q": "x"})
    assert status == 503 and out == {"error": "engine offline"}
    app.shutdown()
