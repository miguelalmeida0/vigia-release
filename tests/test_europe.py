import json
from datetime import timezone, datetime, timedelta

from playwright.sync_api import expect


def test_research_export_and_persistence(browser, base_url):
    page = browser.new_page(viewport=dict(width=390, height=844))
    now = datetime.now(timezone.utc).isoformat()

    def respond(r):
        if not r.request.url.endswith("/defence"):
            return r.fulfill(status=503)
        record = dict(
            cveID="CVE-2000-0001",
            vendorProject="Example",
            product="Fixture",
            vulnerabilityName="Fixture",
            requiredAction="Review vendor guidance",
            knownRansomwareCampaignUse="Unknown",
            dateAdded=now[:10],
            dueDate=now[:10],
        )
        r.fulfill(json=dict(at=now, release=now, items=[record]))

    page.route("**/api/**", respond)
    page.goto(base_url + "#cyber")
    page.locator('[data-research="2"]').click()
    page.locator("#watchForm input").fill("Example")
    page.locator("#watchForm button").click()
    page.locator(".researchCard summary").click()
    page.locator(".researchCard textarea").fill("Test review")
    page.locator('[data-state="In progress"]').click()
    page.reload()
    page.locator('[data-research="3"]').click()
    expect(page.locator(".researchCard")).to_contain_text("In progress")
    with page.expect_download() as save:
        page.locator("#exportResearch").click()
    assert (
        json.loads(save.value.path().read_text())["advisories"][0]["review"]["note"]
        == "Test review"
    )
    assert page.evaluate("document.documentElement.scrollWidth<=390")
    page.close()


def test_weather_and_expiry(browser, base_url):
    page = browser.new_page()
    now = datetime.now(timezone.utc)

    def respond(r):
        if r.request.url.endswith("/alerts"):
            rows = [
                dict(
                    id=str(n),
                    area="Test region",
                    country="SE",
                    event="Wind",
                    when=now.isoformat(),
                    until=(now + timedelta(hours=n)).isoformat(),
                    sent=now.isoformat(),
                    severity="Moderate",
                    certainty="Likely",
                )
                for n in [-1, 1]
            ]
            body = dict(items=rows, available=["SE"], missing=["DE"])
        elif r.request.url.endswith("/aviation"):
            body = [
                dict(
                    code="TEST",
                    name="Test airport",
                    temp=3,
                    wind=16,
                    country="SE",
                    lon=20.26,
                    lat=63.825,
                    when=now.isoformat(),
                )
            ]
        else:
            return r.fulfill(status=503)
        r.fulfill(json=dict(body=json.dumps(body), at=now.isoformat()))

    page.route("**/api/**", respond)
    page.goto(base_url + "#weather")
    expect(page.locator("[data-kind=warning] b")).to_have_text("1")
    page.get_by_role("combobox", name="Weather country").click()
    page.get_by_role("option", name="Sweden · 2").click()
    expect(page.locator("#results")).to_contain_text("Test airport")
    expect(page.locator("#results")).to_contain_text("Test region")
    page.close()


def test_paths(browser, base_url):
    page = browser.new_page(viewport=dict(width=1440, height=900))

    def respond(r):
        url = r.request.url
        if "/hospitals/" in url:
            return r.fulfill(
                json=dict(
                    at=datetime.now(timezone.utc).isoformat(),
                    items=[
                        dict(
                            emergency="unknown",
                            name="Hospital " + str(i),
                            id=str(i),
                            lat=40.34,
                            lon=-7.55 + i * 0.01,
                        )
                        for i in range(3)
                    ],
                )
            )
        if "/journey/" in url:
            x = float(url.split(",")[-1])
            return r.fulfill(
                json=dict(
                    km=2, minutes=8, refs=[], snap=0, line=[[-7.55, 40.33], [x, 40.34]]
                )
            )
        r.fulfill(status=503)

    page.route("**/api/**", respond)
    page.goto(base_url + "#terrain")
    page.locator("[data-ops=routes]").click()
    page.locator("#testAccess").click()
    lines = page.locator("#routePlan path[data-trip]")
    expect(lines).to_have_count(3, timeout=10000)
    assert len(set(lines.evaluate_all("a=>a.map(e=>e.getAttribute('stroke'))"))) == 3
    page.locator('button[data-trip="1"]').click()
    expect(page.locator('[data-path="1"]')).to_have_attribute("aria-pressed", "true")
    page.locator("button[data-trip=toggle]").click()
    expect(page.locator("#routePlan svg")).to_have_count(0)
    page.close()


def test_swedish_feed_boundary():
    from europe import in_sweden

    assert in_sweden(63.825, 20.26)
    assert not in_sweden(55.68, 12.57)
