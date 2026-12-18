"""Offline guards for the collector and serving boundary. See cyber_live.py for provider checks."""
import sys
import threading
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from pathlib import Path
import pytest
import serve

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts/cyber'))
import collect
import sources
sys.path.pop(0)


def test_empty_acquisition_is_never_an_empty_intelligence_feed(tmp_path,monkeypatch):
    monkeypatch.setattr(collect,'ROOT',tmp_path)
    collect.publish({})
    assert not (tmp_path/'snapshot.json').exists()
    monkeypatch.setattr(serve,'BASE',tmp_path)
    with ThreadingHTTPServer(('127.0.0.1',0),serve.App) as server:
        t=threading.Thread(target=server.handle_request,daemon=True)
        client=HTTPConnection(*server.server_address,timeout=4)
        t.start()
        client.request('GET','/backend/api/cyber')
        response=client.getresponse()
        assert response.status==503 and response.getheader('Retry-After')=='3'
        assert response.getheader('Cache-Control')=='no-store'
        client.close()
        t.join(4)


def test_malformed_catalog_and_dates_rejected():
    with pytest.raises(ValueError):
        sources.day('2026-02-31')
    with pytest.raises(ValueError):
        collect.validate('CISA',[],sources.now().isoformat())
    with pytest.raises(ValueError):
        collect.validate('CISA',{'':{'url':'javascript:invalid'}},sources.now().isoformat())


def test_retry_delay_is_bounded_and_per_source(tmp_path,monkeypatch):
    monkeypatch.setattr(collect,'ROOT',tmp_path)
    def unavailable():
        raise TimeoutError
    monkeypatch.setitem(collect.FEEDS,'ISC',(unavailable,30))
    failed={}
    for delay in (30,60,120,240,480,960,1800,1800):
        failed=collect.update('ISC',failed)
        assert failed['retrySeconds']==delay
        assert 'received' not in failed
    assert collect.update('ISC',{})['retrySeconds']==30
    assert not (tmp_path/'snapshot.json').exists()



def test_small_host_retains_full_scores_and_only_keeps_matches_in_memory(tmp_path,monkeypatch):
    monkeypatch.setattr(collect,'ROOT',tmp_path)
    source = {'a':.5,'b':.1,'c':.9}
    monkeypatch.setitem(collect.FEEDS, 'FIRST', (lambda:(source,'2026-01-01','https://example.org'),360))
    feed=collect.refresh_scores('FIRST',{'a','d'})
    assert feed['data']=={'a':.5}
    assert collect.project({'FIRST':feed})['feeds']['FIRST']['count']==3
    stored=collect.from_disk('FIRST')
    assert stored['data']==source
    assert collect.joined(stored,{'b'})['data']=={'b':.1}
    monkeypatch.setitem(collect.FEEDS, 'FIRST', (lambda:({},'2026-01-01','https://example.org'),360))
    cached=collect.refresh_scores('FIRST',{'c'})
    assert cached['error'] and cached['data']=={'c':.9}
    assert collect.from_disk('FIRST')['data']==source
