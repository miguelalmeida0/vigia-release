import json
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from playwright.sync_api import expect
import serve


def test_civil_backup_does_not_invent_incidents():
    with patch.object(serve,'snapshots',{}), patch.object(serve,'read_source',side_effect=[
        OSError(),{'body':'{"success":true,"data":[]}', 'at':'2026-01-01T10:00:00Z'}]):
        result=serve.source_product('civil')
        assert result['backup']=='fogos' and json.loads(result['body'])==[]


def test_bounded_server_reuse():
    with patch.object(serve,'snapshots',{}), patch.object(serve,'read_source',side_effect=[
        {'body':'csv','at':'original'},OSError(),OSError()]), patch.object(serve.time,'monotonic') as clock:
        clock.return_value=1
        first=serve.source_product('noaa21')
        assert serve.source_product('noaa21') is first
        clock.return_value=61
        assert serve.source_product('noaa21')=={**first,'retained':True}
        clock.return_value=301
        try:serve.source_product('noaa21')
        except OSError:return
        raise AssertionError('Expired response served')


def test_heat_survives_failure_then_recovers(browser,base_url):
    page=browser.new_page(reduced_motion='reduce')
    now=datetime.now(timezone.utc)
    state='online'
    def respond(route):
        if not route.request.url.endswith('/noaa21') or state=='down':
            return route.fulfill(status=503)
        body='latitude,longitude,acq_date,acq_time,confidence,satellite,frp\n'
        for age in ([8,16] if state=='back' else [8]):
            when=now-timedelta(minutes=age)
            body+=f'43,{age},{when:%Y-%m-%d},{when:%H%M},n,N21,9\n'
        route.fulfill(json={'body':body,'at':now.isoformat()})
    page.route('**/api/**',respond)
    page.goto(base_url+'#thermal')
    refresh=page.locator('#refreshNow')
    expect(refresh).to_be_enabled()
    count=page.locator('[data-kind=heat] b')
    expect(count).to_have_text('1')
    state='down'
    refresh.click()
    expect(refresh).to_be_enabled()
    expect(count).to_have_text('1')
    expect(page.locator('#gap')).to_contain_text('last good')
    state='back'
    refresh.click()
    expect(refresh).to_be_enabled()
    expect(count).to_have_text('2')
    expect(page.locator('#gap')).not_to_contain_text('last good')
    page.close()


def test_partial_hospital_tile_only_returns_sites_in_range():
    tile={'items':[{'lat':40,'lon':-8,'id':'near'},{'lat':41,'lon':-8,'id':'far'}]}
    with patch.object(serve.care,'facilities',side_effect=OSError()),patch.object(serve,'infrastructure',return_value=tile):
        result=serve.care_product(40,-8,10)
        assert result['partial']
        assert [r['id'] for r in result['items']]==['near']


def test_compare_coalesces_initial_history(browser,base_url):
    page=browser.new_page(reduced_motion='reduce')
    hits=[]
    now=datetime.now(timezone.utc)
    def respond(route):
        if route.request.url.endswith('/history'):
            hits.append(1)
            key=now.strftime('%Y-%m-%dT%H:00')
            return route.fulfill(json={'body':json.dumps({key:{}}),'at':now.isoformat()})
        return route.fulfill(status=503)
    page.route('**/api/**',respond)
    page.goto(base_url+'#compare')
    expect(page.locator('#labMain')).to_contain_text('IPMA hourly observations')
    page.wait_for_timeout(300)
    assert len(hits)==1
    page.close()


def test_fogos_variants():
    for key,day in [('natureza','17-12-2026'),('nature','2026-12-17')]:
        item={key:'Mato','date':day,'hour':'16:14','district':'Porto','lat':41,'lng':-8}
        response={'body':json.dumps({'success':True,'data':[item]})}
        with patch.object(serve,'read_source',return_value=response):
            r=json.loads(serve.fire_backup()['body'])[0]
            assert r['started_at']=='2026-12-17T16:14:00+00:00'
            assert r['nature']=='Mato' and r['district']=='Porto'


def test_fogos_keeps_valid_rows_when_one_is_malformed():
    good={'natureza':'Mato','date':'17-12-2026','hour':'16:14','district':'Porto','concelho':'Porto'}
    bad_type={**good,'natureza':''}
    bad_date={**good,'date':'17/12/2026'}
    response={'body':json.dumps({'success':True,'data':[good,bad_type,bad_date,'junk']})}
    with patch.object(serve,'read_source',return_value=response):
        r=serve.fire_backup()
    assert len(json.loads(r['body']))==1 and r['skipped']==3 and r['incomplete'] is True


def test_fogos_with_only_malformed_rows_still_fails():
    import pytest
    response={'body':json.dumps({'success':True,'data':[{'natureza':'Mato'}]})}
    with patch.object(serve,'read_source',return_value=response), pytest.raises(ValueError):
        serve.fire_backup()


