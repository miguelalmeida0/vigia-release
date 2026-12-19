#!/usr/bin/env python3
"""Build a static copy of the app for a static host (GitHub Pages, Cloudflare Pages).

    python3 build_static.py --api https://your-vigia.onrender.com --out site

Why: on Render's free plan the Python server sleeps after 15 idle minutes and takes
about a minute to wake, so a first visitor stares at a loading page. The static copy
opens at once; live feeds arrive from the API once it is awake, through the client's
normal retry. On the API, set VIGIA_ALLOWED_ORIGINS to the static site's origin.
"""
import argparse
import gzip
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
import serve  # noqa: E402  (importing serve only defines tables and handlers)

# Downloads and the review document stay with the server build.
SKIP = {"Vigia.zip", "Vigia.html", "review.html"}


def build(api: str, out: Path) -> list[Path]:
    local = api.startswith(("http://127.0.0.1", "http://localhost"))
    if api and not (api.startswith("https://") or local):
        raise SystemExit("--api must be an https:// origin")
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    written = []
    for name in sorted(set(serve.FILES.values())):
        if name in SKIP:
            continue
        src = ROOT / name
        if not src.is_file():
            raise SystemExit(f"missing app file: {name}")
        dest = out / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        if name == "index.html":
            html = src.read_text(encoding="utf-8")
            marker = '<meta name="vigia-api" content="">'
            if marker not in html:
                raise SystemExit("index.html has no vigia-api meta tag")
            html = html.replace(marker, f'<meta name="vigia-api" content="{api.rstrip("/")}">', 1)
            # Same as the hosted server: the semantic engine needs a local model server.
            html = html.replace('<script src="engine.js"></script>', "")
            dest.write_text(html, encoding="utf-8")
        else:
            shutil.copy2(src, dest)
        written.append(dest)
    (out / ".nojekyll").write_text("")
    return written


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--api", default="", help="https origin of the Python server (empty: same origin)")
    ap.add_argument("--out", default="site", type=Path)
    args = ap.parse_args()
    files = build(args.api, args.out)
    raw = sum(f.stat().st_size for f in files)
    packed = sum(len(gzip.compress(f.read_bytes(), 6)) if f.suffix in serve.COMPRESSIBLE else f.stat().st_size
                 for f in files)
    print(f"{len(files)} files in {args.out}/ · {raw / 1048576:.1f} MB, about {packed / 1048576:.1f} MB compressed")
    print(f"API: {args.api or 'same origin'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
