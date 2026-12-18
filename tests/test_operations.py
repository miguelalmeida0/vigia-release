from datetime import datetime,timezone,timedelta
from playwright.sync_api import expect
import json

def test_missing_current_hour(browser,base_url):
 p=browser.new_page(viewport=dict(width=1480,height=800))
 now=datetime.now(timezone.utc)
 def stamp(n):return (now-timedelta(hours=n)).strftime('%Y-%m-%dT%H:00')
 def data(r):
  if r.request.url.endswith('/stations'):v=dict(type='FeatureCollection',features=[dict(geometry=dict(type='Point',coordinates=[-8,39.6]),properties=dict(localEstacao='Station',idEstacao=1,temperatura=15,time=stamp(1)))])
  elif r.request.url.endswith('/history'):v={stamp(h):{'1':{'temperatura':15-h,'intensidadeVentoKM':h}} for h in range(1,24)}
  else:return r.fulfill(status=503)
  r.fulfill(json={'body':json.dumps(v),'at':now.isoformat()})
 p.route('**/api/**',data)
 p.goto(base_url+'#compare')
 expect(p.locator('#late')).to_have_value('22',timeout=3000)
 expect(p.locator('[data-delta]')).to_contain_text('+6.0')
 p.locator('#late').press('End')
 expect(p.locator('#twins div').last).to_contain_text('No station readings')
 p.locator('#latestPair').click()
 expect(p.locator('#late')).to_have_value('22')
 p.get_by_role('combobox',name='Station measurement').click()
 expect(p.get_by_role('listbox')).to_be_visible()
 p.keyboard.press('ArrowDown');p.keyboard.press('Enter')
 expect(p.locator('#variable')).to_have_value('wind')
 p.get_by_role('combobox',name='Station measurement').click()
 p.keyboard.press('Escape')
 expect(p.locator('#lab')).to_be_visible()
 expect(p.locator('#closeLab')).to_contain_text('Monitor')
 p.close()

def test_planning_scenario(browser,base_url):
 p=browser.new_page(viewport=dict(width=1400,height=850))
 now=datetime.now(timezone.utc).isoformat()
 def provider(r):
  url=r.request.url
  if '/hospitals/' in url:return r.fulfill(json=dict(at=now,items=[dict(name='Test hospital',id='node/3',lat=40.34,lon=-7.55,emergency='yes')]))
  if '/population/' in url:return r.fulfill(json={'counts':{'25':12540}})
  if '/journey/' in url:return r.fulfill(json=dict(km=3,minutes=9,snap=2,refs=['N 1'],line=[[-7.55,40.33],[-7.55,40.34]]))
  if '/traffic' in url:return r.fulfill(json=dict(at=now,layers=3,items=[]))
  r.fulfill(status=503)
 p.route('**/api/**',provider)
 p.goto(base_url+'#terrain')
 expect(p.locator('.opsStats')).to_contain_text('12,540')
 p.locator('[data-ops=care]').click()
 expect(p.locator('#routePlan svg')).to_be_visible()
 # The provider fixture fails all map requests. Keep the route visible and disclose the outage.
 expect(p.locator('#routePlan .mapBase canvas')).to_be_visible()
 expect(p.locator('#routePlan .mapBase')).to_have_attribute('data-state','failed')
 expect(p.locator('#routePlan .tileFail')).to_have_text('Map tiles incomplete')
 expect(p.locator('#routePlan svg')).to_be_visible()
 expect(p.get_by_text('Open directions',exact=False)).to_be_visible()
 p.locator('#impact summary').first.click()
 p.get_by_label('Patients they can accept now').fill('12')
 p.get_by_label('Who confirmed it?').fill('Simulation only')
 p.locator('[data-bed] button').click()
 p.locator('[data-ops=routes]').click()
 p.locator('#testAccess').click()
 expect(p.locator('[data-path]')).to_contain_text('12 reported')
 p.locator('#demand').fill('20')
 expect(p.locator('#balance')).to_contain_text('8 unallocated')
 p.locator('[data-field=outage]').click()
 p.get_by_role('option',name='N 1').click()
 expect(p.locator('#balance')).to_contain_text('20 unallocated')
 with p.expect_download() as save:p.locator('#opsExport').click()
 assert json.loads(save.value.path().read_text())['scenario']['lostPlaces']==12
 p.close()

def test_filters_and_population():
 from operations import exposure,notices
 rows=[dict(attributes=dict(estado='ativo',datainicio=1,datafim=end,commentsummary=text,description='Test',tipo='Work',latitude=40,longitude=-8)) for end,text in [(10,'Corte total'),(30,'Corte total'),(30,'Corte da via direita')]]
 assert [v['closure'] for v in notices(rows,20)]==[True,False]
 areas=exposure(38.72,-9.14)['counts']
 assert 250000<areas[5]<500000 and areas[5]<areas[10]<areas[25]<areas[50]
