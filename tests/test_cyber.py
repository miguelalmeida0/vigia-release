from datetime import datetime, timedelta, timezone
from playwright.sync_api import expect

def test_cyber(browser,base_url):
    p=browser.new_page(viewport={"width":390,"height":844})
    p.clock.install()
    now=datetime.now(timezone.utc)
    def item(name,age,path,host="therecord.media"):
        stamp=(now-timedelta(hours=age)).isoformat()
        return f'<item><title>{name}</title><link>https://{host}/{path}</link><pubDate>{stamp}</pubDate><description>Summary</description></item>'
    one=item('Service offline after cyberattack',1,'incident')
    stories=one+one+item('Ransomware disruption',10,'two')+item('Cyberattack',25,'expired')+item('Cyberattack',-2,'future')+item('Cyberattack',2,'bad','example.org')+item('Upcoming webinar',1,'webinar')
    failed=False
    def reply(route):
        if route.request.url.endswith('/record') and not failed:
            return route.fulfill(json={'body':'<rss><channel>'+stories+'</channel></rss>','at':now.isoformat()})
        route.fulfill(status=503)
    p.route('**/api/source/*',reply)
    p.goto(base_url+'#cyber')
    expect(p.locator('#mode')).to_have_text('Partial')
    expect(p.locator('[data-story]')).to_have_count(2)
    assert p.evaluate("document.documentElement.scrollWidth<=390")
    p.locator('[data-cyspan="6"]').click()
    expect(p.locator('[data-story]')).to_have_count(1)
    p.locator('[data-cyspan="24"]').click()
    p.locator('[data-topic=extortion]').click()
    expect(p.locator('[data-story]')).to_have_count(1)
    p.locator('[data-story]').click()
    expect(p.locator('#records a')).to_have_attribute('href','https://therecord.media/two')
    p.locator('#saveRecord').click()
    expect(p.locator('#caseBadge')).to_have_text('1')
    p.locator('#recordBack').click()
    p.locator('#clearCy').click()
    p.locator('#match').fill('offline')
    expect(p.locator('[data-story]')).to_have_count(1)
    p.locator('#cySource').select_option('bc')
    expect(p.locator('#cyCount')).to_have_text('Coverage unavailable')
    p.locator('#clearCy').click()
    failed=True
    p.locator('#refreshNow').click()
    expect(p.locator('#refreshNow')).to_be_enabled()
    expect(p.locator('#mode')).to_have_text('Partial')
    expect(p.locator('[data-story]')).to_have_count(2)
    p.clock.fast_forward(310000)
    expect(p.locator('#mode')).to_have_text('Offline')
    expect(p.locator('[data-story]')).to_have_count(0)
    expect(p.locator('#cyCount')).to_have_text('Coverage unavailable')
    p.close()
