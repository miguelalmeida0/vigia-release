"""Cross-panel correctness, saved evidence and source isolation."""
import json
from playwright.sync_api import expect

def start(make_app, **kw):
    app = make_app(reduced=True, **kw)
    app.wait_ready()
    return app.page

def test_time_window_and_focus(make_app):
    p=start(make_app)
    expect(p.locator('[data-n="obs"]')).to_have_text('460')
    p.locator('[data-h="h1"]').click()
    expect(p.locator('#back')).to_be_focused()
    p.keyboard.press('Tab')
    assert not p.evaluate("document.querySelector('#ov').contains(document.activeElement)")
    p.locator('#earlier').click()
    p.locator('#earlier').click()
    p.locator('#earlier').click()
    expect(p.locator('#dt')).to_contain_text('Outside this time window')
    expect(p.locator('[data-n="o"]')).to_have_text('0')
    assert p.locator('#addCase').count()==0
    p.locator('#latest').click()
    expect(p.locator('#dt')).to_contain_text('In force')
    p.locator('#back').click()
    expect(p.locator('[data-h="h1"]')).to_be_focused()

def test_persistent_mixed_brief(make_app):
    p=start(make_app)
    p.locator('#focusPT').click()
    p.locator('#watchBtn').click()
    p.locator('#addCase').click()
    p.locator('#more').click()
    p.locator('[data-page=cases]').click()
    p.locator('#name').fill('Portugal evidence')
    p.locator('#notes').fill('Verify independently <test>')
    p.keyboard.press('Escape')
    p.locator('#sources').click()
    p.locator('[data-page="fires"]').click()
    p.locator('.record').first.click()
    p.locator('#saveRecord').click()
    p.reload()
    p.wait_for_selector('#app[data-ready="1"]')
    expect(p.locator('#caseBadge')).to_have_text('2')
    p.locator('#more').click()
    p.locator('[data-page=cases]').click()
    expect(p.locator('#name')).to_have_value('Portugal evidence')
    with p.expect_download() as save:
        p.locator('#export').click()
    out=save.value.path().read_text()
    for txt in ['Verify independently <test>','SIMULATED','HISTORICAL','ICNF','Northern Portugal']:
        assert txt in out
    p.locator('[data-item="1"]').click()
    expect(p.locator('#records')).to_contain_text('ICNF code')
    p.locator('#watches').click()
    expect(p.locator('#desk')).to_contain_text('Northern Portugal')
    p.locator('[data-open="h2"]').click()
    expect(p.locator('#watchBtn')).to_have_text('Watching · 150 km')

def test_source_switch_and_replay_boundaries(make_app):
    p=start(make_app)
    p.locator('#sources').click()
    p.locator('[data-page="fires"]').click()
    expect(p.locator('#recordStats b').first).to_have_text('498')
    p.locator('#archiveRange').press('Home')
    expect(p.locator('#recordStats b').first).to_have_text('0')
    p.locator('#archiveRange').press('End')
    expect(p.locator('#recordStats b').first).to_have_text('1035')
    p.locator('#match').fill('Vila Nova de Paiva')
    p.locator('.record').first.click()
    p.locator('#jumpStart').click()
    expect(p.locator('#records')).to_contain_text('Withheld in replay')
    p.locator('#sources').click()
    p.locator('[data-page="monitor"]').click()
    expect(p.locator('#mode')).to_have_text('Simulation')
    expect(p.locator('#records')).to_be_hidden()

def test_core_json_and_escaping(make_app):
    p=start(make_app)
    p.locator('#sources').click()
    p.locator('[data-page="core"]').click()
    data={'events':[{'id':'case-1','label':'<img onerror=alert()>','lastSeenAt':'2024-06-02T10:00:00Z','physicalState':{'state':'unknown'}}]}
    p.locator('#file').set_input_files({'name':'test.json','mimeType':'application/json','buffer':json.dumps(data).encode()})
    expect(p.locator('#coreBody')).to_contain_text('<img onerror=alert()>')
    assert p.locator('#coreBody img').count()==0

def test_narrow_workspaces(make_app):
    p=start(make_app,width=390,height=844)
    p.route('**/api/source/*',lambda r:r.fulfill(status=503))
    for view in ['thermal','weather','live']:
        p.locator('#more').click()
        p.locator(f'[data-page="{view}"]').click()
        expect(p.locator('body')).to_have_attribute('data-view',view)
        assert p.evaluate("document.documentElement.scrollWidth<=390")
        assert p.evaluate("document.querySelector('header').scrollWidth<=390")
