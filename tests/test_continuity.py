"""Visual regression check independent of frame rate and camera internals."""

def test_basemap_never_disappears(make_app):
    app=make_app()
    app.wait_ready()
    page=app.page
    page.wait_for_timeout(1200)
    page.evaluate("""() => {
      const probe = document.createElement('canvas');
      probe.width = 100; probe.height = 80;
      const ctx = probe.getContext('2d',{willReadFrequently:true});
      const base = document.querySelector('#cBase');
      window.coverage=[];
      function measure() {
        ctx.drawImage(base,0,0,100,80);
        const pixels=ctx.getImageData(0,0,100,80).data;
        let count=0;
        for(let i=0;i<pixels.length;i+=4) if(pixels[i]+pixels[i+1]+pixels[i+2]>41) count++;
        coverage.push(count);
        requestAnimationFrame(measure);
      }
      measure();
    }""")
    page.locator('[data-h=h1]').click()
    for _ in range(5):
        page.wait_for_timeout(1350)
        page.keyboard.press('j')
    page.wait_for_timeout(1350)
    for key in ('k','k','j','j','Escape'):
        page.keyboard.press(key)
        page.wait_for_timeout(130)
    page.wait_for_timeout(650)
    frames=page.evaluate('coverage')
    assert len(frames)>40
    assert min(frames)>10, f"Basemap vanished in frame {frames.index(min(frames))}"
    assert not page.locator('#dt.in').count()
