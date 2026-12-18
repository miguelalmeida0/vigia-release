import pytest
import care
from playwright.sync_api import expect


@pytest.mark.parametrize(
    "route,endpoint,count",
    [("terrain", "/api/dem/", 1), ("compare", "/api/history", 2)],
)
def test_motion(browser, base_url, route, endpoint, count):
    p = browser.new_page(
        viewport=dict(width=1400, height=850), reduced_motion="no-preference"
    )
    held = []

    def intercept(r):
        if endpoint in r.request.url:
            held.append(r)
        else:
            r.fulfill(status=503)

    p.route("**/api/**", intercept)
    p.goto(base_url + "#" + route)
    scans = p.locator(".mapScan:visible")
    expect(scans).to_have_count(count)
    p.wait_for_timeout(250)

    def frames():
        return scans.evaluate_all(
            'els=>els.map(e=>getComputedStyle(e.querySelector(".scanLines i")).transform)'
        )

    a = frames()
    p.wait_for_timeout(185)
    b = frames()
    assert held and len(b) == count and all(x != y for x, y in zip(a, b))
    for r in held:
        r.fulfill(status=503)
    expect(scans).to_have_count(0, timeout=8000)
    p.close()


def test_directory(monkeypatch):
    monkeypatch.setattr(care, "norwegian", lambda day: [])
    for y, x, provider in [
        (63.43, 10.4, "Healthsites / HDX"),
        (48.86, 2.35, "FINESS"),
        (51.51, -0.13, "CQC England"),
    ]:
        data = care.facilities(y, x, 10, 0)
        assert provider in data["sources"]
        assert any(r["category"] == "Hospital" for r in data["items"])
        assert all(care.distance(y, x, r["lat"], r["lon"]) <= 10 for r in data["items"])
        if y > 60:
            assert any("olavs" in r["name"].lower() for r in data["items"])
