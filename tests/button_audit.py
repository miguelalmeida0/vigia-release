"""Optional pytest plug-in. Run PYTHONPATH=tests python -m pytest -p button_audit ..."""
from pathlib import Path
import os,json,re
from playwright.sync_api import Page
out=Path(os.environ.get("VIGIA_AUDIT","button-audit.json"))
original=Page.goto
clicks=set()
errors=[]
def goto(self,*args,**kwargs):
    if not getattr(self,'_audited',False):
        self._audited=True
        self.add_init_script("""document.addEventListener('click',e=>{
          const b=e.target.closest?.('button,[role=button],summary,[role=combobox],[role=option]');
          if(!b)return;
          const key=b.id?'#'+b.id:b.dataset.field?'field:'+b.dataset.field:
            [...b.attributes].find(a=>a.name.startsWith('data-'))?.name||
            (b.classList[0]?'.'+b.classList[0]:b.getAttribute('aria-label')||b.tagName+':'+b.innerText.slice(0,40));
          console.debug('VIGIA_CLICK '+key)
          if(b.id)for(const attr of b.attributes)if(attr.name.startsWith('data-'))console.debug('VIGIA_CLICK '+attr.name)
        },true)""")
        self.on('console',lambda msg: clicks.add(msg.text[12:]) if msg.text.startswith('VIGIA_CLICK ') else None)
        self.on('pageerror',lambda e: errors.append(str(e)))
    return original(self,*args,**kwargs)
def pytest_configure(config):
    Page.goto=goto
def pytest_runtest_teardown(item):
    out.write_text(json.dumps(dict(clicked=sorted(clicks),errors=errors),indent=2))
