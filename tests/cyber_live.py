"""Run against serve.py after acquisition. Uses real provider records in a disposable browser."""
import json,sys,os,gzip,shutil,tempfile
from pathlib import Path
from urllib.request import build_opener,Request,ProxyHandler
from urllib.error import HTTPError
from playwright.sync_api import sync_playwright,expect
base=(sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:3000').rstrip('/')+'/'
http=build_opener(ProxyHandler({}))
url=base+'backend/api/cyber'
raw=http.open(Request(url,headers={'Accept-Encoding':'gzip'}))
assert raw.headers['Content-Encoding']=='gzip'
data=json.loads(gzip.decompress(raw.read()))
assert data['schema']==1 and data['rows']
by={r['id']:r for r in data['rows']}
assert len(by)==len(data['rows'])
for req,expected in [(Request(url,headers={'If-None-Match':raw.headers['ETag']}),304),(Request(base+'.tmp/cyber/CISA.gz'),404),(Request(base+'.tmp/cyber/snapshot.json'),404),(Request(url,data=b''),404)]:
    try:http.open(req)
    except HTTPError as ex:assert ex.code==expected
    else:raise AssertionError(req.full_url)
print('Conditional GET, gzip, read-only, cache isolation and unique records passed',len(by),flush=True)
errors=[]
with sync_playwright() as pw,tempfile.TemporaryDirectory() as out:
    b=pw.chromium.launch(executable_path=os.getenv('VIGIA_CHROME') or shutil.which('chromium'),args=['--enable-unsafe-swiftshader','--no-proxy-server'])
    p=b.new_page(viewport=dict(width=1480,height=900),reduced_motion='reduce')
    p.on('pageerror',lambda ex:errors.append(str(ex)))
    p.on('request',lambda r:errors.append('private text in request') if 'Local-only-label' in r.url+(r.post_data or '') else None)
    p.set_default_timeout(9000)
    def loc(x):return p.locator(x).first
    def click(x):loc(x).click()
    def cmd(a,v=None):click('[data-cmd="'+a+'"]'+('' if v is None else '[data-value="'+v+'"]'))
    def nav(v):click('.cyGroup [data-value="'+v+'"]')
    def export(a='export'):
        with p.expect_download() as save:cmd(a)
        dest=Path(out)/'download.json'
        save.value.save_as(dest)
        return json.loads(dest.read_text())
    def check_size():
        assert p.evaluate('''() => ['#cyberBoard','.cyDesk','body'].every(s=>{let e=document.querySelector(s);return e.scrollWidth<=e.clientWidth+1})'''),(p.url,p.viewport_size)
    p.goto(base+'#cyber')
    expect(loc('.cyFocus .cyRecord')).to_be_visible()
    for w in [1672,1440,1280,1024,961,960,768,430,390,320,1450]:
        p.set_viewport_size(dict(width=w,height=880))
        check_size()
    nav('Changes')
    cmd('only','revised')
    assert len(export()['records'])==sum(bool(r.get('baseline')) for r in by.values())
    cmd('only','newUse')
    got=export()['records']
    assert all(any(c['field']=='Ransomware use' and c['after']=='Known' for c in r['baseline']) for r in got)
    nav('Exploitation')
    row=loc('#cyResults .cyRecord')
    identity=row.get_attribute('data-value')
    p.keyboard.press('/')
    expect(loc('#cyQ')).to_be_focused()
    loc('#cyQ').fill(identity)
    row.click()
    expect(loc('#cyDossier')).to_be_visible()
    assert identity in p.url and loc('.cyPaper a').get_attribute('href')==by[identity]['url']
    p.reload()
    expect(loc('#cyDossier')).to_be_visible()
    click('#cyFollow .vSelect')
    p.keyboard.press('ArrowDown')
    p.keyboard.press('Enter')
    loc('#cyFollow [name=service]').fill('Local-only-label')
    click('#cyFollow button')
    cmd('review')
    loc('#cyReview textarea').fill('Local-only-label')
    click('#cyReview button')
    cmd('toCase')
    loc('#cyCase textarea').fill('Local-only-label')
    click('#cyCase button')
    cmd('attach')
    expect(loc('#caseBadge')).to_have_text('1')
    p.keyboard.press('Escape')
    expect(loc('#cyDossier')).not_to_be_visible()
    nav('Watchlist')
    expect(loc('#cyResults')).to_contain_text('Local-only-label')
    assert 'Local-only-label' not in json.dumps(export())
    p.reload()
    nav('Overview')
    expect(loc('.cyFocus .cyRecord')).to_contain_text('Local-only-label')
    for section in ['Review queue','Cases']:
        nav(section)
        assert export('private')[identity]['note']=='Local-only-label'
        assert identity in [r['id'] for r in export()['records']]
    nav('Incidents')
    click('#cyResults .cyRecord')
    click('#cyCase button')
    click('#cyAssess .vSelect')
    p.keyboard.press('ArrowDown')
    p.keyboard.press('Enter')
    expect(loc('#cyCompareRecord a')).to_be_visible()
    loc('#cyAssess textarea').fill('Different types of evidence. No established link.')
    click('#cyAssess button')
    expect(loc('.cyAssess')).to_contain_text('No established link')
    cmd('close')
    nav('Exploitation')
    bars=p.locator('.cyDisclosure button:enabled')
    if bars.count():
        day=bars.first.get_attribute('data-value')
        bars.first.click()
        records=export()['records']
        assert records and all(r['date']==day for r in records)
        cmd('reset')
    click('#more')
    click('[data-page=cases]')
    click('#desk [data-item]')
    expect(loc('#cyDossier')).to_be_visible()
    cmd('close')
    print('Filters, evidence links, exact matches, review, case persistence and export scope passed',flush=True)
    for section in ['Incidents','Ransomware','Portugal & Europe','Advisories','Activity','Sources','Watchlist','Reports']:
        nav(section)
        check_size()
        if section=='Incidents':
            cmd('page','1')
            cmd('page','-1')
            click('#cyResults .cyRecord')
            expect(loc('#cyDossier')).to_contain_text('Evidence timeline')
            p.go_back()
            expect(loc('#cyDossier')).not_to_be_visible()
        if section=='Portugal & Europe':
            cmd('pt')
            assert all(r.get('portugal') or r.get('domain','').endswith('.pt') for r in export()['records'])
        if section=='Activity':
            for k in ['records','sources','targets']:
                cmd('metric',k)
                d=sorted(data['network'])[2]
                cmd('day',d)
                expect(loc('#cyN')).to_have_text(f"{data['network'][d][k]:,}")
                p.keyboard.press('ArrowRight')
                expect(loc('#cyN')).to_have_text(f"{data['network'][sorted(data['network'])[3]][k]:,}")
        if section=='Sources':expect(loc('#cyBody')).to_contain_text('SANS')
        if section=='Reports':
            if p.locator('[data-story]').count():
                click('[data-story]')
                click('#recordBack')
                expect(loc('#match')).to_be_visible()
    nav('Overview')
    cmd('day',sorted(data['network'])[0])
    expect(loc('#cyDaily')).to_be_visible()
    nav('Overview')
    p.route(url,lambda r:r.fulfill(status=503))
    click("#refreshNow")
    expect(loc('#cyAlert')).to_contain_text('Connection lost')
    expect(loc('.cyFocus .cyRecord')).to_be_visible()
    p.unroute(url)
    cmd('retry')
    expect(loc('#cyAlert')).not_to_contain_text('Connection lost')
    # Use real retained material, move only the acquisition clock to test expiry.
    import copy
    stale=copy.deepcopy(data)
    for feed in stale['feeds'].values():
        if feed.get('received'):feed['received']='2000-01-01T00:00:00Z'
    p.route(url,lambda r:r.fulfill(json=stale))
    p.reload()
    expect(loc('#cyAlert')).to_contain_text('Stale')
    p.unroute(url)
    p.reload()
    expect(loc('.cyFocus')).to_be_visible()
    expect(loc('#cyAlert')).not_to_contain_text('Stale')
    p.set_viewport_size(dict(width=320,height=800))
    cmd('language')
    expect(loc('.cyBar')).to_contain_text('Cibersegurança')
    click('.cyMobile .vSelect')
    p.keyboard.press('ArrowDown')
    p.keyboard.press('Enter')
    expect(loc('.cyBar')).to_contain_text('Alterações')
    check_size()
    click('.cyRecord')
    expect(loc('#cyDossier')).to_contain_text('Cronologia')
    assert p.evaluate('() => {let d=document.querySelector("#cyDossier");return d.scrollWidth<=d.clientWidth+1}')
    cmd('close')
    click('.brand')
    expect(loc('body')).to_have_attribute('data-view','live')
    p.close()
    assert not errors,errors
    print('Source and chart drilldowns, recovery, navigation, keyboard, mobile and Portuguese passed',flush=True)

