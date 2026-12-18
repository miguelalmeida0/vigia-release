"""Build the Vigia location index from https://download.geonames.org/export/dump/cities5000.zip (CC BY 4.0)."""
import sys,json,zipfile
from pathlib import Path
codes=set('AD AL AM AT AX AZ BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GE GG GI GR HR HU IE IM IS IT JE KZ LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM TR UA VA XK'.split())
rows=[]
with zipfile.ZipFile(sys.argv[1]) as z:
    for line in z.read('cities5000.txt').decode().splitlines():
        p=line.split('\t')
        lat,lon=map(float,p[4:6])
        if p[8] in codes and 32<=lat<=82 and -32<=lon<=69:
            names=[p[1],p[2]]+[a for a in p[3].split(',') if a.isascii() and len(a)>3][:5]
            rows.append((int(p[14]),[p[1],p[8],lat,lon,' '.join(dict.fromkeys(names[1:]))]))
rows=[r for _,r in sorted(rows,reverse=True)]
print(len(rows),len(set(r[1] for r in rows)),codes-set(r[1] for r in rows))
Path('cities.json').write_text(json.dumps(rows,ensure_ascii=False,separators=(',',':')))
