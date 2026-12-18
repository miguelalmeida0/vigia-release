"""Loading, map and comparison rules. The two road clusters have a one-way link."""
import json
import math
import re
from pathlib import Path

import pytest
from playwright.sync_api import expect

ROOT = Path(__file__).resolve().parents[1]


def test_no_decorative_dot_patterns():
    # Allow broad non-tiled light falloffs. Catch both shorthand and longhand tiles,
    # including dot textures embedded in template strings.
    files = [ROOT / 'index.html', *ROOT.glob('*.css'), *ROOT.glob('*.js')]
    for file in files:
        if file.name in ('three.min.js', 'vector.js'):
            continue
        text = file.read_text()
        assert not re.search(r'cvMesh|repeating-radial-gradient\s*\(', text, re.I), file
        for block in re.findall(r'[^{}]+', text):
            if re.search(r'radial-gradient\s*\(', block, re.I):
                assert not re.search(r'background-size\s*:|/\s*\d+(?:px|em|rem)|\b[1-8]px\b', block, re.I), file
        assert not re.search(r'<pattern\b[^>]*>(?:(?!</pattern>).)*<circle\b', text, re.I | re.S), file
    assert 'No decorative dot backgrounds' in (ROOT / 'DESIGN.md').read_text()


def network(page, one_site=False):
    scale = 111.195 * math.cos(math.radians(50.45466))
    points = [[30.5238 + dx / scale, 50.45466] for dx in (-.5, .5, 4, 6.4)]
    graph = dict(vertices=points, ways=[[0, [0, 1]], [1, [1, 2]], [0, [2, 3]]])
    population = [[*p, n] for p, n in zip(points, [300, 250, 800, 700])]
    if one_site:
        # One origin is 2.3 km from the baseline and 5.06 km from its closest
        # alternative via a detour. Reverse edges would change the optimum.
        def xy(x, y=0):
            return [30.5238 + x / scale, 50.45466 + y / 111.195]
        points = [xy(0), xy(.5), xy(4), xy(-4.5)]
        origin = xy(2.3)
        detour = xy(3.15, math.sqrt(2.53**2 - .85**2))
        graph = dict(vertices=points + [origin, detour],
                     ways=[[1, [4, 0]], [1, [4, 5, 2]], [1, [4, 3]]])
        population = [[*origin, 14002], [*points[2], 25000], [*points[3], 35000]]
    held = []

    def respond(route):
        url = route.request.url
        if '/ops/surface/' in url:
            held.append(route)
            return
        if '/ops/cells/' in url:
            return route.fulfill(json=population)
        if '/hospitals/around/' in url:
            return route.fulfill(json={'items': [
                dict(name='Hospital ' + str(i), id=str(i), lat=y, lon=x, category='Hospital')
                for i, (x, y) in enumerate(points)
            ]})
        route.fulfill(status=503, json={})

    page.route('**/api/**', respond)

    def finish():
        assert held
        held.pop(0).fulfill(json=graph)
        expect(page.locator('.cvScore')).to_be_visible()
        expect(page.locator('.cvScene')).to_have_count(0)
    return finish


@pytest.mark.parametrize('motion,width', [('no-preference', 1350), ('reduce', 390)])
def test_loading_to_distance_comparison(browser, base_url, motion, width):
    p = browser.new_page(viewport=dict(width=width, height=814), reduced_motion=motion)
    p.set_default_timeout(7000)
    finish = network(p)
    p.goto(base_url + '?city=Kyiv#coverage')
    expect(p.locator('.cvChecks [data-state=ready]')).to_have_count(2)
    expect(p.locator('.cvCaption')).to_have_text('Checking the road network…')
    expect(p.locator('.cvTravel')).to_have_count(2)
    expect(p.locator('.cvSummary i').first).to_be_visible()
    expect(p.locator('[data-cover=export]')).to_be_disabled()
    if motion == 'reduce':
        assert p.locator('.cvWait').evaluate('e=>e.getAnimations({subtree:true}).length') == 0
    else:
        p.wait_for_function("""() => {
            const read=s=>getComputedStyle(document.querySelector(s));
            const now=[read('.cvTravel').strokeDashoffset,read('.cvGhost i').backgroundPosition];
            window.firstFrame ||= now;
            return now.every((v,i)=>v!==firstFrame[i]);
        }""")
    finish()
    expect(p.locator('.cvTitle')).to_have_count(1)
    expect(p.locator('path[data-cell]')).to_have_count(4)
    expect(p.locator('.cvLegend')).to_contain_text('At least one site within 5 km')
    p.locator('[data-cover=backup]').click()
    expect(p.locator('.cvLegend')).to_contain_text('Both sites within 5 km')
    p.locator('.cvChange > summary').click()
    expect(p.locator('.cvDelta b')).to_have_text(['1,500', '550'])
    expect(p.locator('.cvNet')).to_contain_text('+950')
    p.get_by_role('button', name='In range only with the nearest pair').click()
    expect(p.locator('.cvReading h3')).to_have_text('300 residents')
    expect(p.locator('.cvReading strong')).to_have_text('One site within 5 km by road')
    expect(p.locator('[data-cell="0"]')).to_be_focused()
    p.locator('.cvCompareDist summary').click()
    expect(p.locator('.cvCompareDist span')).to_have_text(['Nearest pair 2 sites', 'Selected pair 1 site'])
    p.locator('[data-cell="0"]').focus()
    p.keyboard.press('ArrowRight')
    expect(p.locator('[data-cell="1"]')).to_be_focused()
    expect(p.locator('.cvReading h3')).to_have_text('250 residents')
    p.get_by_role('button', name='In range only with the selected pair').click()
    expect(p.locator('.cvReading h3')).to_have_text('800 residents')
    assert not re.search(r'\b(lost|gained)\b', p.locator('#coverage').inner_text(), re.I)
    with p.expect_download() as dl:
        p.locator('[data-cover=export]').click()
    data = json.loads(dl.value.path().read_text())
    assert data['comparison']['target'] == 'Both sites within 5 km by sampled road distance'
    assert data['chosen']['lost'] == 550
    assert sum(c['residents'] for c in data['cells'] if c['change'] == 'lost') == 550
    p.locator('.cvRetain').click()
    expect(p.locator('.cvDelta b').last).to_have_text('0')
    p.close()


def test_selected_area_crosses_the_five_km_limit(browser, base_url):
    page = browser.new_page(reduced_motion='reduce')
    page.set_default_timeout(6500)
    finish = network(page, one_site=True)
    page.goto(base_url + '?city=Kyiv#coverage')
    expect(page.locator('.cvCaption')).to_have_text('Checking the road network…')
    finish()
    page.locator('.cvChange > summary').click()
    expect(page.locator('.cvDelta b').last).to_have_text('14,002')
    page.get_by_role('button', name='In range only with the nearest pair').click()
    expect(page.locator('.cvReading h3')).to_have_text('14,002 residents')
    expect(page.locator('.cvReading strong')).to_have_text('Neither selected site within 5 km by road')
    page.locator('.cvCompareDist summary').click()
    expect(page.locator('.cvCompareDist span')).to_have_text(['Nearest pair 2.3 km', 'Selected pair 5.1 km'])
    page.locator('[data-cover="radius:8"]').click()
    expect(page.locator('.cvDelta b').last).to_have_text('0')
    page.close()
