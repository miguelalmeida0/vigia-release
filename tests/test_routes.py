from datetime import datetime,timezone
from playwright.sync_api import expect
import pytest

def app(browser,base_url,route='cyber',width=1400):
 p=browser.new_page(viewport=dict(width=width,height=830),reduced_motion="reduce")
 now=datetime.now(timezone.utc).isoformat()
 def provider(r):
  if r.request.url.endswith('/record'):
   items=''.join(f'<item><title>Regional hospital network reports data breach {i}</title><link>https://therecord.media/item{i}</link><pubDate>{now}</pubDate><description>Evidence number {i}</description></item>' for i in [1,2])
   return r.fulfill(json={'body':'<rss><channel>'+items+'</channel></rss>','at':now})
  r.fulfill(status=503)
 p.route('**/api/**',provider)
 p.set_default_timeout(2500)
 p.goto(base_url+'#'+route)
 p.wait_for_selector('#app[data-ready="1"]')
 return p

@pytest.mark.parametrize('width',[1440,390])
def test_reports_exit(browser,base_url,width):
 p=app(browser,base_url,width=width)
 p.locator('#match').fill('network')
 p.locator('[data-story]').last.click()
 p.locator('#recordBack').click()
 expect(p.locator('#recordBack')).to_have_count(0,timeout=500)
 expect(p.locator('#match')).to_have_value('network')
 expect(p.locator('[data-story]').last).to_be_focused()
 p.locator('.brand').click()
 expect(p.locator('body')).to_have_attribute('data-view','live',timeout=500)
 p.close()

def test_home_nested_and_history(browser,base_url):
 p=app(browser,base_url,'live')
 p.locator('#moreNav').click()
 p.locator('#cyber').click()
 p.locator('[data-story]').last.click()
 p.locator('.inspectLab').click()
 expect(p.locator('#lab')).to_be_visible()
 p.go_back()
 expect(p.locator('#lab')).to_be_hidden(timeout=800)
 expect(p.locator('#recordBack')).to_be_visible()
 p.go_back()
 expect(p.locator('#recordBack')).to_have_count(0,timeout=600)
 p.go_back()
 expect(p.locator('body')).to_have_attribute('data-view','live')
 p.close()

def test_evidence_pair(browser,base_url):
 p=app(browser,base_url)
 p.locator('[data-story]').first.click()
 p.locator('.inspectLab').click()
 p.locator('[data-pair]').first.click()
 p.locator('#savePair').click()
 p.locator('#leaveLab').click()
 expect(p.locator('body')).to_have_attribute('data-view','live')
 expect(p.locator('#caseBadge')).to_have_text('2')
 p.close()

def test_access_and_compare(browser,base_url):
 p=app(browser,base_url,'terrain')
 expect(p.locator('#accessStatus')).to_contain_text('unavailable',timeout=3500)
 p.locator('[data-tab=compare]').click()
 expect(p.locator('#swapView')).to_be_visible(timeout=500)
 p.locator('#leaveLab').click()
 expect(p.locator('#lab')).to_be_hidden()
 p.close()

@pytest.mark.parametrize('width',[390,1360])
def test_access_layers(browser,base_url,width):
 p=browser.new_page(viewport=dict(width=width,height=840),reduced_motion="reduce")
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 def provider(r):
  url=r.request.url
  if '/roads/' in url:
   items=[dict(id='way/1',road='primary',line=[[-7.8,40.34],[-7.3,40.34]],name='Test road')]
  elif '/hospitals/' in url:
   items=[dict(id='node/2',lon=-7.55,lat=40.35,name='Test hospital',emergency='unknown')]
  else:return r.fulfill(status=503)
  r.fulfill(json={'items':items,'at':datetime.now(timezone.utc).isoformat()})
 p.route('**/api/**',provider)
 p.goto(base_url+'#terrain')
 expect(p.locator('#accessStatus')).to_contain_text('1.1 km')
 p.locator('#emergency').check()
 expect(p.locator('#accessStatus')).not_to_contain_text('Test hospital')
 p.locator('[data-asset]').click()
 expect(p.locator('.selectionNote')).to_contain_text('Test road')
 with p.expect_download() as save:p.locator('#briefAccess').click()
 assert 'Test road' in save.value.path().read_text()
 p.locator('[data-tab=connections]').click()
 expect(p.locator('#nodeInfo')).to_contain_text('Serra da Estrela')
 expect(p.locator('#localMap canvas')).to_be_visible()
 assert p.locator('#localMap canvas').evaluate('e=>e.clientHeight===e.parentElement.clientHeight && e.clientWidth===e.parentElement.clientWidth')
 assert p.evaluate("document.querySelector('#lab').scrollWidth<=innerWidth")
 assert not errors
 p.close()

def test_exit_then_back_does_not_repeat_page(browser,base_url):
 p=app(browser,base_url,'live')
 p.locator('#moreNav').click()
 p.locator('#cyber').click()
 p.locator('[data-story]').last.click()
 p.locator('.inspectLab').click()
 p.locator('[data-tab=compare]').click()
 p.locator('#closeLab').click()
 expect(p.locator('#recordBack')).to_be_visible()
 p.locator('#recordBack').click()
 expect(p.locator('#recordBack')).to_have_count(0)
 p.go_back()
 expect(p.locator('body')).to_have_attribute('data-view','live',timeout=700)
 p.close()
