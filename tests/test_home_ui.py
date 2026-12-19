"""Front page: main views plus More, the Care coverage hero and per-tile source states."""
from playwright.sync_api import expect
from test_globe import open_globe


def test_more_menu_names_the_active_secondary_view(browser, base_url):
    page = open_globe(browser, base_url, hash='#live', reduced=True, wait=False)
    try:
        expect(page.locator('#moreMenu')).to_be_hidden()
        page.click('#moreNav')
        expect(page.locator('#moreMenu')).to_be_visible()
        page.keyboard.press('Escape')
        expect(page.locator('#moreMenu')).to_be_hidden()
        page.click('#moreNav')
        page.click('#cyber')
        expect(page.locator('#moreMenu')).to_be_hidden()
        expect(page.locator('#moreNav')).to_have_text('Cyber')
        expect(page.locator('#moreNav')).to_have_attribute('aria-pressed', 'true')
        page.click('#live')
        expect(page.locator('#moreNav')).to_have_text('More')
        assert not page.errors
    finally:
        page.context.close()


def test_coverage_hero_states_the_tradeoff_and_can_be_hidden(browser, base_url):
    page = open_globe(browser, base_url, hash='#live', reduced=True, wait=False)
    try:
        hero = page.locator('#hero .hero')
        expect(hero).to_contain_text('171,366')
        expect(hero).to_contain_text('128,635')
        expect(hero.locator('svg rect.hc.lost').first).to_be_attached()
        page.click('#heroHide')
        expect(page.locator('#hero .hero')).to_have_count(0)
        page.reload()
        page.wait_for_selector('#app[data-ready="1"]')
        page.wait_for_timeout(800)
        expect(page.locator('#hero .hero')).to_have_count(0)
        assert not page.errors
    finally:
        page.context.close()


def test_each_tile_says_what_its_count_rests_on(browser, base_url):
    page = open_globe(browser, base_url, hash='#live', reduced=True, wait=False)
    try:
        states = page.locator('#recordStats .tileState')
        expect(states).to_have_count(4)
        page.wait_for_function("[...document.querySelectorAll('#recordStats .tileState')].every(e=>e.dataset.state!=='checking')")
        allowed = {'live', 'zero', 'kept', 'partial', 'backup', 'off'}
        assert set(states.evaluate_all('l=>l.map(e=>e.dataset.state)')) <= allowed
        # A dash must never be presented as live data.
        for tile in page.locator('#recordStats button[data-kind]').all():
            if tile.locator('b').inner_text() == '—':
                assert tile.locator('.tileState').get_attribute('data-state') == 'off'
    finally:
        page.context.close()
