from datetime import datetime, timedelta, timezone
from playwright.sync_api import expect
import json

def test_environment_and_replay(browser,base_url):
    now=datetime.now(timezone.utc)
    errors=[]
    p=browser.new_page(viewport=dict(width=1420,height=900), reduced_motion="reduce")
    p.on('pageerror',lambda e: errors.append(str(e)))
    def feeds(route):
        key=route.request.url.split('/')[-1]
        if key=='seismic':
            f=[dict(id=str(n),geometry=dict(coordinates=[9+n*.05,46]),properties=dict(time=(now-timedelta(minutes=n+3)).isoformat(),depth=10,mag=4+n*.1,evtype='ke',flynn_region='ALPS')) for n in range(2)]
            body=json.dumps(dict(features=f))
        elif key=='noaa21':
            body='latitude,longitude,acq_date,acq_time,confidence,satellite,frp\n'
            for i in [3,20]:
                at=now-timedelta(minutes=i)
                body+=f'46,{9+i*.01},{at:%Y-%m-%d},{at:%H%M},n,N21,9\n'
        elif key=='atmosphere':
            times=[(now+timedelta(hours=i)).strftime('%Y-%m-%dT%H:00') for i in [-1,0,1]]
            cell={k:[40,45,50] for k in ['cloud_cover_low','cloud_cover_mid','cloud_cover_high']+[v+l for v in ['wind_speed_','wind_direction_'] for l in ['10m','850hPa','500hPa']]}
            return route.fulfill(json={'times':times,'grid':[cell]*200})
        else:return route.fulfill(status=503)
        route.fulfill(json={'body':body,'at':now.isoformat()})
    p.route('**/api/**',feeds)
    p.add_init_script("localStorage.setItem('vigia-map','flat')")  # exercise flat-map controls
    p.goto(base_url+'#live')
    expect(p.locator('#refreshNow')).to_be_enabled()
    expect(p.locator('#earthSurface')).to_be_visible(timeout=9000)
    p.locator('#worldBtn').click()
    p.get_by_role('button',name='850 hPa').click()
    expect(p.locator('#levelLabel')).to_have_text('850 hPa')
    p.locator('#strata button').first.click()
    expect(p.locator('#strata button').first).to_have_attribute('aria-pressed','false')
    p.locator('#solar').uncheck()
    p.keyboard.press('Escape')
    p.locator('#tilt').click()
    p.get_by_text('Largest quake',exact=True).first.click()
    p.locator('.earthStudy input').press('End')
    expect(p.locator('.studyTime')).to_contain_text('270 km')
    p.locator('.localHistory').click()
    expect(p.locator('.studyTime')).to_contain_text('quakes')
    p.locator('#recordBack').click()
    p.get_by_text('Latest heat signal',exact=True).first.click()
    p.locator('.earthStudy input').press('End')
    expect(p.locator('.studyTime')).to_contain_text('2 of 2')
    p.locator('#weather').click()
    expect(p.locator('#worldBtn')).to_be_hidden()
    assert not errors
    p.close()
