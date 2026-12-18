(() => {
  const dialog=document.createElement('dialog');
  dialog.id='command';
  dialog.setAttribute('aria-label','Operations');
  document.body.append(dialog);
  const $=s=>dialog.querySelector(s), $$=s=>[...dialog.querySelectorAll(s)];
  const esc=s=>String(s??'').replace(/[<>&"']/g,t=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[t]));
  const iso=n=>new Date(n).toISOString(), utc=n=>iso(n).slice(11,16)+' UTC';
  const nfmt=n=>n==null?'—':Math.round(n).toLocaleString('en-GB');
  const keys=['A','B','C','D'], colors=['#68e1fc','#bfa1ff','#ffbf70','#62e1ac'];
  const times=[0,30,60,180], services=['Emergency','Trauma','Intensive care','Paediatrics','Maternity'];
  const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,'0')).join('');
  const store='vigia.ops.2';
  let reference=window.vigiaReference || null,area,dataset,engine,log=[],actor='Desk '+random().slice(0,4).toUpperCase(),room='',offset=0;
  let plan,page='Decision',horizon=30,selected=0,zoom=0,showCells=false,pick=false,busy=false,online=true,cycle=0,token=0,readAt=0,play,source=null,attach=false,detail='',locale='EN',layerMode=false;
  const now=()=>Date.now()+offset;
  const btn=(a,t,cls='')=>'<button type="button" class="'+cls+'" data-op="'+esc(a)+'">'+t+'</button>';
  const opt=(id,label,arr,v)=>'<label>'+label+'<select aria-label="'+label+'" name="'+id+'" id="op-'+id+'">'+arr.map((x,i)=>'<option value="'+esc(x)+'" '+(x===v?'selected':'')+'>'+esc(x)+'</option>').join('')+'</select></label>';
  const field=(id,label,v='',type='text',extra='')=>'<label>'+label+'<input autocomplete="off" name="'+id+'" type="'+type+'" value="'+esc(v)+'" required '+extra+'></label>';
  const form=(k,h,label)=>'<form data-act="'+k+'">'+h+'<button class="primary">'+label+'</button></form>';
  const tab=(v,active,cmd='page')=>btn(cmd+':'+v,esc(v),v===active?'on':'');
  function msg(s){const e=$('.opMessage');if(!e)return;e.textContent=s;e.hidden=false;clearTimeout(msg.t);msg.t=setTimeout(()=>e.hidden=true,5500)}
  function remember(){
    try{localStorage.setItem(store,JSON.stringify({actor,room,log:room?[]:log}))}catch{msg('Storage full. Export before closing.')}
  }
  function base(a){
    if(!a.pin){
      let best=-1;
      for(const p of a.routes[0].line){
        const d=Math.hypot((p[0]-a.origin[0])*70,(p[1]-a.origin[1])*111);
        if(d>4||d<.15)continue;
        const score=a.routes.filter(r=>r.line.some(v=>Math.abs(p[0]-v[0])<.0005&&Math.abs(p[1]-v[1])<.0004)).length+d/10;
        if(score>best){best=score;a.pin=p}
      }
      a.pin||=a.origin;a.label='Route checkpoint';
    }
    return {pin:a.pin,label:a.label,radius:1.5,growth:.75,close:!a.coverage,delay:30,demand:12,limit:45,service:services[0]}
  }
  function backup(){
    if(!log.length)return;
    localStorage.setItem(store+'.previous',JSON.stringify({room,log:room?[]:log}))
  }
  function fresh(a,inputs){
    backup();
    room='';offset=0;log=[{kind:'open',actor,area:a,plan:inputs||base(a),rev:1,at:now(),id:random()}];
    remember()
  }
  async function exchange(key,version,event){
    const res=await fetch('/api/room',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({room:key,version,event}),signal:AbortSignal.timeout(9000)});
    const d=await res.json();
    if(!res.ok&&res.status!==409)throw Error(d.error||'Room unavailable');
    return {...d,conflict:res.status===409}
  }
  async function commit(e){
    if(busy)return false;
    busy=true;
    const k=room,v=log.length;
    try{
      e.actor=actor;
      if(k){
        const d=await exchange(k,v,e);
        if(k!==room||log.length!==v)return false;
        offset=d.clock-Date.now();readAt=Date.now();online=true;
        log.push(...d.events);
        if(d.conflict){render();msg('Another operator updated this case. Review changes and resubmit.');return false}
      }else log.push({...e,rev:v+1,at:now(),id:random()});
      remember();detail='';render();return true
    }catch{online=false;msg('Save failed. Check the connection and resubmit.');return false}
    finally{busy=false}
  }
  async function poll(){
    if(!dialog.open||document.querySelector('#locations[open]')||!room||busy||document.hidden||!engine)return;
    const k=room,v=log.length;
    try{
      const d=await exchange(k,v);
      if(k!==room||log.length!==v||busy)return;
      readAt=Date.now();online=true;offset=d.clock-Date.now();
      if(d.events.length){
        if(editing()){msg('Case updated. Finish editing to reconcile.');return}
        log.push(...d.events);render()
      }
    }catch{online=false}
  }
  function editing(){return !!dialog.querySelector('form:focus-within,.vOptions,form[data-edited]')}
  function scene(){
    dialog.innerHTML='<div class="opHead">'+btn('exit','‹ &nbsp; Vigia','opBrand')+'<span class="opDivider"></span><b>Operations</b>'+btn('locations','Change area')+'<span class="opCase"></span><div class="opRight"><small class="sync"></small>'+btn('share','Team access')+btn('export','Export ↓')+btn('exit','×','opX')+'</div></div><div class="opLayout"><div class="opStage"><div class="opPocket"></div><div class="opMap"><div class="opBase"></div><svg class="opPlot" role="img" aria-label="Modelled hospital routes and population exposure"></svg><div class="opMapTools"></div><div class="opMapTitle"></div><div class="opAttribution"></div></div><div class="opTimeline"></div></div><section class="opRail"><nav></nav><div class="opBody"></div></section></div><div class="opMessage" role="status" hidden></div>';
    $('.opX').setAttribute('aria-label','Close operations');
    $('.opRail nav').innerHTML=['Decision','Care','Team','Exchange','Drill'].map(x=>tab(x,page)).join('');
    observer.disconnect();observer.observe($('.opMap'))
  }
  function skeleton(){
    dialog.innerHTML='<div class="opHead">'+btn('exit','‹ &nbsp; Vigia')+'<b>Operations</b></div><div class="opLayout" aria-busy="true"><div class="opShimmer"></div><div class="opLoad">'+('<div class="opShimmer"></div>'.repeat(6))+'</div></div>'
  }
  async function json(path,ms=12000){
    const r=await fetch(path,{signal:AbortSignal.timeout(ms)});if(!r.ok)throw Error('Unavailable');return r.json()
  }
  async function load(atMinute){
    const id=++token;
    selected=0;zoom=0;pick=false;layerMode=false;engine=null;skeleton();
    area=log[0].area;
    if(times.includes(atMinute))horizon=atMinute;
    else if(area.coverage||!area.reference)horizon=0;
    if(area.reference)dataset=reference;
    else{
      const point=area.origin.slice().reverse().map(v=>v.toFixed(4)).join(',');
      dataset={cells:await json('/api/ops/cells/'+point).catch(()=>[])};
      if(id!==token)return;
      dataset.waiting=true;
      const data=dataset;
      json('/api/ops/surface/'+point,62000).catch(()=>({})).then(d=>{
        if(id!==token)return;
        Object.assign(data,d,{waiting:false});
        engine=incidentModel(area,data);
        if(!editing())render();else msg('Network check complete. Reopen Decision to update.')
      })
    }
    if(id!==token)return;
    engine=incidentModel(area,dataset);scene();render()
  }
  async function open(options={}){
    stop();dialog.showModal();skeleton();page='Decision';horizon=30;source=options.report;attach=!!options.attach;detail='';
    try{
      reference||=await json('rhine.json');
      if(!log.length){
        const saved=JSON.parse(localStorage.getItem(store)||'{}');
        actor=saved.actor||actor;
        if(saved.room){
          try{await join(saved.room);if(!options.area&&!attach&&!source&&!options.drill)return}catch{throw Error('Shared case unavailable')}
        }
        log=saved.log||[];
        if(!log.length)fresh(reference.case);
      }
      if(options.area){detail='transfer';open.pending=options.area}
      if(source||attach)page='Exchange';if(options.drill)page='Drill';
      await load();
      if(options.area)render()
    }catch{
      dialog.innerHTML='<div class="opHead">'+btn('exit','‹ Vigia')+'<b>Case unavailable · check connection</b>'+btn('retry','Retry')+btn('local','Open local exercise')+'</div>'
    }
  }
  async function join(key){
    const d=await exchange(key,0);
    if(!d.events[0]?.area?.routes?.length)throw Error('Invalid shared case');
    if(key!==room)backup();
    offset=d.clock-Date.now();readAt=Date.now();room=key;log=d.events;online=true;detail='';page='Team';remember();await load()
  }
  function stop(){clearInterval(play);play=null}
  dialog.onclose=()=>{stop();token++;observer.disconnect();if(location.hash==='#operations')history.replaceState(null,'','#live')};
  dialog.addEventListener('keydown',e=>e.stopPropagation());
  const observer=new ResizeObserver(()=>{if(dialog.open&&engine&&$('.opPlot'))map()});
  window.VigiaOps={open,review:async candidate=>{
    if(!dialog.open)return open({area:candidate});
    if(busy){msg('Wait for the current case to finish saving.');return}
    stop();open.pending=candidate;detail='transfer';page='Decision';render()
  }};
  const mark=(r)=>'<i class="opLetter" style="--ch:'+colors[r.i]+'">'+keys[r.i]+'</i>';
  let localNames=false;
  const pretty=r=>localNames?r.h.name:VigiaNames.name(r.h);
  const localButton=()=>'<button class="opNames" data-op="names" aria-pressed="'+localNames+'" title="Switch map and site labels">'+(localNames?'English names':'Local names')+'</button>';
  function identity(h){
    const value=VigiaNames.resolve(h);
    const address=localNames?h.address:VigiaNames.address(h.address,h.country||h.countryKey);
    return '<p>'+esc(h.authority||'OpenStreetMap')+' · '+esc(h.edition||'Directory')+'<br>'+esc(address||'Entrance unverified')+'</p>'+
      (value.text!==value.raw||address!==h.address&&h.address?'<details class="opSource"><summary>'+esc(value.method)+' · '+(localNames?'View English':'View original')+'</summary><bdi>'+esc(localNames?value.text:value.raw)+'</bdi><br><bdi>'+esc(localNames?VigiaNames.address(h.address,h.country):h.address)+'</bdi></details>':'')
  }
  const baseline=()=>area.coverage&&!plan.simulation&&!plan.close;
  const model=(clock=now())=>engine.project(plan,log,clock,horizon);
  const title=t=>'<h3>'+esc(t)+'</h3>';
  function map(result){
    if(!engine||!plan||!$('.opPlot'))return;
    result||=model();
    const pane=$('.opMap'),w=pane.clientWidth,h=pane.clientHeight;
    if(!w||!h)return;
    const world=([lon,lat])=>[(lon+180)/360,.5-Math.asinh(Math.tan(lat*Math.PI/180))/(2*Math.PI)];
    const all=[...area.routes.flatMap(r=>r.line),plan.pin,area.origin].map(world);
    const xs=all.map(p=>p[0]),ys=all.map(p=>p[1]);
    const xmin=Math.min(...xs),xmax=Math.max(...xs),ymin=Math.min(...ys),ymax=Math.max(...ys);
    const fit=Math.min((w-105)/Math.max(xmax-xmin,.00014),(h-175)/Math.max(ymax-ymin,.00012));
    const span=Math.max(2**16,Math.min(2**25,fit*2**zoom));
    const z=Math.max(5,Math.min(17,Math.round(Math.log2(span/256))));
    const [cx,cy]=zoom>0?world(plan.pin):[(xmin+xmax)/2,(ymin+ymax)/2];
    const left=span*cx-w/2,top=span*cy-h/2-24;
    const xy=p=>{const [x,y]=world(p);return [x*span-left,y*span-top]};
    const size=span/2**z,km=span/(40075*Math.cos(plan.pin[1]*Math.PI/180));
    const bg=$('.opBase');
    const sig=[w,h,left,top,z,localNames,plan.pin].join('/');
    if(bg.dataset.sig!==sig){
      bg.dataset.sig=sig;
      VigiaStreets.draw(bg,{width:w,height:h,left,top,span,local:localNames,
        avoid:[[...xy(area.origin),40,23],[...xy(plan.pin),81,32],...area.routes.map(r=>[...xy(r.line.at(-1)),16,16])],
        done:state=>{if(state!=='ready'&&dialog.open)map()}
      });
    }
    const plot=$('.opPlot');plot.setAttribute('viewBox','0 0 '+w+' '+h);
    plot.onclick=e=>{
      if(!pick||busy)return;
      e.stopPropagation();const box=plot.getBoundingClientRect();
      const p=[(e.clientX-box.left+left)*360/span-180,Math.atan(Math.sinh(Math.PI*(1-2*(e.clientY-box.top+top)/span)))*180/Math.PI].map(x=>+x.toFixed(5));
      pick=false;commit({kind:'plan',plan:{...plan,pin:p,label:'Selected checkpoint'}})
    };
    const [x,y]=xy(plan.pin);
    const line=r=>r.line.map(p=>xy(p).map(v=>v.toFixed(1)).join(',')).join(' ');
    const radius=km*result.radius;
    let svg='<defs><radialGradient id="plume"><stop stop-color="#ff9958" stop-opacity=".45"/><stop offset="1" stop-color="#ff7751" stop-opacity=".09"/></radialGradient></defs>';
    if((layerMode||bg.dataset.failed)&&dataset.ways)svg+='<path stroke="#bad9ec" opacity=".34" fill="none" d="'+dataset.ways.map(([,a])=>'M'+a.map(i=>xy(dataset.vertices[i]).map(Math.round).join(',')).join('L')).join('')+'"/>';
    if(!baseline()&&showCells)for(const {hit,lost,p} of result.population){
      if(!p[2])continue;
      const [a,b]=xy(p);if(a < -km||b < -km||a>w+km||b>h+km)continue;
      const corners=VigiaCoverage.footprint(p).map(v=>xy(v).map(c=>c.toFixed(1)).join(','));
      const label=lost?' · No remaining route to any selected site in this scenario':hit?' · Inside the modelled area':' · Outside the modelled area';
      const opacity=lost ? .66 : hit ? .31 : Math.min(.17,.03+Math.sqrt(p[2])/1100);
      svg+='<path d="M'+corners.join('L')+'Z" fill="'+(lost?'#ff5362':hit?'#ffb762':'#91b5cd')+'" opacity="'+opacity+'"><title>'+nfmt(p[2])+' residents'+label+'</title></path>';

    }
    if(!baseline())svg+='<circle cx="'+x+'" cy="'+y+'" r="'+radius+'" fill="url(#plume)" stroke="#ff9e65" stroke-width="1.5"/>';
    const sorted=result.routes.slice().sort((a,b)=>(a.i===selected)-(b.i===selected));
    for(const r of sorted){
      const points=line(r),c=colors[r.i],chosen=selected===r.i;
      svg+='<g data-op="route:'+r.i+'" style="cursor:pointer" fill="none" stroke-linejoin="round" stroke-linecap="round"><polyline points="'+points+'" stroke="#071019" stroke-width="'+(chosen?9:6)+'"/><polyline points="'+points+'" stroke="'+c+'" stroke-width="'+(chosen?5:3)+'" '+(r.blocked?'stroke-dasharray="8 6"':'')+'/>'+(chosen&&!r.blocked?'<polyline class="opFlow" points="'+points+'" stroke="white" stroke-width="2" stroke-dasharray="3 28"/>':'')+'</g>'
    }
    const point=(p,c,t,cmd)=>{const [a,b]=xy(p);return '<g transform="translate('+a+' '+b+')" '+(cmd?'data-op="'+cmd+'" style="cursor:pointer"':'')+'><circle r="14" fill="#071119" stroke="'+c+'" stroke-width="2"/><text text-anchor="middle" y="5" fill="'+c+'" font-size="14" font-weight="700">'+t+'</text></g>'};
    const [ox,oy]=xy(area.origin);
    const sites=[];
    for(const r of sorted){
      const [a,b]=xy(r.line.at(-1)),hot=r.i===selected,c=colors[r.i];
      const text=!baseline()&&r.blocked?'Blocked':r.minutes+' min';
      const width=hot?100:30;
      let u=Math.max(18,Math.min(w-width+12,a)),v=b;
      if(a<0||b<0||a>w||b>h)continue;
      for(const dy of [0,-35,35,-70,70]){
        const py=b+dy;
        const clearance=(cx,cy)=>Math.hypot(cx-Math.min(u+width-30,Math.max(u,cx)),py-cy);
        if(py<18||py>h-24||sites.some(s=>u+width-14>s.left&&u-14<s.right&&Math.abs(py-s.y)<33)||
          clearance(ox,oy)<27||(!baseline()&&clearance(x,y)<33))continue;
        v=py;break;
      }
      sites.push({left:u-14,right:u+width-14,y:v});
      svg+='<g data-op="route:'+r.i+'" style="cursor:pointer"><title>'+keys[r.i]+' · '+esc(pretty(r))+' · '+text+'</title>'+
        (v!==b||u!==a?'<path stroke="'+c+'" stroke-width="1.5" d="M'+a+' '+b+'L'+u+' '+v+'"/>':'')+
        '<rect x="'+(u-14)+'" y="'+(v-14)+'" width="'+width+'" height="28" rx="14" fill="#0b1620" stroke="'+c+'" stroke-width="2"/>'+
        (hot?'<circle cx="'+u+'" cy="'+v+'" r="13" fill="'+c+'"/><text x="'+(u+46)+'" y="'+(v+4)+'" text-anchor="middle" fill="#eef5fb" font-size="12" font-weight="600">'+text+'</text>':'')+
        '<text x="'+(u+(hot?0:1))+'" y="'+(v+4.5)+'" text-anchor="middle" fill="'+(hot?'#08111a':c)+'" font-size="13" font-weight="700">'+keys[r.i]+'</text></g>';
    }
    if(!baseline()){
      const near=Math.hypot(x-ox,y-oy)<24;
      svg+='<g pointer-events="none"><title>'+checkpoint()+'</title><circle class="opPing" cx="'+x+'" cy="'+y+'" r="22" stroke="#ffa464" fill="none"/>'+
        (near?'<circle cx="'+x+'" cy="'+y+'" r="14" fill="none" stroke="#ffb16b" stroke-width="3"/>':point(plan.pin,'#ffb16b',result.cut?'×':'◎'))+'</g>';
    }
    svg+='<path d="M'+ox+' '+(oy-8)+'l8 8-8 8-8-8Z" stroke="#101822" fill="white" stroke-width="2.5"><title>Route start</title></path>';
    plot.innerHTML=svg;
    plot.setAttribute('aria-label','Estimated routes from the start point. '+result.routes.map(v=>keys[v.i]+' to '+pretty(v)+', '+(v.blocked?'blocked by simulated closure':v.minutes+' minutes')).join('. '));
    $('.opMapTools').innerHTML=btn('plus','+','square')+btn('minus','−','square')+btn('fit',icon('expand'),'square')+(baseline()?'':btn('pick',pick?'Cancel':'Move point',pick?'on':''));
    ['Zoom in','Zoom out','Fit all routes'].forEach((label,i)=>{
      const el=$$('.opMapTools button')[i];el.title=label;el.setAttribute('aria-label',label);
    });
    const site=area.reference&&plan.label!=='Selected checkpoint'?checkpoint():relativePoint();
    const situation=!plan.close?'No simulated closure':'Assumed road closure '+closureTime()+' · '+site;
    const growth=plan.growth?' · Grows '+fmtKm(plan.growth)+' per hour':' · Fixed radius';
    $('.opMapTitle').innerHTML='<small>'+(baseline()?'ROUTE COMPARISON':'NO LIVE INCIDENT LINKED')+'</small><h2>'+esc(localNames?area.title:VigiaNames.roman(area.title,area.countryCode))+'</h2>'+
      '<span>'+(baseline()?'Road model · No simulated closure':situation)+'</span>'+
      (baseline()?'':'<span class="opAreaSize">Study area · '+fmtKm(result.radius)+' radius'+growth+'</span>');
    const layer=(k,label,on)=>'<button data-op="'+k+'" type="button" aria-pressed="'+on+'" class="'+(on?'on':'')+'">'+label+'</button>';
    const dataKey='<span><i class="opStartMark"></i>Start</span>'+
      (baseline()?'':'<span><i class="opPointMark"></i>Checkpoint</span><span><i class="opAreaMark"></i>Study area</span>'+
      (showCells&&result.isolated?'<span><i class="opCutMark"></i>Cut off</span>':'')+
      (result.blocked?'<span><i class="opBlockMark"></i>Blocked route</span>':''));
    $('.opAttribution').innerHTML='<div class="opLegend">'+dataKey+'</div><div class="opMapBottom">'+
      (!baseline()?layer('cells','Residents',showCells):'')+(dataset.ways?layer('network','Roads',layerMode):'')+
      '<small>'+(bg.dataset.failed?'Incomplete map · ':'')+'OpenFreeMap · © OpenStreetMap · OSRM · GHSL 2025</small></div>';
    if(pick) $('.opAttribution').insertAdjacentHTML('afterbegin','<strong role="status">Select a new centre for the affected area and checkpoint</strong>');
    plot.style.cursor=pick?'crosshair':'default'
  }
  const serviceTitle=()=>({
    Emergency:'emergency care',Trauma:'trauma care','Intensive care':'intensive care',
    Paediatrics:'paediatric care',Maternity:'maternity care'
  })[plan.service];
  const people=n=>nfmt(n)+(n===1?' person':' people');
  const residents=n=>nfmt(n)+(n===1?' resident':' residents');
  const places=n=>nfmt(n)+(n===1?' place':' places');
  const question=()=>'Can '+people(plan.demand)+' get '+serviceTitle()+'?';
  const when=t=>t?t+' min after start':'At the start';
  const fmtKm=n=>Number(n.toFixed(2))+' km';
  const checkpoint=()=>esc(localNames?plan.label:VigiaNames.address(plan.label,area.countryCode));
  function relativePoint(){
    const m=Math.round(1000*engine.dist(plan.pin,area.origin));
    if(m<5)return 'At the start point';
    const dy=plan.pin[1]-area.origin[1],dx=(plan.pin[0]-area.origin[0])*Math.cos(area.origin[1]*Math.PI/180);
    const bearing=Math.round(Math.atan2(dx,dy)*4/Math.PI);
    return (m<1000?m+' m':fmtKm(m/1000))+' '+['N','NE','E','SE','S','SW','W','NW'][(bearing+8)%8]+' of start';
  }
  // An imported alert or article is evidence for review. It cannot change a planning input.
  function context(){
    return {purpose:baseline()?'route comparison':'hypothetical care access',incident:null,
      service:plan.service,assumedPatients:baseline()?null:plan.demand,
      assumedClosure:!baseline()&&plan.close?{minutesFromStart:plan.delay,latitude:plan.pin[1],longitude:plan.pin[0]}:null,
      evidencePolicy:'No incident drives this model. Attachments are independent of the planning assumptions.'};
  }
  function briefContext(locale){
    const labels={
      EN:['Planning only. No live incident is linked. The group size and study area are assumptions.','Assumed road closure','No closure assumed'],
      PT:['Apenas para planeamento. Não há incidente real associado. A dimensão do grupo e a área de estudo são hipóteses.','Encerramento de via hipotético','Sem encerramento previsto no cenário'],
      FR:['Planification uniquement. Aucun incident réel associé. L’effectif et la zone étudiée sont hypothétiques.','Fermeture de route hypothétique','Aucune fermeture envisagée'],
      DE:['Nur zur Planung. Kein realer Vorfall verknüpft. Gruppengröße und Untersuchungsgebiet sind Annahmen.','Angenommene Straßensperrung','Keine Sperrung angenommen'],
      IT:['Solo pianificazione. Nessun evento reale collegato. Il numero di persone e l’area di studio sono ipotesi.','Chiusura stradale ipotetica','Nessuna chiusura ipotizzata'],
      ES:['Solo para planificación. No hay un incidente real vinculado. El tamaño del grupo y el área de estudio son supuestos.','Cierre de carretera hipotético','Sin cierre previsto en el escenario']
    }[locale];
    return [labels[0],plan.close?labels[1]+' · T+'+plan.delay+' min · '+plan.pin[1].toFixed(5)+', '+plan.pin[0].toFixed(5):labels[2]];
  }
  const closureTime=()=>plan.delay?'after '+plan.delay+' min':'at the start';
  const arrows={
    next:'M4 10h12m-5-5 5 5-5 5',help:'M7.5 7.3A2.55 2.55 0 1 1 11 9.6c-1 .4-1 1.1-1 2M10 14v.1M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
    edit:'m4 12 9-9 4 4-9 9-5 1Z M11 5l4 4',play:'M6 4l10 6-10 6Z',pause:'M7 4v12m6-12v12',
    back:'M16 10H4m5 5-5-5 5-5',alert:'M10 3 2 17h16L10 3Zm0 5v4m0 2v.1',
    tick:'M3 10l5 5 9-10',pin:'M16 8c0 4-6 10-6 10S4 12 4 8a6 6 0 1 1 12 0ZM12 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
    route:'M4 15h8a2.5 2.5 0 1 0 0-5H8a2.5 2.5 0 1 1 0-5h8m-3-3 3 3-3 3',
    expand:'M8 4H4v4m8-4h4v4M4 12v4h4m4 0h4v-4',down:'M10 4v12m-5-5 5 5 5-5'
  };
  const icon=k=>'<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+arrows[k]+'"/></svg>';
  function siteStatus(v){
    if(v.blocked)return 'Blocked by closure';
    if(v.down)return 'Service suspended';
    if(v.pending)return 'Recheck service';
    if(v.snap>300)return 'Route ends too far away';
    if(v.minutes>plan.limit)return 'Over drive limit';
    if(!v.valid)return v.accept?'Reconfirm intake':'Capacity unknown';
    return v.places?places(v.places)+' reported':'Site reported no places';
  }
  function accessProblem(r){
    if(r.exposed==null)return r.radius+engine.dist(plan.pin,area.origin)>10?
      'The circle extends beyond the 10 km study area. Reduce the radius or move the checkpoint closer to the start.':
      'Population data is incomplete inside the circle.';
    if(dataset.waiting)return 'Checking road connections…';
    if(!dataset.ways?.length)return 'Road data is unavailable. We cannot estimate who would be cut off.';
    if(r.matched<r.routes.length)return 'Only '+r.matched+' of '+r.routes.length+' sites connect to the road sample.';
    return '';
  }
  function outcomeText(r){
    if(!r.gap)return 'Enough reported places';
    if(r.blocked===r.routes.length)return 'All routes blocked';
    if(!r.routes.some(v=>v.eligible))return 'No qualifying route';
    if(r.routes.filter(v=>v.eligible).every(v=>!v.valid))return 'Capacity unknown';
    return places(r.gap)+' still needed';
  }
  // The number of patients is a planning input. Never infer it from the population layer.
  function planSummary(r){
    const candidates=r.routes.filter(v=>v.eligible);
    const unchecked=candidates.filter(v=>!v.valid);
    const next=unchecked.find(v=>v.i===selected)||unchecked.slice().sort((a,b)=>a.minutes-b.minutes)[0];
    const total=r.routes.length, assigned=plan.demand-r.gap;
    let text,action;
    if(!r.gap){
      text=places(r.places)+' reported within the drive limit. Confirm the proposed split with each site before travel.';
      action=btn('record','Review plan'+icon('next'),'primary');
    }else if(!candidates.length){
      const cut=r.blocked===total;
      text=cut?'The simulated closure blocks every route from the start point. This model does not find detours.':
        'Each route fails a travel or service check. Review the reasons below before changing the plan.';
      action=cut?btn('alternatives','Try other sites'+icon('next'),'primary'):btn('plan','Review assumptions'+icon('next'),'primary');
    }else if(next){
      text=(!r.places?'0 reported places. ':'')+(next.accept?'Ask site '+keys[next.i]+' for an updated capacity check.':
          'Ask site '+keys[next.i]+' how many people it can take.');
      action=btn('checksite:'+next.i,'Record check at '+keys[next.i]+icon('next'),'primary');
    }else{
      text=places(r.places)+' reported across the sites that meet the travel rules. Check more sites to cover the shortfall.';
      action=btn('alternatives','Try other sites'+icon('next'),'primary');
    }
    const label=outcomeText(r);
    return '<section class="opGoal"><div class="opBetween"><span class="opKicker">Care access · '+when(horizon)+'</span>'+btn('plan',icon('edit')+'Edit inputs','opQuiet')+'</div>'+
      '<h2>'+question()+'</h2><p class="opAssumption">Planning only. No incident report is linked.</p>'+
      '<div class="opFacts"><div><small>Within '+plan.limit+' min</small><strong>'+r.routes.filter(v=>!v.blocked && v.minutes<=plan.limit).length+' of '+total+' routes</strong></div><div><small>Reported places</small><strong>'+(r.routes.some(v=>v.valid && v.eligible)?nfmt(r.places):'Unverified')+'</strong></div></div>'+
      '<div class="opOutcome" aria-live="polite" aria-atomic="true"><div><strong>'+nfmt(assigned)+' <span>of '+places(plan.demand)+'</span></strong><span class="'+(r.gap?'':'complete')+'">'+label+'</span></div>'+
      '<progress value="'+assigned+'" max="'+plan.demand+'" aria-label="People with a reported place on a qualifying route"></progress><p>'+text+'</p></div>'+
      '<div class="opGoalActions">'+action+btn('explain',icon('help')+'How it works','opQuiet')+'</div></section>';
  }
  function closureNote(r){
    const n=r.routes.length,count=r.shared;
    const proximity=count+(count===1?' path':' paths')+' within 90 m of the checkpoint';
    const what=r.cut?r.blocked+' of '+n+' routes blocked by the simulated closure':
      !plan.close?'No checkpoint closure in this scenario':
      count?proximity+' would be blocked '+closureTime():
      'The planned closure misses all selected routes.';
    const risk=!!(r.shared&&plan.close);
    return '<div class="opWarn opBottleneck '+(risk?'risk':'')+'">'+icon(risk?'alert':'route')+'<span>'+what+'</span>'+
      (risk&&!r.cut?btn('jump:'+plan.delay,'See +'+plan.delay+' min'+icon('next'),'opJump'):'')+'</div>';
  }
  function explain(r,clock){
    const before=engine.project({...plan,close:false},log,clock,horizon);
    const issue=accessProblem(r);
    const sample=r.exposed===null?'Population estimate unavailable':residents(r.exposed)+' inside the circle';
    return '<section class="opMethod"><span class="opKicker">Simulation · '+when(horizon)+'</span><h2>How this plan works</h2>'+
      '<p>The selected medical service is '+serviceTitle()+'. No real incident is linked to this plan. The orange circle measures population around a point you can move. It does not show a reported hazard.</p>'+
      '<p>'+(plan.close?'The assumed road closure is at '+plan.pin[1].toFixed(5)+', '+plan.pin[0].toFixed(5)+' ('+relativePoint()+'). ':'')+'Attached reports and alerts are reviewed separately. They do not set the group size, close a road or confirm hospital availability.</p>'+
      '<h3>Who needs a place?</h3><p>This scenario assumes '+people(plan.demand)+' '+(plan.demand===1?'needs':'need')+' '+serviceTitle()+'. Only places on qualifying routes with a valid capacity check at the selected time count. If a check expires, those places drop out of the total.</p>'+
      '<dl><div><dt>People needing care</dt><dd>'+nfmt(plan.demand)+'</dd></div><div><dt>Reported places that count</dt><dd>'+nfmt(r.places)+'</dd></div><div><dt>People still needing a place</dt><dd>'+nfmt(r.gap)+'</dd></div></dl>'+
      '<p>Zero can mean no one has checked yet. A site may still have space. Recording a check does not reserve a place.</p>'+
      '<h3>Which routes count?</h3><p>Each line connects the white start marker to one site. A route must take at most '+plan.limit+' minutes, pass the location check (up to 300 m from the mapped endpoints), and avoid the simulated closure. Suspended services are excluded until rechecked.</p>'+
      '<p>'+(plan.close?'The checkpoint closes '+closureTime()+'. Routes passing within 90 m are treated as blocked. No detour is calculated.':'There is no simulated closure. The circle alone never blocks a road.')+'</p>'+
      (r.cut?'<dl><div><dt>Qualifying routes without closure</dt><dd>'+before.routes.filter(v=>v.eligible).length+'</dd></div><div><dt>Qualifying routes with closure</dt><dd>'+r.routes.filter(v=>v.eligible).length+'</dd></div><div><dt>Reported places excluded by closure</dt><dd>'+nfmt(before.places-r.places)+'</dd></div></dl>':'')+
      '<h3>'+sample+'</h3><p>We add the estimated population of 1 km² areas whose centres fall inside the orange circle. It starts at '+fmtKm(plan.radius)+' and '+(plan.growth?'grows by '+fmtKm(plan.growth)+' per hour':'stays the same size')+'. At this step the radius is '+fmtKm(r.radius)+'. This is a planning assumption, separate from the '+people(plan.demand)+' needing care.</p>'+
      '<h3>Who would be cut off?</h3><p>We compare the road network before and after the disruption. We count residents inside the circle who could reach a selected site before and have no path to any selected site afterwards. This check ignores travel times and available places.</p>'+
      '<p>'+(issue||residents(r.isolated)+' would lose all modelled access. '+(r.unknown?residents(r.unknown)+' excluded because the initial connection is unknown.':'Every area in the circle had an initial connection.'))+'</p>'+
      btn('plan','Edit scenario inputs'+icon('next'),'primary')+limits(r)+'</section>';
  }
  const metrics=r=>'<div class="opMetrics">'+[['Residents in area',r.exposed],['Residents cut off',r.isolated],['Places needed',r.gap]].map(([k,v])=>'<div><small>'+k+'</small><b>'+nfmt(v)+'</b></div>').join('')+'</div>';
  function timeline(clock=now()){
    if(page==='Drill'&&!detail){
      const history=drills().filter(d=>d.service===plan.service);
      const n=area.routes.filter((_,i)=>history.some(d=>d.site===i&&d.mode==='Paired'&&outcome(d).label==='On time')).length;
      $('.opTimeline').innerHTML='<div class="opBetween"><b>Fallback checks · '+esc(plan.service)+'</b><small>'+n+' / '+area.routes.length+' sites with an on-time paired reply</small></div><div class="opStages">'+area.routes.map((site,i)=>{
        const d=history.find(d=>d.site===i),o=d&&outcome(d);
        return btn('route:'+i,mark({i})+'<span>'+esc(d?.mode||'Untested')+'</span><i style="background:'+(!o?'#354553':o.label==='On time'?'#6bd1b8':o.label==='Awaiting receipt'?'#f2ba74':'#ff8480')+'"></i><small>'+esc(o?.label||'No evidence')+'</small>',i===selected?'on':'')
      }).join('')+'</div>';
      return
    }
    if(baseline()){
      $('.opTimeline').innerHTML='<div class="opBetween"><b>Driving estimates from the selected cell</b>'+btn('plan','Model a disruption')+'</div><p>OSRM · '+esc(area.at.slice(0,16).replace('T',' '))+' UTC · Travel times exclude live traffic. Verify road access and the receiving entrance.</p>';
      return
    }
    const stages=times.map(t=>engine.project(plan,log,clock,t));
    const max=Math.max(1,...stages.map(r=>r.exposed||0)),r=stages.find(s=>s.minutes===horizon);
    const issue=accessProblem(r);
    const cutOff=r.blocked&&!r.isolated&&r.exposed>r.unknown?
      'The blocked routes start at the white diamond. Residents with a known route still have a road to care from home.':
      'Routes start at the white diamond. Residents are cut off if they lose every road connection from home to these sites.';
    const info=cutOff+(r.unknown?' Access unknown for '+nfmt(r.unknown)+'.':'');
    const columns=stages.map(step=>{
      const active=step.minutes===horizon,cut=step.blocked;
      const label=(step.minutes?'After '+step.minutes+' minutes':'At the start')+', '+
        (step.exposed===null?'population unknown':residents(step.exposed)+' inside the circle')+', '+
        (step.isolated===null?'road access unknown':residents(step.isolated)+' cut off')+', '+cut+' of '+step.routes.length+' routes blocked';
      return '<button type="button" class="opTime'+(active?' on':'')+'" data-op="time:'+step.minutes+'" aria-pressed="'+active+'" aria-label="'+label+'">'+
        '<span>'+(step.minutes?'+'+step.minutes+' min':'Start')+'</span><b>'+nfmt(step.exposed)+'<i style="width:'+100*(step.exposed||0)/max+'%"></i></b>'+
        '<span class="'+(step.isolated?'danger':'')+'">'+nfmt(step.isolated)+'</span><span class="'+(cut?'caution':'')+'">'+cut+' / '+step.routes.length+'</span></button>';
    }).join('');
    $('.opTimeline').innerHTML='<div class="opBetween opTimeHead"><h3>'+(plan.close?'Road closure impact':'Travel over time')+'</h3>'+btn('play',icon(play?'pause':'play')+(play?'Pause':'Play'))+btn('impact',dialog.classList.contains('expandedImpact')?'Hide population':'Population impact')+'</div>'+
      '<div class="opMatrix'+(!detail&&page==='Decision'?' opMetrics':'')+'" role="group" aria-label="Choose a time in the simulation">'+
      '<div class="opTimeLabels"><span>Time elapsed</span><span>Residents in area</span><span>Residents cut off</span><span>Routes blocked</span></div>'+columns+'</div>'+
      '<p class="opTimeFoot">'+(issue?'— '+issue:info)+'</p>';
    $('[data-op=impact]').setAttribute('aria-expanded',String(dialog.classList.contains('expandedImpact')));
  }
  function routes(r){
    return r.routes.map(v=>{
      const blocked=!baseline()&&!v.eligible;
      const reason=baseline()?(v.snap>300?'Check route endpoint':v.valid?places(v.accept.places)+' reported':'Capacity unknown'):siteStatus(v);
      return '<button type="button" class="opTrip '+(v.i===selected?'on':'')+'" data-op="route:'+v.i+'" aria-pressed="'+(v.i===selected)+'">'+
        mark(v)+'<span title="'+esc(v.h.name)+'"><b>'+esc(pretty(v))+'</b><small class="'+(blocked?'caution':v.places?'complete':'')+'">'+esc(reason)+' · '+v.km+' km</small></span>'+
        '<strong>'+(v.blocked?'<s title="Drive time before closure">'+v.minutes+' min</s>':v.minutes+' min')+'</strong></button>';
    }).join('')
  }
  const limits=r=>'<details><summary>Evidence & model limits</summary><p>OSRM driving estimates · '+esc(area.at.slice(0,16).replace('T',' '))+' UTC. A closure removes sampled paths within 90 m of the point. No dynamic rerouting or traffic clearance.</p><p>GHSL 2025 resident estimates use the centres of 1 km² areas. The circle grows at a fixed rate. Residents are counted as cut off only if they previously had a route to a selected site and now have none in the road sample. '+(r.isolated==null?'The number cut off is unknown.':nfmt(r.unknown)+' residents have no known initial connection.')+'</p><p>'+(dataset.ways?'OSM road sample · '+esc(dataset.at||area.at)+' · '+esc(dataset.provider||'OSM')+' · 800 m maximum snap. Major roads and selected connectors. Suspended sites stay excluded pending restoration. Missing minor roads, access restrictions, turn rules and travel beyond the boundary affect results.':'Road data unavailable. We cannot estimate how many residents would be cut off.')+' A dash indicates missing coverage. Simulated scenarios only.</p></details>';
  function decision(r){
    const row=r.routes[selected],last=log.findLast(e=>e.kind==='decision');
    if(baseline()){
      const c=area.coverage;
      return '<small>DRIVING DISTANCES</small><h2>Which sites are within '+c.roadLimitKm+' km by car?</h2><p>Compare the driving routes from the centre of your selected area against the distance limit you chose in Care coverage. Times exclude live traffic.</p>'+
        '<div class="opMetrics">'+[['Residents',nfmt(c.population)],['Road limit',c.roadLimitKm+' km'],['Paths',r.routes.length]].map(([k,v])=>'<div><small>'+k+'</small><b>'+esc(v)+'</b></div>').join('')+'</div>'+
        '<div class="opBetween">'+title('Driving routes')+localButton()+'</div>'+routes(r)+
        '<p>'+keys[selected]+' · '+esc(row.snap)+' m endpoint gap · '+(row.km<=c.roadLimitKm?'Within':'Beyond')+' the original distance limit</p>'+
        '<div class="opActions">'+btn('care','Check capacity at '+keys[selected],'primary')+btn('coverage','Recalculate coverage')+'</div>'+
        '<p>'+esc(c.sources)+' · GHSL 2025. The coverage model and OSRM use different road samples. Results may differ.</p>'
    }
    const invalid=last&&(last.minutes!==horizon||last.network!==(dataset.at||null)||now()>=last.expires||log.some(e=>e.rev>last.rev&&['plan','accept','withdraw','outage','restore','alert','evidence'].includes(e.kind)));
    const routeDetail=keys[selected]+' · '+esc(pretty(row));
    const desc=row.blocked?'This route passes within 90 m of the closed checkpoint. The crossed-out time is the original drive estimate.':
      row.down?'This service was reported suspended.':row.pending?'The suspension report has expired. Check the service again.':
      row.snap>300?'The mapped endpoint is too far from the requested location. Check the entrance.':
      row.minutes>plan.limit?'The drive exceeds the '+plan.limit+' min limit.':
      row.valid?'Last check recorded '+places(row.places)+'. Valid until '+utc(row.accept.at+row.accept.ttl*60000)+'.':
      'Confirm the service and available places directly with the facility.';
    return planSummary(r)+
      (last?'<p class="opWarn">'+(invalid?'Review required':'Last review expires '+utc(last.expires))+' · '+esc(last.actor)+'<small>'+esc(last.note)+' · '+when(last.minutes)+'</small></p>':'')+
      (r.allocation.length?'<div class="opSplit">'+title('Proposed split')+r.allocation.map(a=>'<p>'+esc(pretty(area.routes.find(v=>v.h.name===a.site)||{h:{name:a.site}}))+' · '+people(a.count)+'</p>').join('')+'<small>Confirm arrangements before travel.</small></div>':'')+
      '<div class="opBetween opRouteTitle">'+title('Routes to care')+localButton()+'</div>'+closureNote(r)+routes(r)+
      '<section class="opChosen"><strong>'+routeDetail+'</strong><p>'+desc+'</p><small>'+esc(row.h.authority||row.h.country||'Directory listing')+' · '+esc(row.snap)+' m from mapped road</small></section>'+
      '<div class="opActions">'+btn('care','Check site '+keys[selected])+btn('record','Record review')+'</div>'+
      btn('coverage','<span><b>Compare population coverage</b><small>Which two sites put the most residents within reach by road?</small></span>'+icon('next'),'opCoverage')+
      drillSummary(selected)+limits(r)
  }
  function care(r){
    const v=r.routes[selected];
    const raw=log.findLast(e=>e.kind==='evidence'&&e.cyber);
    const current=v.accept;
    const reported=current?.kind==='accept';
    const expired=reported&&current.at+current.ttl*60000<=now()+horizon*60000;
    const timing=horizon&&!baseline()?'<p>You are viewing <strong>+'+horizon+' min</strong>. A new check must stay valid for more than '+horizon+' minutes to count here.'+
      (horizon>=180?' The longest check lasts 180 minutes. Check again closer to the planned time.':'')+'</p>':'';
    return '<div class="opBetween"><small>CAPACITY CHECK · SITE '+keys[selected]+'</small>'+localButton()+'</div><h2>'+esc(pretty(v))+'</h2><div class="opIdentity">'+identity(v.h)+'</div>'+
    '<div class="opActions">'+r.routes.map(x=>btn('route:'+x.i,mark(x),x.i===selected?'on':'')).join('')+'</div>'+
    opt('service','Medical service',services,plan.service)+
    '<div class="opWarn">'+esc(siteStatus(v))+'<small>'+(reported?places(current.places)+' · '+esc(current.note)+' · '+esc(current.actor)+' · valid until '+utc(current.at+current.ttl*60000):'Verify with the receiving team before relying on a listing.')+'</small>'+
      (expired?'<small>This check has expired by the selected time. Its places are excluded.</small>':'')+'</div>'+
    (reported&&!baseline()?btn('page:Decision','See updated plan '+icon('next'),'opJump'):'')+
    (v.service?'<p>Last service check · '+esc(v.service.kind)+' · '+esc(v.service.note)+' · '+utc(v.service.at)+'</p>':'')+
    (v.valid?btn('withdraw','Withdraw confirmation'):'')+
    drillSummary(selected)+title('Record a capacity check')+'<p>Record a reply from this facility for '+serviceTitle()+'. This saves a note in the case. It does not contact the site or reserve a place. Never enter patient details.</p>'+timing+
    form('verify',opt('status','Facility response',['Accepting','Service suspended','Service restored'],'Accepting')+'<div class="opCols">'+field('places','Places available',0,'number','min="0" max="9999"')+opt('ttl','Validity · min',[15,30,60,180],60)+'</div>'+field('note','Confirmation source or duty reference','','text','maxlength="120" placeholder="Duty desk · call reference"')+
    (raw?'<label class="opCheck"><input name="linked" type="checkbox"> Link as context · '+esc(raw.note)+'</label>':'')+'<label class="opCheck"><input type="checkbox" required> I checked this service directly or am recording an exercise response.</label>','Save service check')+btn('exchange','Link cyber evidence →')
  }
  function logView(){
    const names={drill:'Blackout drill',receipt:'Exercise receipt',plan:'Scenario changed',open:'Case opened',task:'Assigned',decision:'Decision review',ack:'Acknowledged',done:'Completed',handover:'Handed over',outage:'Service suspended',restore:'Service restored',accept:'Intake confirmed',withdraw:'Intake withdrawn',evidence:'Evidence attached',alert:'Warning imported'};
    return log.slice().reverse().map(e=>'<article><small>'+utc(e.at)+' · '+esc(e.actor)+' · #'+e.rev+'</small><b>'+esc(names[e.kind])+(e.to?' → '+esc(e.to):'')+'</b><span>'+esc([area.routes[e.site]?pretty(area.routes[e.site]):'',e.service,e.kind==='accept'?e.places+' places':'',e.note,e.ref?'#'+e.ref:''].filter(Boolean).join(' · '))+'</span>'+(e.linked?'<small>Evidence #'+esc(e.linked)+'</small>':'')+(e.kind==='decision'?'<details><summary>'+esc(e.advice)+' · +'+e.minutes+' min</summary>'+metrics(e)+'<p>'+esc(e.plan.service)+' · '+e.plan.demand+' people · evidence through #'+(e.rev-1)+' · expires '+utc(e.expires)+'</p></details>':'')+'</article>').join('')
  }
  const protocol=drillProtocol(),soloKeys=new Map();
  const packet=e=>[e.nonce,area.routes[e.site].h.name,e.service,e.channel,e.seconds,e.at,e.key,e.mode];
  const drills=()=>log.filter(e=>e.kind==='drill').reverse();
  function outcome(d){
    const reply=log.find(e=>e.kind==='receipt'&&e.nonce===d.nonce);
    const elapsed=Math.max(0,((reply?.at??now())-d.at)/1000);
    const late=elapsed>d.seconds;
    const label=reply?(reply.result==='Unable to relay'?'Unable to relay':late?'Late receipt':'On time'):late?'Deadline missed':'Awaiting receipt';
    return {reply,elapsed,label,late}
  }
  function drillView(){
    const history=drills(),active=history.find(d=>!outcome(d).reply&&!outcome(d).late);
    const paired=history.filter(d=>d.mode==='Paired');
    const onTime=paired.filter(d=>outcome(d).label==='On time');
    const cite=log.findLast(e=>e.kind==='evidence'&&e.cyber);
    const intro='<small>CONTINUITY EXERCISE</small><h2>Blackout drill</h2><p>Assume the transfer portal is down. Can another desk acknowledge a synthetic message before time runs out?</p>';
    const counts='<div class="opMetrics">'+[['Paired',paired.length],['On time',onTime.length],['Missed',paired.filter(d=>outcome(d).late||outcome(d).reply?.result==='Unable to relay').length]].map(([label,n])=>'<div><small>'+label+'</small><b>'+n+'</b></div>').join('')+'</div>';
    const configure=title('Choose a receiving desk')+'<div class="opActions">'+area.routes.map((v,i)=>btn('route:'+i,mark({i}),i===selected?'on':'')).join('')+'</div><p>'+esc(pretty(area.routes[selected]))+' · '+esc(plan.service)+'</p>'+
      (cite?'<small>Context #'+cite.rev+' · '+esc(cite.note)+'</small>':'')+
      '<form data-act="drill">'+opt('channel','Fallback to exercise',['Offline courier','Backup messaging','Radio relay'],'Offline courier')+
      opt('seconds','Deadline · seconds',[30,120,300,900],120)+
      '<button class="primary" value="Solo">Rehearse on this device</button>'+
      '<h3>Two-device test</h3><p>Open the receiver file on a second device. Confirm its public code by a trusted channel before pairing. Keep that page open.</p>'+
      btn('receiver','Download offline receiver ↓')+
      '<label>Receiver public code<input autocomplete="off" name="key" placeholder="Paste the code from the other desk"></label><button class="primary" value="Paired">Start paired drill</button></form>';
    const logRows=history.map(d=>{
      const o=outcome(d),done=o.reply;
      const intro='<small>'+esc(d.mode)+' · '+utc(d.at)+' · '+esc(d.channel)+' · '+d.seconds+' s</small><b>'+keys[d.site]+' · '+esc(pretty(area.routes[d.site]))+' · '+esc(d.service)+'</b>';
      if(d===active)return '<article class="drillActive">'+intro+'<div class="drillClock" data-nonce="'+d.nonce+'"></div><progress max="'+d.seconds+'"></progress><p>Portal offline · simulated<br>Challenge '+d.nonce.slice(0,8)+'</p>'+
        (d.mode==='Solo'?(soloKeys.has(d.nonce)?'<p>Play the receiving desk. Practice is excluded from paired results.</p>'+btn('sign:yes','Acknowledge','primary')+btn('sign:no','Unable to relay'):'<p>Practice key lost on reload. Wait for expiry or close this exercise.</p>'):
        btn('challenge:'+d.rev,'Save challenge ↓','primary')+'<p>Send this file to the paired desk. Return its signed receipt here.</p>'+upload(d))+'</article>';
      return '<article>'+intro+'<span>'+esc(o.label)+(done?' · '+Math.ceil(o.elapsed)+' s · '+esc(done.result):'')+'</span>'+
        (!done&&d.mode==='Paired'?upload(d):'')+
        (o.label==='Deadline missed'||o.label==='Late receipt'||o.label==='Unable to relay'?btn('follow:'+d.rev,'Assign follow-up →'):'')+'</article>'
    });
    return intro+(active?'':counts)+(history.length?title(active?'Timed handoff':'Latest result')+logRows[0]:'')+(active?'':configure)+(history.length>1?title('Earlier drills')+logRows.slice(1).join(''):'')+
      '<p>Timing uses the controller or shared server clock. A signature demonstrates possession of the paired key. Identity, channel independence and actual intake remain unverified.</p>'
  }
  const upload=d=>'<label>Import signed receipt<input type="file" accept=".json" data-reply="'+d.rev+'"></label>';
  function tickDrill(){
    const clock=$('.drillClock');
    if(!clock)return;
    const d=log.find(e=>e.nonce===clock.dataset.nonce);
    if(!d)return;
    const left=Math.max(0,d.seconds-outcome(d).elapsed);
    clock.textContent=String(Math.floor(Math.ceil(left)/60)).padStart(2,'0')+':'+String(Math.ceil(left)%60).padStart(2,'0');
    clock.nextElementSibling.value=left;
    if(!left)render()
  }
  async function beginDrill(mode,data){
    try{
      const solo=mode==='Solo'?await protocol.create():null;
      const key=solo?.key||data.key.trim();
      await protocol.pub(key);
      const nonce=random();
      if(solo)soloKeys.set(nonce,solo);
      const linked=log.findLast(e=>e.kind==='evidence'&&e.cyber)?.rev||null;
      await commit({kind:'drill',nonce,key,mode,site:selected,service:plan.service,seconds:+data.seconds,channel:data.channel,linked,note:mode+' · '+data.channel+' · '+data.seconds+' s'});
    }catch{msg('Check the public code. Ed25519 requires HTTPS or localhost and a recent browser.')}
  }
  async function reconcile(d,receipt){
    if(!d||outcome(d).reply)return msg('Already recorded. Duplicate ignored.');
    const revision=log.length;
    try{
      if(!(await protocol.verify(packet(d),receipt)))throw Error();
      if(revision!==log.length||!log.includes(d))return msg('Case changed. Check the exercise and retry.');
      if(await commit({kind:'receipt',nonce:d.nonce,signature:receipt.signature,result:receipt.result,site:d.site,service:d.service,note:receipt.result+' · '+d.mode+' · '+d.channel})){
        soloKeys.delete(d.nonce);msg('Signature verified · exercise only')
      }
    }catch{msg('Receipt rejected. Check the signature, challenge and desk.')}
  }
  function drillSummary(i){
    const d=drills().find(e=>e.site===i&&e.service===plan.service);
    return '<div class="drillSummary">'+(d?'<small>Last exercise · '+esc(d.mode)+' · '+utc(d.at)+'</small><b>'+esc(outcome(d).label)+' · '+esc(d.channel)+'</b>':'<small>Fallback untested for this service</small>')+btn('page:Drill','Blackout drill →')+'</div>'
  }
  function team(){
    const tasks=log.filter(e=>['task','handover'].includes(e.kind)&&!log.some(a=>a.kind==='done'&&a.ref===e.rev));
    return '<div class="opBetween"><small>'+esc(actor)+'</small>'+btn('share','Manage access')+'</div><h2>Shift handover</h2>'+
      form('task',opt('type','Action',['Assign task','Hand over case'],'Assign task')+field('to','Assigned callsign','','text','maxlength="40"')+field('note','Instructions','','text','maxlength="250"')+opt('ttl','Due in minutes',[15,30,60,180],30),'Send to case log')+
      title('Outstanding · '+tasks.length)+tasks.map(t=>{
        const ack=log.some(e=>e.kind==='ack'&&e.ref===t.rev),due=t.at+t.ttl*60000;
        return '<article><b>'+esc(t.to)+' · '+(due<now()?'Overdue':'Due '+utc(due))+'</b>'+esc(t.note)+'<small>'+esc(t.actor)+' · '+(ack?'Acknowledged':'Awaiting acknowledgement')+'</small>'+(actor===t.to?btn((ack?'done:':'ack:')+t.rev,ack?'Mark complete':'Acknowledge'):'')+'</article>'
      }).join('')+title('Case history')+logView()
  }
  function exchangeView(){
    const feed=window.operationContext?.()||{};
    const saved=feed.current?.items||[];
    const reports=[source,...(attach?saved:[]),...(feed.cyber||[]),...(!attach?saved:[])].filter(Boolean);
    exchangeView.items=[...new Map(reports.map(r=>[r.id||r.title,r])).values()].slice(0,50);
    return '<small>CROSS-BORDER EXCHANGE</small><h2>Evidence desk</h2><p>Briefs use directory labels and translated care terms. Alerts use the provider’s matching language when available, otherwise the tagged original.</p>'+
      opt('locale','Brief language',['EN','FR','DE','PT','ES','IT'],locale)+btn('brief','Download translated brief','primary')+
      title('Import a CAP warning')+'<p>Common Alerting Protocol XML. Preferred language if available. Imported messages are unverified.</p><input type="file" id="capFile" accept=".xml,.cap">'+
      title('Attached evidence')+log.filter(e=>['alert','evidence'].includes(e.kind)).reverse().map(e=>({...e,...e.variants?.find(v=>v.language.toUpperCase().split('-')[0]===locale)})).map(e=>'<article><small>#'+e.rev+' · '+esc(e.provider)+' · '+esc(e.language||'Original')+'</small><b>'+esc(e.note)+'</b><span>'+esc(e.scope)+' '+esc(e.severity||'')+'</span><small>'+esc(e.when||'')+(e.until?' → '+esc(e.until)+(Date.parse(e.until)<=now()?' · Expired':''):'')+'</small>'+(e.cyber?btn('care','Verify service impact →'):'')+'</article>').join('')+
      title('Reports & local case evidence')+'<p>Cyber reporting can prompt a call. Only a separate facility check changes service status.</p>'+
      (exchangeView.items.map((r,i)=>btn('evidence:'+i,'<small>'+esc(r.source||r.kind||'Case')+'</small>'+esc(r.title||r.name)+'<small>Attach to case ＋</small>','opEvidence')).join('')||'<p>No reports available. Open a report from Monitor or Cyber.</p>')
  }
  const stamp=r=>[r.minutes,r.exposed,r.isolated,r.places,r.blocked,...r.routes.map(v=>v.reason)].join('|');
  function overlay(r,clock){
    if(detail==='explain')return explain(r,clock);
    if(detail==='plan')return '<h2>Edit scenario</h2><p>These are planning assumptions. Choose a medical service and group size. The circle estimates residents independently of that group.</p>'+form('plan','<h3>Care needs</h3>'+opt('service','Medical service',services,plan.service)+'<div class="opCols">'+field('demand','People needing care',plan.demand,'number','min="1" max="50000"')+field('limit','Max. drive time (min)',plan.limit,'number','min="1" max="300"')+'</div><h3>Affected area</h3><div class="opCols">'+field('radius','Starting radius (km)',plan.radius,'number','min="0" max="10" step=".05"')+field('growth','Radius growth (km/h)',plan.growth,'number','min="0" max="10" step=".05"')+'</div>'+opt('cut','When does the checkpoint close?',['None','Now','30 min','60 min','180 min'],!plan.close?'None':plan.delay?plan.delay+' min':'Now')+'<p>The orange circle grows evenly around the checkpoint. Only the closure blocks routes within 90 m of that point. These are assumptions for planning.</p>','Apply scenario');
    if(detail==='record')return title('Record decision review')+'<h2>'+esc(r.advice)+'</h2>'+metrics(r)+'<p>Snapshot at +'+horizon+' min · '+plan.demand+' people · '+esc(plan.service)+' · expires by '+utc(r.expires)+'. New evidence requires a review. For planning only.</p>'+form('decision','<input type="hidden" id="command-stamp" value="'+esc(stamp(r))+'">'+field('note','Rationale and next check','','text','maxlength="320"'),'Save snapshot');
    if(detail==='transfer')return title('New route assessment')+'<p>'+esc(open.pending.title)+' · '+open.pending.routes.length+' paths. Export the current case before switching. Only the last workspace is kept.</p>'+btn('new','Open these routes','primary');
    return title('Case access')+form('identity',field('actor','Your callsign',actor,'text','maxlength="40"'),'Set callsign')+
      '<p>Exercise workspace. Identities are self-declared. Anyone with the case code can read and add entries. Share only non-sensitive information.</p>'+
      (room?'<label>Private case code<input readonly value="'+room+'"></label>'+btn('copy','Copy code')+'<p>Keep this code to reopen the shared case. Updates check every five seconds.</p>':
      '<p>Local to this browser. Publishing creates a server copy of this scenario and its event history.</p>'+btn('publish','Create shared case','primary'))+
      title('Switch case')+(localStorage.getItem(store+'.previous')?btn('previous','Reopen previous case'):'')+'<p>Only the previous workspace is kept when switching. Export older work first.</p>'+form('join',field('code','Case code','','text','pattern="[0-9a-f]{48}"'),'Join shared case')+btn('reset','Start new Rhine exercise')
  }
  function render(){
    if(!engine||!dialog.open)return;
    plan=log.findLast(e=>e.plan&&['plan','open'].includes(e.kind)).plan;
    const running=page==='Drill'&&drills().find(d=>!outcome(d).reply&&!outcome(d).late);
    if(running)selected=running.site;
    // Keep an expiring service check on the same side of the time boundary in every view.
    const clock=now(),r=model(clock);
    $('.opPocket').innerHTML=page==='Decision'&&!detail&&!baseline()?
      '<div><strong>What if · '+(plan.close?'Road closure':'Care access')+'</strong><span>'+question()+' '+outcomeText(r)+' · '+plan.limit+' min drive limit</span></div>'+btn('overview','Plan'+icon('down')):'';
    $('.opCase').textContent=baseline()?'Care routes':(plan.close?'Hypothetical road closure':'Care access estimate')+'  /  '+serviceTitle();
    $$('.opRail nav button').forEach(el=>{
      const active=el.dataset.op==='page:'+page;
      el.classList.toggle('on',active);el.setAttribute('aria-pressed',active);
    });
    const body=$('.opBody'),scroll=body.scrollTop;
    body.innerHTML=detail?btn('dismiss',icon('back')+'Back to '+page.toLowerCase(),'opQuiet')+overlay(r,clock):page==='Decision'?decision(r):page==='Care'?care(r):page==='Team'?team():page==='Drill'?drillView():exchangeView();
    body.scrollTop=render.last===page+detail?scroll:0;render.last=page+detail;
    if($('#capFile'))$('#capFile').onchange=importCAP;
    timeline(clock);map(r);sync();tickDrill();sync.key=expiryKey()
  }
  const words={
    EN:['Exercise','Estimated residents in the circle','Residents who lose every road connection to the selected care sites','People needing care','People still needing a place','Service','Routes blocked from the start point','Review required','Emergency','Trauma','Intensive care','Paediatrics','Maternity'],
    FR:['Exercice','Résidents exposés','Résidents exposés qui ne disposent plus d’aucun itinéraire vers les établissements de soins sélectionnés','Patients à prendre en charge','Places manquantes','Service','Trajets interrompus','Vérification requise','Urgences','Traumatologie','Soins intensifs','Pédiatrie','Maternité'],
    DE:['Übung','Betroffene Einwohner','Betroffene Einwohner ohne verbleibenden Weg zu den ausgewählten Versorgungseinrichtungen','Versorgungsbedarf','Fehlende Plätze','Fachbereich','Unterbrochene Routen','Prüfung erforderlich','Notaufnahme','Traumatologie','Intensivmedizin','Pädiatrie','Geburtshilfe'],
    PT:['Exercício','Residentes expostos','Residentes expostos que ficaram sem percurso até às unidades de saúde selecionadas','Pessoas a necessitar de cuidados','Vagas em falta','Serviço','Percursos interrompidos','Revisão necessária','Urgência','Trauma','Cuidados intensivos','Pediatria','Maternidade'],
    ES:['Ejercicio','Residentes expuestos','Residentes expuestos que se quedaron sin ruta a los centros de salud seleccionados','Personas que necesitan atención','Plazas pendientes','Servicio','Rutas interrumpidas','Revisión necesaria','Urgencias','Trauma','Cuidados intensivos','Pediatría','Maternidad'],
    IT:['Esercitazione','Residenti esposti','Residenti esposti rimasti senza percorsi verso le strutture sanitarie selezionate','Persone da assistere','Posti mancanti','Servizio','Percorsi interrotti','Verifica necessaria','Pronto soccorso','Trauma','Terapia intensiva','Pediatria','Maternità']
  };
  function download(name,text){
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([text],{type:name.endsWith('json')?'application/json':'text/plain;charset=utf-8'}));
    link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),3000)
  }
  async function importCAP(e){
    try{
      const file=e.target.files[0];if(!file)return;
      if(file.size>300000)throw Error();
      const text=await file.text();
      if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error();
      const root=new DOMParser().parseFromString(text,'application/xml').documentElement;
      if(root.localName!=='alert')throw Error();
      const nodes=(n,k)=>[...n.children].filter(v=>v.localName===k);
      const get=(n,k)=>nodes(n,k)[0]?.textContent.trim().slice(0,350)||'';
      const infos=nodes(root,'info');
      const lang=i=>get(i,'language')||'en-US';
      const info=infos.find(i=>lang(i).toUpperCase().split('-')[0]===locale)||infos[0];
      const variants=infos.filter(i=>get(i,'event')).slice(0,40).map(i=>({
        language:lang(i),note:[get(root,'status'),get(root,'msgType'),get(i,'headline')||get(i,'event')].filter(Boolean).join(' · '),
        scope:nodes(i,'area').map(a=>get(a,'areaDesc')).join(' / ').slice(0,600),severity:get(i,'severity')
      }));
      const date=t=>{if(!/(Z|[+-]\d\d:\d\d)$/.test(t))throw Error();return iso(Date.parse(t))};
      const id=get(root,'identifier'),sender=get(root,'sender'),type=get(root,'msgType');
      if(!sender||!id||!info||!get(info,'event')||!['Alert','Update','Cancel'].includes(type))throw Error();
      if(log.some(e=>e.capId===id&&e.provider===sender))return msg('This message is already attached.');
      const original=get(info,'severity');
      await commit({kind:'alert',variants,capId:id,provider:sender,language:get(info,'language')||'en-US',when:date(get(root,'sent')),until:get(info,'expires')?date(get(info,'expires')):'',note:[get(root,'status'),type,get(info,'headline')||get(info,'event')].join(' · '),scope:nodes(info,'area').map(a=>get(a,'areaDesc')).join(' / ').slice(0,600),severity:original,rank:['Unknown','Minor','Moderate','Severe','Extreme'].indexOf(original),refs:get(root,'references'),category:get(info,'category'),urgency:get(info,'urgency'),certainty:get(info,'certainty')})
    }catch{msg('CAP import failed. Check message, language block and time zone.')}
  }
  const short=r=>({minutes:r.minutes,exposed:r.exposed,isolated:r.isolated,unknown:r.unknown,gap:r.gap,advice:r.advice,allocation:r.allocation,blocked:r.blocked,expires:r.expires,paths:r.routes.map(v=>({site:v.h.name,display:VigiaNames.name(v.h),labelSource:VigiaNames.resolve(v.h).method,reason:v.reason,places:v.places,confirmation:v.accept?.rev,serviceCheck:v.service?.rev}))});
  dialog.addEventListener('input',e=>{if(e.target.form)e.target.form.dataset.edited='1'});
  dialog.addEventListener('change',e=>{
    if(e.target.form)e.target.form.dataset.edited='1';
    if(e.target.dataset.reply){
      const f=e.target.files[0],d=log[+e.target.dataset.reply-1];e.target.value='';
      if(!f||f.size>16000)return msg('Choose a small JSON receipt.');
      f.text().then(text=>reconcile(d,JSON.parse(text))).catch(()=>msg('Invalid receipt file.'));return
    }
    if(e.target.name==='locale'){locale=e.target.value;render()}
    if(e.target.name==='service'&&!e.target.form)commit({kind:'plan',plan:{...plan,service:e.target.value}});
    if(e.target.name==='status'){const f=e.target.form;f.elements.places.disabled=e.target.value!=='Accepting'}
  });
  dialog.addEventListener('submit',async e=>{
    e.preventDefault();if(busy)return;
    const f=e.target,d=Object.fromEntries(new FormData(f)),a=f.dataset.act;
    if(d.note!=null&&!d.note.trim())return msg('Enter a source or note.');
    if(a==='identity'){if(!d.actor.trim())return;actor=d.actor.trim();remember();detail='';render();return}
    if(a==='join'){busy=true;try{await join(d.code)}catch{msg('Cannot join. Check the code and server.')}finally{busy=false}return}
    if(a==='drill'){stop();await beginDrill(e.submitter?.value||'Paired',d);return}
    if(a==='verify')await commit({kind:{Accepting:'accept','Service suspended':'outage','Service restored':'restore'}[d.status],site:selected,service:plan.service,note:d.note,places:Number(d.places||0),ttl:+d.ttl,linked:d.linked?log.findLast(e=>e.cyber)?.rev:null});
    if(a==='task')await commit({kind:d.type==='Assign task'?'task':'handover',to:d.to.trim(),note:d.note,ttl:+d.ttl});
    if(a==='plan')await commit({kind:'plan',plan:{...plan,simulation:true,demand:+d.demand,service:d.service,limit:+d.limit,radius:+d.radius,growth:+d.growth,close:d.cut!=='None',delay:parseInt(d.cut)||0}});
    if(a==='decision'&&$('#command-stamp')?.value!==stamp(model())){render();msg('Evidence changed. Check the revised figures before recording.');return}
    if(a==='decision')await commit({kind:'decision',...short(model()),note:d.note,plan,network:dataset.at||null});
  });
  dialog.addEventListener('click',async e=>{
    const action=e.target.closest('[data-op]')?.dataset.op;if(!action)return;
    const [a,b]=action.split(':');
    if(a==='impact'){
      const expanded=dialog.classList.toggle('expandedImpact');
      const control=e.target.closest('button');
      control.textContent=expanded?'Hide population':'Population impact';
      control.setAttribute('aria-expanded',String(expanded));
      return
    }
    if(a==='exit'){dialog.close();return}
    if(a==='local'){
      try{
        if(!reference)reference=await json('rhine.json');
        const saved=localStorage.getItem(store);
        if(saved)localStorage.setItem(store+'.previous',saved);
        log=[];fresh(reference.case);detail='';page='Decision';await load()
      }catch{open()}
      return
    }
    if(a==='retry'){open({report:source,attach});return}
    if(busy)return;
    if(a!=='play')stop();
    if(a==='coverage'){
      const excluded=model().routes.filter(r=>r.down||r.pending).map(r=>r.h.id);
      VigiaCoverage.open({title:area.title,origin:area.origin,countryCode:area.countryCode,routes:area.routes,pin:plan.pin,reference:area.reference,data:dataset,at:area.at,excluded});return
    }
    if(a==='names'){
      localNames=!localNames;
      if(page==='Care'){
        // Keep the original form nodes, including unsubmitted status and validation.
        const h=model().routes[selected].h;
        $('.opBody h2').textContent=localNames?h.name:VigiaNames.name(h);
        $('.opIdentity').innerHTML=identity(h);
        $('.opNames').outerHTML=localButton();map()
      }else render();
      $('.opNames')?.focus({preventScroll:true});return
    }
    if(a==='alternatives'){
      const inputs={...plan},minute=horizon,[lon,lat]=area.origin;
      const context={
        origin:{name:area.title,code:area.countryCode,lon,lat},
        ids:area.routes.map(r=>r.h.id).filter(Boolean),
        summary:people(plan.demand)+' · '+plan.service+' · '+plan.limit+' min drive limit · '+when(minute),
        check(route){
          if(inputs.close&&minute>=inputs.delay&&engine.along(route.line,inputs.pin)<=.09)return 'Blocked by simulated closure';
          if(route.snap>300)return 'Check route endpoint';
          if(route.minutes>inputs.limit)return 'Over drive limit';
          return 'Within drive limit · Check service and capacity';
        }
      };
      window.selectLocation(async next=>{
        if(!dialog.open||busy)return;
        try{fresh({...next,pin:inputs.pin,label:inputs.label},inputs)}
        catch{msg('Free browser storage before switching.');return}
        detail='';page='Decision';source=null;attach=false;
        await load(minute)
      },false,context);return
    }
    if(a==='locations'){
      window.selectLocation(async next=>{
        if(!dialog.open||busy)return;
        try{fresh(next)}catch{msg('Free browser storage before switching.');return}
        detail='';page='Decision';horizon=0;source=null;attach=false;
        await load()
      });return
    }
    if(a==='previous'){
      busy=true;
      try{
        const prev=JSON.parse(localStorage.getItem(store+'.previous'));
        if(prev.room)await join(prev.room);
        else{backup();room='';log=prev.log;offset=0;remember();detail='';page='Decision';await load()}
      }catch{msg('Previous case unavailable. Check your connection and storage.')}
      finally{busy=false}
      return
    }
    if(a==='reset'||a==='new'){
      try{fresh(a==='new'?open.pending:reference.case)}catch{msg('Export first and free browser storage.');return}detail='';source=null;attach=false;page='Decision';await load();return
    }
    if(a==='receiver'){downloadReceiver();return}
    if(a==='challenge'){protocol.save('vigia-challenge.json',JSON.stringify(packet(log[+b-1])));return}
    if(a==='follow'){
      const d=log[+b-1];page='Team';detail='';render();
      const f=$('form[data-act=task]');f.elements.note.value='Retest #'+d.rev+' · '+d.channel+' · '+d.service+' · '+area.routes[d.site].h.name;f.dataset.edited='1';f.elements.to.focus();return
    }
    if(a==='sign'){
      const d=drills()[0],desk=soloKeys.get(d.nonce);
      if(desk)await reconcile(d,await desk.sign(packet(d),b==='yes'?'Acknowledged':'Unable to relay'));return
    }
    if(a==='publish'){
      const key=random();busy=true;
      try{
        const published=await exchange(key,0,{...log[0],history:log.slice(1)});
        room=key;log=published.events;offset=published.clock-Date.now();readAt=Date.now();remember();online=true;render()
      }catch{msg('Sharing unavailable. The local case is intact.')}
      finally{busy=false}
      return
    }
    if(a==='copy'){try{await navigator.clipboard.writeText(room);msg('Case code copied')}catch{msg('Select and copy the case code above.')}return}
    if(a==='export'){
      if(baseline()){
        download('vigia-operations.json',JSON.stringify({generated:iso(now()),revision:log.length,context:context(),model:'OSRM driving estimates. No live traffic, service or acceptance implied.',events:log,paths:short(model()).paths},null,2));return
      }
      download('vigia-operations.json',JSON.stringify({generated:iso(now()),revision:log.length,context:context(),model:'Radial scenario, GHSL 2025, 800 m road snap, 90 m segment cut. No clearance or dispatch.',network:dataset.at||null,events:log,horizons:times.map(t=>short(engine.project(plan,log,now(),t)))},null,2));return
    }
    if(a==='brief'){
      const w=words[locale],r=model();
      const number=new Intl.NumberFormat(locale,{maximumFractionDigits:2});
      const heading=area.countryCode?area.title.split(' · ')[0]+' · '+new Intl.DisplayNames([locale],{type:'region'}).of(area.countryCode):area.title;
      const alerts=log.filter(e=>e.kind==='alert').map(e=>{
        const source=e.variants?.find(v=>v.language.toUpperCase().split('-')[0]===locale)||e;
        return [e.capId,source.language,e.provider,e.when,source.note,source.scope,source.severity].join(' · ')
      });
      if(baseline()){
        const headingText={EN:'Driving estimates',FR:'Trajets estimés',PT:'Percursos estimados',DE:'Geschätzte Fahrzeiten',IT:'Percorsi stimati',ES:'Trayectos estimados'};
        download('vigia-'+locale+'.txt',[headingText[locale]+' · '+heading+' · OSRM · '+iso(now()),w[7],...r.routes.map(v=>keys[v.i]+' · '+VigiaNames.name(v.h,locale)+' · '+number.format(v.minutes)+' min · '+number.format(v.km)+' km'),...alerts].join('\n'));return
      }
      download('vigia-'+locale+'.txt',[w[0]+' · '+heading+' · '+iso(now()),...briefContext(locale),w[7]+' · T+'+horizon+' min',w[5]+' · '+w[8+services.indexOf(plan.service)],w[1]+' · '+(r.exposed??'—'),w[2]+' · '+(r.isolated??'—'),w[3]+' · '+plan.demand,w[4]+' · '+r.gap,w[6]+' · '+r.blocked,...r.routes.map(v=>keys[v.i]+' · '+VigiaNames.name(v.h,locale)+' · '+number.format(v.minutes)+' min · '+number.format(v.km)+' km'),...alerts].join('\n'));return
    }
    if(a==='evidence'){
      const v=exchangeView.items[+b];if(!v)return;
      if(log.some(e=>e.kind==='evidence'&&e.reportId===v.id&&e.when===v.when)){msg('Already attached');return}
      await commit({kind:'evidence',reportId:v.id,note:v.title||v.name,when:v.when,provider:v.source||v.kind,sourceURL:v.url,cyber:v.kind==='cyber'||v.view==='cyber'||['bc','record','hn'].includes(v.key),scope:v.country||v.status});return
    }
    if(a==='ack'||a==='done'){await commit({kind:a,ref:+b,note:log[+b-1]?.note});return}
    if(a==='withdraw'){await commit({kind:'withdraw',site:selected,service:plan.service});return}
    if(a==='play'&&editing()){msg('Save or close the form before playing the scenario.');return}
    if(a==='play'){detail='';page='Decision';
      if(play)stop();else{
        horizon=0;play=setInterval(()=>{horizon=times[times.indexOf(horizon)+1];if(horizon===180)stop();render()},2200)
      }
    }
    if(a==='jump'){horizon=+b;detail='';page='Decision';}
    if(a==='overview'){$('.opRail').scrollIntoView({block:'start'});return}
    if(a==='checksite'){selected=+b;page='Care';detail=''}
    if(a==='page'){page=b;detail='';pick=false;if(b==='Drill')selected=drills().find(d=>!outcome(d).reply&&!outcome(d).late)?.site??selected}
    if(a==='time'){
      if(detail==='plan'){horizon=+b;timeline();map();$('.opTime.on')?.focus({preventScroll:true});return}
      if(editing()){msg('Finish the form before changing the time.');return}
      horizon=+b;
    }
    if(a==='route'){
      if(page==='Drill'&&drills().some(d=>!outcome(d).reply&&!outcome(d).late)){msg('The receiving desk is fixed during a timed drill.');return}
      selected=+b;if(page!=='Decision'&&page!=='Drill')page='Care';detail=''}
    if(a==='share'||a==='plan'||a==='record'||a==='explain')detail=a;
    if(a==='dismiss')detail='';
    if(a==='care'||a==='exchange'){page=a==='care'?'Care':'Exchange';detail=''}
    if(a==='plus')zoom=Math.min(zoom+.6,4);
    if(a==='minus')zoom=Math.max(zoom-.6,-1.8);
    if(a==='fit')zoom=0;
    if(a==='pick')pick=!pick;
    if(a==='network')layerMode=!layerMode;
    if(a==='cells')showCells=!showCells;
    if(['cells','network','fit','pick','plus','minus'].includes(a)){
      map();timeline();return
    }
    const beforePage=e.target.closest('.opMap,.opTimeline,.opHead');
    render();
    if(a==='time'||a==='jump'){
      $('.opTime.on')?.focus({preventScroll:true});
      if(page==='Decision'&&!detail)$('.opBody').scrollTop=0;
    }
    if(a==='route'&&!beforePage)$('.opTrip.on')?.focus({preventScroll:true});
    if(['explain','record','plan','share'].includes(a))$('[data-op=dismiss]')?.focus({preventScroll:true});
    if((a==='route'&&beforePage)||['plan','record','explain','share','checksite','care','jump','dismiss','page'].includes(a)){
      if(a==='route'&&page==='Decision')$('.opTrip.on')?.scrollIntoView({block:'nearest'});
      else if(matchMedia('(max-width:820px)').matches)$('.opRail').scrollIntoView({block:'start'});
    }
  });
  function sync(){
    if(!$('.sync'))return;
    $('.sync').textContent=(room?(online&&Date.now()-readAt<15000?'Shared':'Out of sync'):'Local')+' · r'+log.length+' · '+utc(now());
    $('.sync').classList.toggle('bad',!!room&&(!online||Date.now()-readAt>=15000))
  }
  function expiryKey(){
    return log.flatMap(e=>[e.expires,e.at+e.ttl*60000,e.at+(e.ttl-horizon)*60000,Date.parse(e.until)]).filter(t=>t<=now()).length
  }
  setInterval(()=>{
    if(!dialog.open||!engine||document.hidden)return;
    sync();tickDrill();if(++cycle%5===0)poll();
    const key=expiryKey();
    if(key!==sync.key&&!editing()){sync.key=key;render()}
  },1000);
  addEventListener('popstate',()=>{if(dialog.open)dialog.close()},true);
  if(location.hash==='#operations')open()
})();