def test_city_forecast_origin_and_units():
    import europe
    import pytest
    stamp=datetime(2026,12,17,17,tzinfo=timezone.utc)
    data={'properties':{'meta':{'updated_at':'2026-12-17T16:00:00Z','units':{
          'air_temperature':'celsius','wind_speed':'m/s','precipitation_amount':'mm'}},
          'timeseries':[{'time':f'2026-12-17T{hour}:00:00Z','data':{
          'instant':{'details':{'air_temperature':6,'wind_speed':4.5}},
          'next_1_hours':{'details':{'precipitation_amount':hour-15}}}} for hour in (16,17,18)]}}
    series,_=europe.met_series(data,stamp)
    assert series['2026-12-17T17:00']==[6,16.2,1,None]
    assert len(series)==2
    with pytest.raises(ValueError):
        europe.met_series(data,stamp+timedelta(days=1))


def test_grid_backup_interpolates_vectors():
    import gfs
    from array import array
    def grid(x):
        return array('f',(value for value in (x,0,0,-1,-1,0,40,60,80) for _ in range(360*181)))
    series=gfs.hourly({0:grid(1),3:grid(-2)},(50.5,9.3),range(4))
    assert series['wind_speed_10m']==[3.6,0,3.6,7.2]
    assert series['wind_direction_10m'][0]==270 and series['wind_direction_10m'][-1]==90
    assert series['cloud_cover_high']==[80]*4
    assert set(series['wind_speed_850hPa'])=={3.6}


def test_quota_backoff_and_grid_recovery():
    from urllib.error import HTTPError
    import europe
    with patch.object(europe,'_primary_retry',0),patch.object(europe.time,'monotonic') as clock:
        clock.return_value=1
        europe.record_failure(HTTPError('forecast',429,'Quota',{'Retry-After':'3600'},None))
        with patch.object(serve,'open_meteo_grid',return_value='primary') as primary,patch.object(serve.gfs,'forecast',return_value='backup'):
            assert serve.atmosphere(0)=='backup' and not primary.called
            clock.return_value=3602
            assert serve.atmosphere(0)=='primary'


def test_tile_expiry_follows_receipt_and_failed_refresh_retries():
    import pytest
    serve.tile_slot.cache_clear()
    args=('hospitals',8,129,97)
    with patch.object(serve.time,'monotonic') as clock, patch.object(serve,'osm',side_effect=[
          {'at':'first'}, OSError(), {'at':'new'}]) as lookup:
        clock.return_value=1792
        assert serve.infrastructure(*args)['at']=='first'
        clock.return_value=1835
        assert serve.infrastructure(*args)['at']=='first'
        assert lookup.call_count==1
        clock.return_value=3593
        with pytest.raises(OSError):
            serve.infrastructure(*args)
        assert serve.infrastructure(*args)['at']=='new'
        assert lookup.call_count==3
    serve.tile_slot.cache_clear()


def test_incomplete_map_query_uses_second_provider():
    from io import BytesIO
    for first in (OSError(),BytesIO(b'{"remark":"timeout","elements":[]}')):
        with patch.object(serve,'urlopen',side_effect=[first,BytesIO(b'{"elements":[{"id":123}]}')]) as lookup:
            assert serve.map_query('sample')['elements']==[{'id':123}]
            assert lookup.call_args_list[0].args[0].host=='overpass.openstreetmap.fr'
            assert lookup.call_args_list[1].args[0].host=='overpass-api.de'


def test_publisher_retries_gateway_once_and_honours_rate_limit():
    from urllib.error import HTTPError
    import pytest
    bad=HTTPError('publisher',502,'Transient',{},None)
    quota=HTTPError('publisher',429,'Limit',{},None)
    ok={'body':'<rss version="2.0"></rss>'}
    with patch.object(serve.time,'sleep'),patch.object(serve,'read_source',side_effect=[bad,ok,quota]) as read:
        assert serve.read_feed('bc')==ok
        with pytest.raises(HTTPError):serve.read_feed('bc')
        assert read.call_count==3


def test_regional_works_survives_provider_outage():
    import europe
    import pytest
    from io import BytesIO
    from urllib.error import HTTPError

    outage = HTTPError('works', 503, 'unavailable', {}, None)
    answer = {'elements': [{'id': 42, 'tags': {'name':'Via'}, 'center': {'lat':35.86,'lon':14.48}}]}
    europe.works.cache_clear()
    with patch.object(europe, 'urlopen', side_effect=[
            outage, BytesIO(b'{"remark":"timeout","elements":[]}'),
            outage, BytesIO(json.dumps(answer).encode())]) as lookup:
        with pytest.raises(ValueError):
            europe.works(35.86, 14.48, 1)
        result = europe.works(35.86, 14.48, 1)
        assert not result['live'] and not result['items'][0]['closure']
        assert lookup.call_args_list[-1].args[0].host == 'overpass-api.de'
        assert lookup.call_count == 4
    europe.works.cache_clear()
