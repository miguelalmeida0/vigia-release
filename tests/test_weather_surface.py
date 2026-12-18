from datetime import datetime, timezone
import json
from playwright.sync_api import expect


def test_weather_surface_controls(browser, base_url):
    page = browser.new_page(viewport=dict(width=1480,height=860), reduced_motion='reduce')
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    stamp = datetime.now(timezone.utc).isoformat()
    def feed(route):
        if route.request.url.endswith('/aviation'):
            rows = [dict(code=str(i),name='Station '+str(i),temp=i,wind=14+i,
                         lon=8+i*.4,lat=49+i%3,when=stamp,country='DE') for i in range(12)]
            return route.fulfill(json=dict(body=json.dumps(rows),at=stamp))
        route.fulfill(status=503)
    page.route('**/api/source/*', feed)
    page.goto(base_url+'#weather')
    expect(page.locator('[data-kind=station] b')).to_have_text('12')
    page.locator('#tilt').click()
    expect(page.locator('.wxSurface')).to_be_visible()
    expect(page.locator('#wxHint')).to_contain_text('2.5 °C')
    page.locator('#wxRelief').click()
    expect(page.locator('#wxRelief')).to_have_text('Relief ×1.5')
    page.locator('#wxMode').click()
    expect(page.locator('.wxSurface')).to_be_hidden()
    expect(page.locator('#wxCaption')).to_contain_text('Source readings')
    page.locator('#wxMode').click()
    page.locator('[data-metric=wind]').click()
    expect(page.locator('#wxHint')).to_contain_text('8 km/h')
    page.locator('[data-metric=rain]').click()
    expect(page.locator('#wxCaption')).to_contain_text('No readings')
    expect(page.locator('.wxSurface')).to_be_hidden()
    page.locator('[data-metric=temperature]').click()
    page.set_viewport_size(dict(width=390,height=844))
    page.click('#phoneTools')
    expect(page.locator('#wxMode')).to_be_in_viewport()
    page.locator('#tilt').click()
    expect(page.locator('#wxLayer')).to_be_hidden()
    expect(page.locator('#wxCaption')).to_have_text('Weather points · °C')
    assert not errors
    page.context.close()
