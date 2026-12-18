"""Public feed contract under controlled provider failures and a moving clock."""
import json
from datetime import datetime, timezone, timedelta
from playwright.sync_api import expect

def test_freshness(browser,base_url):
    p=browser.new_page()
    p.clock.install()
    now=datetime.now(timezone.utc)
    def stamp(minutes):
        return (now+timedelta(minutes=minutes)).isoformat()
    def quake(m):
        return dict(id=str(m),geometry=dict(coordinates=[-8,40]),properties=dict(time=stamp(m),evtype='ke',flynn_region='PORTUGAL',mag=3))
    def warning(m):
        return dict(startTime=stamp(m),endTime=stamp(m+30),awarenessTypeName='Rain',awarenessLevelID='yellow',idAreaAviso='PTO')
    history=[]
    def respond(route):
        k=route.request.url.split('/')[-1]
        if k=='seismic':
            history.append(k)
            if len(history)>2:return route.fulfill(status=503)
            payload=dict(features=[quake(-10),quake(-1500),quake(15)])
        elif k=='warnings':payload=[warning(-15),warning(-60),warning(15)]
        else:return route.fulfill(status=503)
        route.fulfill(json={'body':json.dumps(payload),'at':stamp(0 if len(history)<2 else -60) if k=='seismic' else stamp(0)})
    p.route('**/api/source/*',respond)
    p.goto(base_url)
    expect(p.locator('#mode')).to_have_text('Partial')
    expect(p.locator('#feedLine')).to_contain_text('UTC')
    expect(p.locator('[data-kind=quake] b')).to_have_text('1')
    expect(p.locator('[data-kind=warning] b')).to_have_text('1')
    expect(p.locator('[data-kind=civil] b')).to_have_text('—')
    expect(p.locator('.record')).to_have_count(2)
    p.clock.fast_forward(121000)
    expect(p.locator('[data-kind=quake] b')).to_have_text('—')
    expect(p.locator('.record')).to_have_count(1)
    p.locator('#sources').click()
    expect(p.locator('#sourceRows')).to_contain_text('Stale')
    p.keyboard.press('Escape')
    p.locator('#refreshNow').click()
    expect(p.locator('#refreshNow')).to_be_enabled()
    assert len(history)==3
    expect(p.locator('[data-kind=quake] b')).to_have_text('—')
    p.locator('#weather').click()
    expect(p.locator('[data-kind=warning] b')).to_have_text('2')
    expect(p.locator('#results')).to_contain_text('Upcoming')
    expect(p.locator('[data-kind=station] b')).to_have_text('—')
    p.close()
