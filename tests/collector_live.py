"""Prove retention, recovery and withdrawal with a copy of the real public source cache."""
from pathlib import Path
import tempfile
import gzip
import json
import sys

root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'scripts/cyber'))
import collect

def check():
    cache=root/'.tmp/cyber'
    source='CISA'
    captured=json.loads(gzip.decompress((cache/'CISA.gz').read_bytes()))
    assert captured['received'] and captured['data']
    original=collect.FEEDS[source]
    with tempfile.TemporaryDirectory() as isolated:
        collect.ROOT=Path(isolated)
        def fail():
            raise TimeoutError('No provider response')
        collect.FEEDS[source]=(fail,30)
        previous=collect.update(source,captured)
        assert previous['received']==captured['received']
        assert previous['error'] and previous['data']==captured['data']
        assert previous['digest']==captured['digest']
        collect.publish({source:previous})
        snap=json.loads((collect.ROOT/'snapshot.json').read_bytes())
        assert len(snap['rows'])==len(captured['data']) and snap['feeds'][source]['error']
        print('Source timeout retained the original successful receipt, digest and all records')
        collect.FEEDS[source]=original
        renewed=collect.update(source,previous)
        assert not renewed.get('error') and renewed['received']>previous['received']
        print('CISA reacquired from provider',len(renewed['data']),renewed['received'])
        collect.publish({source:renewed})
        snap=json.loads((collect.ROOT/'snapshot.json').read_bytes())
        assert not snap['feeds'][source].get('error')
        assert len(snap['rows'])==len(renewed['data'])
        assert not list(collect.ROOT.glob('*.part'))
        assert {r['id'] for r in snap['rows']}==set(renewed['data'])
        assert not any('score' in r and r['score'] is not None for r in snap['rows'])
        print('Atomic recovery and unavailable enrichment checks passed')
        hibp=json.loads(gzip.decompress((cache/'HIBP.gz').read_bytes()))
        current={**hibp['data']}
        key=next(iter(current))
        current.pop(key)
        collect.FEEDS['HIBP']=(lambda:(current,hibp['published'],hibp['url']),180)
        updated=collect.update('HIBP',hibp)
        assert not updated.get('error')
        assert key not in updated['data'] and key not in updated['history']
        assert key not in updated['retired']
        print('Removed HIBP identity absent from the next successful snapshot and history')

if __name__=='__main__':
    check()

