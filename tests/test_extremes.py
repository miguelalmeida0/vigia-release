"""Climate computation invariants and browser recovery. Test transport uses isolated fixtures."""
import json
from datetime import date
import extremes as x
from test_globe import open_globe


def test_daily_quality_and_gap():
    blob=('PO000008535202602TMIN'+'  -50   '+'  120 X '+'-9999   '*29).encode()
    assert x.decode(blob,'PO000008535')=={date(2026,2,1):-5}
    d=date(2024,2,29)
    values={date(y,2,m):10 for y in range(1991,2021) for m in range(1,29)}
    values.update({date(y,3,m):10 for y in range(1991,2021) for m in range(1,20)})
    values.update({d+x.DAY*i:11 for i in range(-2,7) if i!=1})
    values[d+6*x.DAY]=10
    assert [r and r[6] for r in x.series(values,d,d+6*x.DAY)]==[3,None,None,None,3,4,0]
    assert x.series({d:35},d,d)[0][6] is None


def test_archive_recovery_controls(browser,base_url):
    page=open_globe(browser,base_url,hash='#weather',reduced=True,wait=False)
    try:
        page.route('**/api/extremes',lambda r:r.fulfill(status=503))
        page.click('#dailyLink')
        page.wait_for_selector('#xContent [role=alert]')
        rows=[[5,6,9,10,419,30,-i-1] for i in range(367)]
        rows[-1]=None
        page.route('**/api/extremes',lambda r:r.fulfill(json=dict(start='2025-01-01',end='2026-01-02',
            fields=[],version='test',stations=[dict(name='Test',status='received',rows=rows,
            code='POtest',through='2026-01-01',retrieved='2026-01-03',url='https://www.ncei.noaa.gov/'),
            dict(code='SPtest',name='Unavailable',status='unavailable')])))
        page.click('#xContent button')
        page.wait_for_selector('#xRange')
        assert '1 unknown' in page.inner_text('#xStatus')
        page.click('#xPrev')
        page.click('#xNext')
        page.click('#xNew')
        page.click('#xPeak')
        with page.expect_download() as downloaded: page.click('#xExport')
        assert json.loads(downloaded.value.path().read_text())['selected']=='2026-01-01'
        page.set_viewport_size(dict(width=390,height=844))
        page.click('[data-s="1"] button')
        assert page.is_disabled('#xExport')
        assert page.eval_on_selector('#extremes','e=>e.scrollWidth<=e.clientWidth')
        page.click('#xBack')
        page.click('#dailyLink')
        page.click('#xClose')
        page.wait_for_url('**/index.html#weather')
        assert not page.errors
    finally:
        page.context.close()


def test_constrained_search(browser,base_url):
    page=browser.new_page()
    try:
        page.goto(base_url.rsplit('/',1)[0]+'/engine.js')
        page.add_script_tag(url=base_url.rsplit('/',1)[0]+'/engine.js')
        ids=page.evaluate("""async()=>{
          const rows=[{id:'a',kind:'warning',subtitle:'Flood warning'},{id:'b',kind:'warning',subtitle:'Wind'},
                      {id:'c',kind:'quake',status:'M 4.8'},{id:'d',kind:'quake',status:'M 5.0'}]
          const requests=[]
          window.fetch=async(url,args)=>{
            if(url.endsWith('/search'))requests.push(JSON.parse(args.body).active)
            return new Response(JSON.stringify({records:rows}))
          }
          await VigiaEngine.push(rows)
          for(const q of ['floods in Italy','earthquakes above magnitude 5','earthquakes M5+','earthquakes below 5'])await VigiaEngine.ask(q)
          return requests
        }""")
        assert ids==[['a'],[],['d'],['c']]
    finally: page.close()
