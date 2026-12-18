"""Recompute the selected and nearest scores from a Vigia coverage export."""
import argparse
import json
import math
from pathlib import Path


def require(condition, message):
    if not condition:
        raise ValueError(message)


def verify(report):
    threshold = report['roadLimitKm']
    require(math.isfinite(threshold) and threshold > 0, 'Invalid distance threshold')
    mode = report['mode']
    require(mode in ('served', 'backup'), 'Unknown objective')
    success = 1 if mode == 'served' else 2
    totals = {key: {'served':0, 'backup':0} for key in ('chosen', 'nearest')}
    maps = {}
    seen = set()
    for key in totals:
        sites = report[key]['ids']
        require(1 <= len(sites) <= 2 and len(set(sites)) == len(sites), 'Invalid pair')
        require(all(0 <= i < len(report['sites']) for i in sites), 'Invalid site index')
    changes = {'gained':0, 'lost':0, 'same':0, 'outside':0}
    for cell in report['cells']:
        pos = (cell['lon'],cell['lat'])
        require(pos not in seen, 'Duplicate population cell')
        seen.add(pos)
        n = cell['residents']
        require(math.isfinite(n) and n > 0, 'Invalid population')
        for key, counts in totals.items():
            distances = cell[key+'Km']
            require(len(distances) == len(report[key]['ids']), 'Wrong number of distances')
            require(all(d is None or (math.isfinite(d) and d >= 0) for d in distances),
                    'Invalid distance')
            number = sum(d is not None and d <= threshold for d in distances)
            maps[key] = number >= success
            if number:
                counts['served'] += n
            if number >= 2:
                counts['backup'] += n
        change = {(True,True):'same', (False,True):'gained', (True,False):'lost',
                  (False,False):'outside'}[maps['nearest'], maps['chosen']]
        require(change == cell['change'], f'Unexpected classification for {pos}')
        changes[change] += n
    require(sum(changes.values()) == report['matched'], 'Matched population mismatch')
    for key, counts in totals.items():
        for goal, count in counts.items():
            require(report[key][goal] == count, f'{key} {goal} mismatch')
    require(changes['lost'] == report['chosen']['lost'], 'Loss count mismatch')
    require(totals['chosen'][mode] - totals['nearest'][mode] ==
            changes['gained'] - changes['lost'], 'Net change mismatch')
    return {'cells':len(seen), 'matched':report['matched'], **totals, **changes,
            'net':changes['gained'] - changes['lost']}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('file', type=Path)
    try:
        result = verify(json.loads(parser.parse_args().file.read_text(encoding='utf-8')))
        print(json.dumps(result, indent=2))
    except (ValueError, KeyError, TypeError, OSError) as exc:
        raise SystemExit(f'Coverage verification failed — {exc}')
