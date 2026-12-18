"""Opt-in Playwright smoke check against the actual running server."""
import os
import shutil
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:3000/'
errors = []
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('VIGIA_CHROME') or shutil.which('chromium'),
                                 args=['--enable-unsafe-swiftshader','--no-proxy-server'])
    for width in (1400,390):
        page = browser.new_page(viewport={'width':width,'height':864})
        page.set_default_timeout(60000)
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.on('response',lambda r: errors.append(f'{r.status} {r.url}') if r.status>=400 else None)
        for key in ['thermal','live','weather','cyber','terrain','compare','connections','operations','coverage']:
            page.goto(base+('?city=Kyiv' if key=='coverage' else '?smoke='+key)+'#'+key)
            page.wait_for_selector('#app[data-ready="1"]')
            if key in ['thermal','live','weather','cyber']:
                page.wait_for_selector('#refreshNow:enabled')
                state=page.locator('#mode').inner_text()
                print(width,key,state,flush=True)
                if state.lower()=='offline': errors.append(key+' offline')
                if key=='thermal':
                    page.locator('#sources').evaluate('button=>button.click()')
                    for row in page.locator('.feedrow .pair').all_inner_texts():
                        print(' ',row.replace('\n',' '),flush=True)
                        if row.splitlines()[-1] in ('Unavailable','Stale','Last good','Partial'):
                            errors.append(row)
                    page.keyboard.press('Escape')
            elif key=='coverage':
                page.wait_for_selector('.cvScore')
                assert page.url.endswith('#coverage')
                page.wait_for_function('document.querySelector(".cvBase")?.dataset.state==="ready" && document.querySelector(".cvBase canvas")?.getAttribute("aria-label")?.length>0')
                assert page.locator('[data-cell]').count()>0
                print(width,key,page.locator('.cvScore').inner_text().splitlines()[:3],flush=True)
                if page.locator('.cvRetain').count():
                    page.locator('.cvRetain').click()
                    assert page.locator('.cvDelta span:last-child b').inner_text()=='0'
                    print(width,'kept areas',page.locator('.cvScore').inner_text().splitlines()[:3],flush=True)
                assert page.evaluate('document.querySelector("#coverage").scrollWidth<=innerWidth+1')
                page.locator('.cvExit').click()
            elif key=='operations':
                page.wait_for_selector('#command[open] .opPlot polyline',state='attached')
                assert page.locator('.opTrip').count()==4
                assert '3 of 4' in page.locator('.opWarn').first.inner_text()
                page.locator('#command button[data-op="time:0"]').click()
                page.locator('#command button[data-op="time:180"]').click()
                page.wait_for_function('document.querySelector(".opBase")?.dataset.state==="ready" && document.querySelector(".opBase canvas")?.getAttribute("aria-label")?.length>0')
                print(width,key,page.locator('.opMapTitle').inner_text().replace('\n',' '),flush=True)
                assert page.evaluate('document.querySelector(".opLayout").scrollWidth<=innerWidth+1')
                page.locator('.opX').click()
            else:
                page.wait_for_selector('#labMain[data-mode="'+key+'"]')
                page.wait_for_timeout(5000)
                print(width,key,page.locator('#labMain h1,#labMain h2').first.inner_text(),flush=True)
            if page.evaluate('document.documentElement.scrollWidth>innerWidth+1'):
                errors.append(f'{key} overflow at {width}px')
        page.close()
    browser.close()
if errors:
    raise SystemExit('\n'.join(errors))
