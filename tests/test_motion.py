from datetime import datetime, timedelta, timezone
from playwright.sync_api import expect

def test_time_depth_navigation(browser,base_url):
    page=browser.new_page(viewport={'width':1360,'height':860},reduced_motion="reduce")
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    now=datetime.now(timezone.utc)
    def feed(route):
        if route.request.url.endswith('/noaa21'):
            csv='latitude,longitude,acq_date,acq_time,confidence,satellite,frp\n'
            for i,age in enumerate([8,17,93,126]):
                when=now-timedelta(minutes=age)
                csv+=f'43,{3+i},{when:%Y-%m-%d},{when:%H%M},n,N21,{10+i}\n'
            return route.fulfill(json={'body':csv,'at':now.isoformat()})
        route.fulfill(status=503)
    page.route('**/api/source/*',feed)
    page.add_init_script("localStorage.setItem('vigia-map','flat')")  # exercise flat-map controls
    page.goto(base_url)
    expect(page.locator('#refreshNow')).to_be_enabled()
    expect(page.locator('.record')).to_have_count(4)
    page.locator('#tilt').click()
    expect(page.locator('#pitchBox')).to_be_visible()
    page.locator('#pitch').press('End')
    expect(page.locator('#pitchVal')).to_have_text('60°')
    page.locator('[data-bin]:enabled').last.click()
    expect(page.locator('.record')).to_have_count(2)
    page.locator('.record').first.click()
    expect(page.locator('.assessment b')).to_contain_text('10 MW')
    page.keyboard.press('ArrowRight')
    expect(page.locator('.assessment b')).to_contain_text('11 MW')
    page.keyboard.press('Escape')
    page.keyboard.press('Escape')
    expect(page.locator('.record')).to_have_count(4)
    page.locator('#playReports').click()
    expect(page.locator('#playReports')).to_have_attribute('aria-pressed','true')
    expect(page.locator('.record')).to_have_count(1)
    expect(page.locator('[data-bin="44"]')).to_have_attribute('aria-pressed','true',timeout=3000)
    page.locator('#playReports').click()
    page.locator('#moreNav').click()
    page.locator('#thermal').click()
    expect(page.locator('#heightKey')).to_contain_text('MW')
    page.locator('#weather').click()
    page.locator('[data-metric="wind"]').click()
    expect(page.locator('#heightKey')).to_contain_text('km/h')
    page.locator('#sources').click()
    page.locator('#gapsOnly').click()
    expect(page.locator('.feedrow[data-health="Received"]')).to_be_hidden()
    assert not errors
    page.close()
