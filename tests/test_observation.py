from datetime import datetime, timedelta, timezone
import json
from playwright.sync_api import expect


def test_observation_range_and_updates(browser,base_url):
    page=browser.new_page(viewport=dict(width=1400,height=865),reduced_motion="reduce")
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    now=datetime.now(timezone.utc)
    def feed(route):
        if not route.request.url.endswith('/seismic'):
            return route.fulfill(status=503)
        rows=[dict(id=str(n),geometry=dict(coordinates=[9+n*.1,46]),
                   properties=dict(time=(now-timedelta(minutes=n+3)).isoformat(),
                                   depth=10,mag=4,evtype='ke',flynn_region='ALPS'))
              for n in range(start,80)]
        route.fulfill(json={'body':json.dumps(dict(features=rows)),'at':now.isoformat()})
    start=1
    page.route('**/api/**',feed)
    page.add_init_script("localStorage.setItem('vigia-map','flat')")  # exercise flat-map controls
    page.goto(base_url+'#live')
    q=page.locator
    expect(q('#refreshNow')).to_be_enabled()
    q('#observe').click()
    page.keyboard.press('ArrowRight')
    expect(q('#obsOpen')).to_be_visible()
    page.keyboard.press('Space')
    expect(q('#obsPlay')).to_have_attribute('aria-label','Resume observation')
    page.keyboard.press('Escape')
    expect(q('#director')).to_be_hidden()
    q('#observe').click()
    q('#obsNext').click()
    q('#obsOpen').click()
    q('#recordBack').click()
    q('#results .record').first.hover()
    expect(q('#focusPreview')).to_be_visible()
    q('#allLanes').click()
    expect(q('#roadTrack')).to_be_visible()
    box=q('.trackGrid').bounding_box()
    page.mouse.move(box['x']+box['width']*.925,box['y']+4)
    page.mouse.down()
    page.mouse.move(box['x']+box['width']*.99,box['y']+4,steps=6)
    page.mouse.up()
    expect(q('#releaseBin')).to_be_visible()
    assert q('.trackGrid .scanned').count()>1
    q('#releaseBin').click()
    page.mouse.move(1,1)
    q('#records').evaluate('el=>el.scrollTop=650')
    start=0
    q('#refreshNow').evaluate('el=>el.click()')
    expect(q('#refreshNow')).to_be_enabled()
    expect(q('#pendingNews')).to_be_visible()
    assert q('#records').evaluate('el=>el.scrollTop')>600
    q('#pendingNews').click()
    expect(q('#pendingNews')).to_be_hidden()
    assert not errors
    page.close()
