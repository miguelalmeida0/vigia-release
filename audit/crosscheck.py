"""Recompute the Lisbon example from the alternative NOAA CSV distribution.
Usage: python3 audit/crosscheck.py [PO000008535.csv]. No Vigia imports.
"""
from csv import DictReader
from datetime import date
from hashlib import sha256
from pathlib import Path
import sys
from urllib.request import urlopen

url = 'https://www.ncei.noaa.gov/data/global-historical-climatology-network-daily/access/PO000008535.csv'
raw = Path(sys.argv[1]).read_bytes() if len(sys.argv)>1 else urlopen(url,timeout=30).read()
print(url, sha256(raw).hexdigest())
history = []
current = {}
for r in DictReader(raw.decode().splitlines()):
    d = date.fromisoformat(r['DATE'])
    if r['STATION'] != 'PO000008535' or d.month!=6 or not r['TMIN'].strip():
        continue
    measurement, qc, *_ = r['TMIN_ATTRIBUTES'].split(',')
    if qc or r['TMIN'].strip()=='-9999':
        continue
    if 1991 <= d.year <= 2020:
        history.append((d.day,int(r['TMIN'])))
    if d.year == 2026:
        current[d.day] = int(r['TMIN']), measurement

for day, expected in [(21,(208,206,446)),(22,(217,206,446)),(23,(206,205,445))]:
    window=sorted(t for date_in_june,t in history if abs(date_in_june-day)<=7)
    n=len(window)
    threshold=window[(9*n-1)//10]
    v,flag=current[day]
    print(day,v/10,flag,threshold/10,n)
    if (v,threshold,n)!=expected:
        raise SystemExit('Published values differ from the audited snapshot. Inspect revisions.')
