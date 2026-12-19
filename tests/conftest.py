import shutil
import http.server, threading, functools, socketserver, os, pytest
from playwright.sync_api import sync_playwright

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Probes run in the page before any app code: they record long tasks and
# frame timestamps so tests can judge smoothness without touching app code.
PROBE = """
window.__lt=[];window.__fr=[];window.__errs=[];
try{new PerformanceObserver(l=>{for(const e of l.getEntries())__lt.push({t:e.startTime,d:e.duration})}).observe({type:'longtask',buffered:true})}catch(e){}
window.__frOn=true;(function f(t){if(!__frOn){window.__frResume=()=>{__frOn=true;requestAnimationFrame(f)};return}__fr.push(t);if(__fr.length>20000)__fr.splice(0,10000);requestAnimationFrame(f)})(0);
addEventListener('error',e=>__errs.push(String(e.message)));
"""

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True

@pytest.fixture(scope="session")
def base_url():
    srv = Server(("127.0.0.1", 0), functools.partial(Quiet, directory=APP))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}/index.html"
    srv.shutdown()

RELEASE = [os.path.join(APP, n) for n in ("Vigia.html", "Vigia.zip")]

@pytest.fixture(scope="session")
def release_build():
    """Build the portable release (git-ignored) when it is missing or older than the app."""
    import subprocess, sys, glob
    sources = [f for f in glob.glob(os.path.join(APP, "*")) if f.endswith((".js", ".css", ".html", ".py"))
               and os.path.basename(f) != "Vigia.html"]
    newest = max(os.path.getmtime(f) for f in sources)
    if any(not os.path.exists(r) or os.path.getmtime(r) < newest for r in RELEASE):
        subprocess.run([sys.executable, os.path.join(APP, "package_release.py")], cwd=APP, check=True,
                       stdout=subprocess.DEVNULL)
    return RELEASE

@pytest.fixture(scope="session")
def browser():
    with sync_playwright() as p:
        exe = os.getenv("VIGIA_CHROME") or shutil.which("chromium") or shutil.which("google-chrome")
        angle = ["--use-gl=angle","--use-angle=swiftshader"] if os.getenv("VIGIA_FORCE_ANGLE")=="1" else []
        b = p.chromium.launch(executable_path=exe,
            args=angle+["--enable-unsafe-swiftshader", "--enable-precise-memory-info", "--disable-background-networking", "--disable-component-update", "--no-first-run", "--js-flags=--expose-gc"])
        yield b
        b.close()

class App:
    def __init__(self, page):
        self.page = page
        self.cdp = page.context.new_cdp_session(page)
        self.cdp.send("Performance.enable")
        self.console = []
        page.on("console", lambda m: self.console.append(m.type + ": " + m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: self.console.append("pageerror: " + str(e)))

    def metric(self, name):
        return next(m["value"] for m in self.cdp.send("Performance.getMetrics")["metrics"] if m["name"] == name)

    def quiet_probe(self):
        """Stop the frame probe: its own rAF loop would force a frame every vsync."""
        self.page.evaluate("__frOn=false")
        self.page.wait_for_timeout(50)

    def busy(self):
        return self.metric("TaskDuration")

    def mark(self):
        return self.page.evaluate("[performance.now(), __lt.length]")

    def long_tasks_since(self, mark, over=50):
        return self.page.evaluate(f"__lt.slice({mark[1]}).filter(e=>e.d>{over}).map(e=>Math.round(e.d))")

    def frames_since(self, mark):
        """Frame intervals (ms) recorded by the probe after the mark."""
        return self.page.evaluate(f"(()=>{{const f=__fr.filter(t=>t>{mark[0]});const d=[];for(let i=1;i<f.length;i++)d.push(f[i]-f[i-1]);return d}})()")

    def wait_ready(self):
        self.page.wait_for_function("document.querySelector('#app')?.dataset.ready==='1'", timeout=15000)

def p95(xs):
    xs = sorted(xs)
    return xs[int(len(xs) * .95) - 1] if xs else 0

@pytest.fixture
def make_app(browser, base_url):
    pages = []
    def make(reduced=False, width=1440, height=900, route=None, scale=1):
        ctx = browser.new_context(viewport={"width": width, "height": height}, device_scale_factor=scale, reduced_motion="reduce" if reduced else "no-preference")
        ctx.add_init_script(PROBE)
        page = ctx.new_page()
        if route: page.route("**/data.json", route)
        app = App(page)
        pages.append(ctx)
        page.goto(base_url+"#exercise")
        return app
    yield make
    for c in pages: c.close()

@pytest.fixture(autouse=True)
def close_test_contexts(request):
    """Stop abandoned WebGL and animation loops even if an assertion fails."""
    if "browser" not in request.fixturenames:
        yield
        return
    instance = request.getfixturevalue("browser")
    previous = set(instance.contexts)
    yield
    for context in instance.contexts:
        if context not in previous:
            context.close()

