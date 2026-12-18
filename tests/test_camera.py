"""Measure the map center actually sent to the canvas on each draw."""
import pytest

def test_hotspot_flights_stay_between_endpoints(make_app):
    app = make_app()
    app.wait_ready()
    page = app.page
    page.wait_for_timeout(3000)
    page.evaluate("""() => {
      const canvas = document.querySelector('#cBase')
      const ctx = canvas.getContext('2d')
      const original = ctx.setTransform
      window.centers = []
      ctx.setTransform = function(...args) {
        original.apply(this, args)
        const [k,,,ky,tx,ty] = args
        if (tx || ty) centers.push([(canvas.width/2-tx)/k, (canvas.height/2-ty)/ky])
      }
    }""")
    page.keyboard.press("0")
    page.wait_for_timeout(900)
    for i in range(6):
        page.evaluate("centers=centers.slice(-1)")
        page.keyboard.press("j")
        page.wait_for_timeout(2500)
        points = page.evaluate("centers")
        assert len(points)>2
        for axis in zip(*points):
            lo,hi=sorted([axis[0],axis[-1]])
            assert lo-0.1 <= min(axis) and max(axis) <= hi+0.1, f"Hotspot {i+1} overshot"
