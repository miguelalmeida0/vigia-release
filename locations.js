// European exercise builder. Keep the existing case intact until routes are reviewed.
(() => {
  const panel=document.createElement('dialog');
  panel.id='locations';
  panel.setAttribute('aria-label','European locations');
  document.body.append(panel);
  const el=q=>panel.querySelector(q);
  const esc=v=>String(v??'').replace(/[<>"'&]/g,x=>'&#'+x.charCodeAt(0)+';');
  const fold=s=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().trim();
  const countries=new Intl.DisplayNames(['en'],{type:'region'});
  const coord=p=>[p.lat,p.lon].map(n=>(+n).toFixed(5)).join(',');
  const shimmer='<div aria-busy="true">'+('<div class="opShimmer"></div>'.repeat(4))+'</div>';
  let direct=false,cache,job=0,choose,cities=[],origin,rows,paths,request,meta,comparison;
  const start=()=>{request?.abort();request=new AbortController();return ++job};
  async function get(url,ms=20000){
    const r=await fetch(url,{signal:AbortSignal.any([request.signal,AbortSignal.timeout(ms)])});
    if(!r.ok)throw Error();
    return r.json()
  }
  const screen=(title,body)=>{
    el('section').innerHTML='<h2>'+esc(title)+'</h2>'+body;
    el('section').scrollTop=0
  };
  window.selectLocation=async (callback,fast=false,context=null)=>{
    direct=fast;
    comparison=context;
    choose=callback;
    panel.innerHTML='<header><b>European operations</b><button aria-label="Close locations" data-geo="exit">×</button></header><section></section>';
    if(direct)el('header b').textContent='Care coverage';
    panel.showModal();
    if(comparison){
      el('header b').textContent='Try other care sites';
      origin=comparison.origin;
      return facilities()
    }
    await search()
  };
  panel.onclose=()=>{job++;request?.abort()};
  panel.onkeydown=e=>e.stopPropagation();
  async function search(){
    const id=start();
    screen('Choose an origin','<input type="search" aria-label="City or coordinates" placeholder="City, country or latitude, longitude"><div class="geoList"></div><footer>GeoNames · CC BY 4.0 · Coordinates sent to public mapping services when assessing a location. Use exercise locations only.</footer>');
    const input=el('input'),list=el('.geoList');
    input.focus();
    function show(){
      const q=fold(input.value),pair=q.split(/[,\s]+/).map(Number);
      if(pair.length===2&&pair.every(Number.isFinite)&&!q.endsWith(',')){
        const [lat,lon]=pair;
        cities=lat>=32&&lat<=82&&lon>=-32&&lon<=69?[{lat,lon,name:coord({lat,lon}),country:'Coordinate'}]:[]
      }else{
        const results=(cache||[]).filter(p=>q?q.split(/\s+/).every(t=>p.key.includes(t)):['London','Oslo','Paris','Warsaw','Lisbon','Kyiv','Athens','Bucharest'].includes(p.name));
        const score=p=>p.local===q?0:p.local.startsWith(q)?1:2;
        cities=results.sort((a,b)=>score(a)-score(b)).slice(0,40)
      }
      list.innerHTML=cities.map((p,i)=>'<button data-geo="city" data-i="'+i+'"><span>'+esc(p.name)+'<small>'+esc(p.country)+'</small></span><small>'+coord(p)+'　→</small></button>').join('')||'<p>Try another name or enter coordinates within 32–82° N and 32° W–69° E.</p>';
      list.scrollTop=0
    }
    input.oninput=()=>{if(cache||/^[0-9]/.test(input.value))show()};
    input.onkeydown=e=>{if(e.key==='Enter'&&cities.length===1)list.querySelector('button').click()};
    list.innerHTML=shimmer;
    try{
      if(!cache){
        const data=await get('cities.json');
        if(id!==job)return;
        const names={};
        cache=data.map(([name,code,lat,lon,aliases])=>{
          const country=names[code]??=countries.of(code);
          return {name,country,code,lat,lon,local:fold(name),key:fold([name,country,code,aliases].join(' '))}
        })
      }
      show()
    }catch{if(id===job)list.innerHTML='<p>City index unavailable. Enter coordinates or run the included server.</p>'}
  }
  const back=()=>comparison?'<button data-geo="exit">← Return to current plan</button>':'<button data-geo="search">← Change origin</button>';
  async function facilities(radius=25){
    const id=start();
    el('section').onchange=null;
    screen(origin.name,back()+'<p>Checking care directories within '+radius+' km</p>'+shimmer);
    try{
      const data=await get('/api/hospitals/around/'+coord(origin)+'/'+radius,35000);
      if(id!==job)return;
      const d=h=>111.2*Math.hypot(h.lat-origin.lat,(h.lon-origin.lon)*Math.cos(origin.lat*Math.PI/180));
      const rank=h=>h.category==='Urgent care'?1:h.category==='Clinic'||/dent[aá]|tannlege|laborat|plastik|sykehjem|ambulatório|walk.in|consultas externas|análises|^hospital$/i.test(h.name)?3:h.emergency==='yes'?0:2;
      rows=data.items.filter(h=>!h.referenceOnly&&['Hospital','Clinic','Urgent care'].includes(h.category||'Hospital')&&d(h)<=radius)
        .map(h=>({...h,country:h.country||origin.code,d:d(h)})).sort((a,b)=>Number(a.d>7)-Number(b.d>7)||rank(a)-rank(b)||a.d-b.d);
      const suggested=[];
      for(const h of rows){
        if(comparison?.ids.includes(h.id))continue;
        if(suggested.length>=4)break;
        if(h.d>7||rank(h)>2||suggested.some(s=>s.id===h.id||111.2*Math.hypot(s.lat-h.lat,(s.lon-h.lon)*Math.cos(h.lat*Math.PI/180))<.32))continue;
        suggested.push(h)
      }
      meta={radius,checked:data.at,sources:data.sources||[]};
      const context=comparison?'<p>'+esc(comparison.summary)+'</p><p>Keep this start point and checkpoint. The initial selection excludes sites in your current plan.</p>':'<button data-geo="coverage">Compare population coverage →</button>';
      screen(origin.name,back()+context+'<p>'+rows.length+' candidate sites within '+radius+' km · Partial directory<br>Select up to four. Check the service and entrance with each site.</p>'+
        '<div class="geoList">'+rows.map((h,i)=>'<label><input type="checkbox" value="'+i+'" '+(suggested.includes(h)?'checked':'')+'><span>'+esc(VigiaNames.name(h))+'<small>'+(comparison?.ids.includes(h.id)?'In current plan · ':'')+esc(h.authority||h.category||'Hospital')+' · '+h.d.toFixed(1)+' km · Emergency tag '+esc(h.emergency||'unknown')+'</small></span></label>').join('')+'</div>'+
        (radius===25?'<button data-geo="expand">Search 50 km</button>':'')+
        (rows.length?'<button class="geoMain" data-geo="paths">Model selected routes</button>':'')+
        '<footer>'+esc(meta.sources.join(' · '))+' · OSRM driving estimates. No intake or road clearance implied.</footer>');
      el('section').onchange=()=>{
        const n=panel.querySelectorAll('input:checked').length;
        for(const box of panel.querySelectorAll('input'))box.disabled=!box.checked&&n>=4;
        el('.geoMain').disabled=!n;el('.geoMain').textContent=n?'Model '+n+' route'+(n===1?'':'s'):'Select a site'
      };
      if(rows.length)el('section').onchange()
    }catch{if(id===job)screen(origin.name,back()+'<p>Care lookup unavailable. Coverage is unknown.</p><button data-geo="retry">Retry</button>')}
  }
  async function route(){
    const targets=[...panel.querySelectorAll('input:checked')].map(b=>rows[b.value]);
    const id=start();
    paths=[];
    screen(origin.name,'<button data-geo="sites">← Choose sites</button><div class="geoList">'+targets.map(h=>'<div>'+esc(VigiaNames.name(h))+'<small class="opShimmer">Queued</small></div>').join('')+'</div><footer role="status">Checking road paths…</footer>');
    for(const [i,h] of targets.entries()){
      if(id!==job)return;
      const label=panel.querySelectorAll('.geoList small')[i];
      label.textContent='Routing…';
      try{
        const r=await get('/api/ops/journey/'+coord(origin)+'/'+coord(h));
        if(id!==job)return;
        if(!r.line?.length||!Number.isFinite(r.minutes)||!Number.isFinite(r.snap))throw Error();
        const status=comparison?comparison.check(r):r.snap+' m endpoint gap';
        paths.push({...r,h});
        label.textContent=r.minutes+' min · '+r.km+' km · '+status
      }catch{label.textContent='No route returned · excluded'}
      label.className='';
      if(i+1<targets.length)await new Promise(resolve=>setTimeout(resolve,1050))
    }
    if(id!==job)return;
    el('footer').textContent=paths.length+' of '+targets.length+' routes returned. '+(comparison?
      'Opening a new local scenario keeps your inputs. Site checks and team history stay in the original case. You can reopen it from Team access.':
      'The checkpoint and closure are hypothetical. Switching keeps one previous case.');
    if(paths.length)el('section').insertAdjacentHTML('beforeend','<button class="geoMain" data-geo="open">Open scenario →</button>')
  }
  panel.onclick=e=>{
    const b=e.target.closest('button');
    if(!b)return;
    switch(b.dataset.geo){
      case 'exit':panel.close();break;
      case 'search':search();break;
      case 'city':origin=cities[b.dataset.i];if(direct){panel.close();choose(origin)}else facilities();break;
      case 'coverage':panel.close();VigiaCoverage.open({title:origin.name+' · '+origin.country,countryCode:origin.code,origin:[origin.lon,origin.lat]});break;
      case 'expand':facilities(50);break;
      case 'retry':facilities();break;
      case 'sites':facilities(meta.radius);break;
      case 'paths':route();break;
      case 'open':panel.close();choose({countryCode:origin.code,title:comparison?origin.name:origin.name+' · '+origin.country,origin:[origin.lon,origin.lat],routes:paths,at:paths[0].at,directory:meta});break
    }
  }
})();
