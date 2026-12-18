"""Operations must explain the difference between group demand, exposure and reachability."""
import pytest
from playwright.sync_api import expect


@pytest.fixture
def ops(browser, base_url):
    page = browser.new_page(viewport={"width": 1440, "height": 840}, reduced_motion="reduce")
    page.set_default_timeout(7000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/api/**", lambda route: route.fulfill(status=503, json={}))
    page.goto(base_url + "#operations", wait_until="domcontentloaded")
    expect(page.locator(".opGoal h2")).to_have_text("Can 12 people get emergency care?")
    yield page
    page.close()
    assert not errors


def press(p, key):
    p.locator('#command button[data-op="' + key + '"]').first.click()


def report(p, site, count):
    press(p, 'checksite:' + str(site))
    f = p.locator('form[data-act=verify]')
    f.locator('[name=places]').fill(str(count))
    f.locator('[name=note]').fill('Exercise response')
    f.locator('input[required][type=checkbox]').check()
    f.locator('button.primary').click()
    press(p, 'page:Decision')


def test_closure_and_expiry_explain_different_losses(ops):
    p = ops
    active = p.locator('.opTime[aria-pressed=true]')
    progress = p.locator('.opOutcome progress')
    expect(active).to_have_accessible_name('After 30 minutes, 23,186 residents inside the circle, 0 residents cut off, 3 of 4 routes blocked')
    expect(p.locator('.opTimeFoot')).to_contain_text('Access unknown for 3,263')
    expect(p.locator('.opOutcome')).to_contain_text('Capacity unknown')
    press(p, 'time:0')
    expect(active).to_be_focused()
    expect(active).to_contain_text('16,955')
    report(p, 0, 9)
    expect(progress).to_have_attribute('value', '9')
    expect(p.locator('.opGoal')).to_contain_text('3 places still needed')
    press(p, 'jump:30')
    expect(progress).to_have_attribute('value', '0')
    expect(p.locator('.opTrip s')).to_have_count(3)
    press(p, 'explain')
    expect(p.locator('.opMethod dd')).to_have_text(['12', '0', '12', '4', '1', '9'])
    press(p, 'dismiss')
    report(p, 3, 7)
    expect(progress).to_have_attribute('value', '7')
    expect(p.locator('.opOutcome')).to_contain_text('5 places still needed')
    press(p, 'time:60')
    expect(progress).to_have_attribute('value', '0')
    expect(p.locator('.opTrip.on')).to_contain_text('Reconfirm intake')
    press(p, 'explain')
    # Both confirmations are expired, so the closure alone now excludes zero places.
    expect(p.locator('.opMethod dd')).to_have_text(['12', '0', '12', '4', '1', '0'])


def test_group_and_radius_are_independent(ops):
    p = ops
    press(p, 'plan')
    f = p.locator('form[data-act=plan]')
    f.locator('[name=demand]').fill('1')
    f.locator('[name=limit]').fill('1')
    press(p, 'time:0')
    expect(f.locator('[name=demand]')).to_have_value('1')
    p.locator('[data-field=op-cut]').click()
    p.get_by_role('option', name='None', exact=True).click()
    f.locator('button.primary').click()
    expect(p.locator('.opGoal h2')).to_have_text('Can 1 person get emergency care?')
    expect(p.locator('.opOutcome')).to_contain_text('No qualifying route')
    expect(p.locator('.opTrip small')).to_have_text([s + ' km' for s in (
        'Over drive limit · 7.2', 'Over drive limit · 11.8', 'Over drive limit · 8.8', 'Over drive limit · 1.4')])
    press(p, 'time:30')
    expect(p.locator('.opTime.on')).to_have_accessible_name('After 30 minutes, 23,186 residents inside the circle, 0 residents cut off, 0 of 4 routes blocked')
    press(p, 'plan')
    f.locator('[name=radius]').fill('10')
    f.locator('button.primary').click()
    expect(p.locator('.opTime.on b')).to_have_text('—')
    expect(p.locator('.opTimeFoot')).to_contain_text('beyond the 10 km study area')
    expect(p.locator('.opOutcome progress')).to_have_attribute('max', '1')


def test_mobile_and_tablet_plan_navigation(ops):
    p = ops
    for w in [320, 390, 870, 1280]:
        p.set_viewport_size(dict(width=w, height=800))
        if w <= 820:
            press(p, 'overview')
            expect(p.locator('.opGoal h2')).to_be_in_viewport()
        for selector in ('.opLayout', '.opHead', '.opMatrix', '.opTime', '.opGoal', '.opBody', '.opTrip'):
            assert p.locator(selector).evaluate_all('els => els.length && els.every(el => el.scrollWidth <= el.clientWidth + 1)'), (w, selector)
        press(p, 'explain')
        expect(p.locator('.opMethod h2')).to_be_in_viewport()
        press(p, 'dismiss')
        expect(p.locator('.opGoal h2')).to_be_in_viewport()
    press(p, 'exit')
    expect(p.locator('#command')).not_to_be_visible()


def test_try_other_sites_reuses_plan_but_never_copies_checks(ops):
    p = ops
    report(p, 3, 5)
    press(p, 'alternatives')
    expect(p.locator('#locations section')).to_contain_text('Care lookup unavailable')
    p.locator('#locations [data-geo=exit]').first.click()
    expect(p.locator('.opOutcome progress')).to_have_attribute('value', '5')
    p.route('**/api/hospitals/around/**', lambda route: route.fulfill(json={'items': [
        dict(id='bka/771834', category='Hospital', name='Current site', lat=48.57, lon=7.82),
        dict(id='test-1', category='Hospital', name='Alternative site', lat=48.56, lon=7.83)
    ]}))
    p.route('**/api/ops/journey/**', lambda route: route.fulfill(json=dict(
        minutes=4, snap=10, km=1.5, at='2026-01-02T03:04:00Z', line=[[7.823, 48.571], [7.83, 48.56]])))
    read = "() => JSON.parse(localStorage.getItem('vigia.ops.2')).log"
    original = p.evaluate(read)
    press(p, 'alternatives')
    expect(p.locator('#locations input:checked')).to_have_count(1)
    expect(p.locator('#locations label:has(input:checked)')).to_contain_text('Alternative site')
    p.locator('[data-geo=paths]').click()
    expect(p.locator('#locations .geoList')).to_contain_text('Within drive limit')
    p.locator('[data-geo=open]').click()
    expect(p.locator('.opTrip b')).to_have_text('Alternative site')
    expect(p.locator('.opTime.on')).to_have_attribute('data-op', 'time:30')
    copy = p.evaluate(read)
    assert len(copy) == 1
    assert copy[0]['plan'] == original[0]['plan']
    assert copy[0]['area']['origin'] == original[0]['area']['origin']
    expect(p.locator('.opOutcome progress')).to_have_attribute('value', '0')
    press(p, 'share')
    press(p, 'previous')
    expect(p.locator('.opOutcome progress')).to_have_attribute('value', '5')
    assert p.evaluate(read) == original


def test_planning_context_in_decision_map_method_and_export(ops):
    import json
    p=ops
    expect(p.locator('.opAssumption')).to_contain_text('No incident report')
    expect(p.locator('.opMapTitle')).to_contain_text('NO LIVE INCIDENT LINKED')
    expect(p.locator('.opMapTitle')).to_contain_text('Assumed road closure after 30 min')
    press(p,'explain')
    expect(p.locator('.opMethod')).to_contain_text('The selected medical service is emergency care')
    press(p,'dismiss')
    with p.expect_download() as save:
        press(p,'export')
    context=json.loads(save.value.path().read_text())['context']
    assert context['incident'] is None and context['assumedPatients']==12
    assert context['assumedClosure']['minutesFromStart']==30


def test_population_detail_is_optional(ops):
    p = ops
    expect(p.locator('.opTimeFoot')).to_be_hidden()
    expect(p.locator('.opFacts')).to_contain_text('Reported places')
    press(p, 'impact')
    expect(p.locator('.opTimeFoot')).to_be_visible()
    press(p, 'time:60')
    expect(p.locator('[data-op=impact]')).to_have_attribute('aria-expanded', 'true')
    press(p, 'impact')
    expect(p.locator('.opTimeFoot')).to_be_hidden()
