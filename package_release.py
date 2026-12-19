"""Build the portable, single-file app and the editable package."""
import base64, json
from pathlib import Path
import re
from zipfile import ZipFile, ZIP_DEFLATED

root=Path(__file__).resolve().parent
def read(path):
    return (root/path).read_text(encoding="utf-8")

html=read("index.html")
html=re.sub(r'<link rel="stylesheet" href="workspace.css"\s*/?>',lambda m:'<style>'+read('workspace.css')+'</style>',html)
html=html.replace('<script src="analysis.js">','<script>'+read('three.min.js')+'</script><script src="analysis.js">')
# Globe textures travel inside the single file as data URIs, looked up by file name.
assets={n:'data:image/'+('png' if n.endswith('png') else 'jpeg')+';base64,'+base64.b64encode((root/n).read_bytes()).decode('ascii')
        for n in ['earth-day.jpg','earth-night.jpg','earth-relief.png']}
html=html.replace('<script src="satellite.min.js"></script>','<script>window.VIGIA_ASSETS='+json.dumps(assets)+'</script><script src="satellite.min.js"></script>')
html=html.replace('<link rel="stylesheet" href="cyber.css">','<style>'+read('cyber.css')+'</style>')
html=html.replace('<link rel="stylesheet" href="extremes.css">','<style>'+read('extremes.css')+'</style>')
html=html.replace('<link rel="stylesheet" href="forecast.css">','<style>'+read('forecast.css')+'</style>')
for name in ['forecast.js','extremes.js','sensors.js' ,'satellite.min.js','globe.js','orbits.js','smoke.js','quakes.js','engine.js','lens.js','foresight.js','cyber.js','names.js' , 'vector.js', 'streets.js','reach.js','coverage.js','model.js','drill.js','locations.js','command.js','earth.js','controls.js','analysis.js','ipma.js','fires.js','monitor.js','home.js']:
    src=read(name)
    if name=='command.js':
        src=src.replace('window.vigiaReference || null',read('rhine.json'))
    if name=='earth.js':
        src=src.replace('relief.png','data:image/png;base64,'+base64.b64encode((root/'relief.png').read_bytes()).decode('ascii'))
    if name=='monitor.js':
        encoded=base64.b64encode((root/'data.json').read_bytes()).decode('ascii')
        src=re.sub(r"""fetch\(["']data.json["']\)""",lambda m:'fetch("data:application/json;base64,'+encoded+'")',src)
        assert encoded in src
    assert '</script' not in src.lower()
    html=html.replace('<script src="'+name+'"></script>', '<script>'+src+'</script>')
assert 'src="monitor.js"' not in html and 'href="workspace.css"' not in html and '<script src=' not in html
(root/'Vigia.html').write_text(html,encoding="utf-8")
files=['home.js','sensors.js','sensors.py','GLOBE.md','satellite.LICENSE','.gitignore', 'CYBER.md', 'scripts/cyber/collect.py', 'scripts/cyber/sources.py', 'cyber.js', 'cyber.css', 'coverage-london.json', 'DESIGN.md', 'verify_kyiv.py', 'coverage-roads.json', 'verify_coverage.py', 'gfs.py', 'names.js', 'vector.js', 'streets.js', 'reach.js', 'coverage.js', 'vector.LICENSE', 'LOCALIZATION.md', 'COVERAGE.md', 'coverage.mp4', 'coverage-sample.json', 'blackout.mp4', 'BREAKTHROUGH.md', 'drill.js', 'locations.js', 'cities.json', 'build_places.py', 'COMMAND.md', 'rooms.py', 'rhine.json', 'model.js', 'command.js', 'AUDIT.md', 'verification.txt', 'syktyvkar-osm.json', 'earth.js', 'weather.js', 'relief.png', 'build_directory.py', 'registers.zip', 'registers.py', 'finland.json', 'directory.zip', 'care.py', 'sweden.json', 'europe.py', 'places.csv', 'OPERATIONS.md', 'operations.py', 'population.zip', 'controls.js', 'analysis.js', 'three.min.js', 'three.LICENSE', 'index.html', 'monitor.js', 'ipma.js', 'workspace.css', 'data.json', 'fires.js', 'serve.py', 'feeds.json', 'package_release.py', 'README.md', 'Vigia.html', 'review.html', 'build_earth.py', 'globe.js', 'engine.js', 'orbits.js', 'smoke.js', 'quakes.js', 'satellite.min.js', 'earth-day.jpg', 'earth-night.jpg', 'earth-relief.png', 'lens.js','foresight.js', 'imagery.py','lens.py']
with ZipFile(root/'Vigia.zip','w',ZIP_DEFLATED,compresslevel=9) as out:
    for name in files+['rapid.py','forecast-sites.json','forecast-europe.json.gz','forecast.py','forecast_sources.py','forecast-replay.json.gz','forecast.js','forecast.css','FORECAST.md','extremes.js','extremes.css','extremes.py','Intelligence-Audit.md','Intelligence-Audit.html','audit/results.json','audit/warm_verification.py','audit/benchmark.py','audit/crosscheck.py','audit/Intelligence-Audit.md']:
        out.write(root/name,'Vigia/'+name)
    for f in (root/'review').glob('*.webp'):
        out.write(f,'Vigia/review/'+f.name)
    for f in (root/'tests').glob('*.py'):
        out.write(f,'Vigia/tests/'+f.name)
    # the semantic engine: code only. Weights come from engine/fetch_models.py; indexes are built locally.
    for f in sorted((root/'engine').glob('*')):
        if f.suffix in ('.py','.json','.txt'):
            out.write(f,'Vigia/engine/'+f.name)
    for f in (root/'tests'/'engine_tests').glob('*.py'):
        out.write(f,'Vigia/tests/engine_tests/'+f.name)
