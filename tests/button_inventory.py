"""Cross-check literal button IDs and selector families against Playwright clicks."""
import json
from pathlib import Path
import re
import sys

root = Path(__file__).resolve().parents[1]
source = ' '.join((root / p).read_text() for p in
                  ['index.html','monitor.js','analysis.js','earth.js','controls.js','command.js','locations.js','coverage.js','extremes.js','forecast.js'])
buttons = ' '.join(re.findall(r'<button[^>]{0,230}',source))
ids = {'#'+key for key in re.findall(r'id="([a-zA-Z0-9_-]+)"',buttons)}
families = set(re.findall(r'data-[a-zA-Z0-9-]+',buttons))
report = json.loads(Path(sys.argv[1]).read_text())
clicked = set(report['clicked'])
for name,keys in [('Literal IDs',ids),('Data attribute families',families)]:
    print(name,len(keys & clicked),'/',len(keys),'Missing',sorted(keys-clicked))
print('Page exceptions',report['errors'])
if report['errors'] or (ids | families)-clicked:
    sys.exit(1)
