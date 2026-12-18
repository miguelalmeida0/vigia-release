// A read-only investigation. No team, account, manual capacity or exercise step needed.
(() => {
  const panel=document.createElement('dialog');
  panel.id='coverage';panel.setAttribute('aria-label','Care coverage');
  document.body.append(panel);
  const $=s=>panel.querySelector(s);
  const esc=v=>String(v??'').replace(/[<>"'&]/g,x=>'&#'+x.charCodeAt(0)+';');
  const fmt=n=>n.toLocaleString('en-GB');
  const signed=n=>n>0?'+'+fmt(n):fmt(n);
  const pct=(n,total)=>Math.round(n*1000/total)/10+'%';
  const stamp=t=>t?String(t).slice(0,16).replace('T',' '):'Undated';
  const point=([x,y])=>y.toFixed(5)+','+x.toFixed(5);
  const button=(key,title,on=false,cls='')=>'<button type="button" class="'+cls+(on?' active':'')+'" data-cover="'+key+'">'+title+'</button>';
  const colors=['#62daf9','#d0adff'],modeColors={gained:'#50dfb3',lost:'#ff9878',same:'#93b5d3',outside:'#74838f'};
  const world=([lon,lat])=>[(lon+180)/360,.5-Math.asinh(Math.tan(lat*Math.PI/180))/(2*Math.PI)];
  let excluded=[],area,raw,network,ranking,solution,worker,controller,token=0,mode='served',radius=5,anchor=-1,
    local=false,emergency=false,cut=false,view='reach',cell=-1,zoom=1,roads=[],isReference=false;
  const name=h=>local?h.name:VigiaNames.name(h);
  const entry=i=>network.sites[i];
  const matches=(s,n)=>s.ids.filter(i=>entry(i).values[n]<=radius).length;
  function difference(n){
    const target=mode==='served'?1:2;
    const before=matches(ranking.nearest,n)>=target,after=matches(solution,n)>=target;
    return before?(after?'same':'lost'):after?'gained':'outside';
  }
  const limits=[3,5,8,12];
  const resize=new ResizeObserver(()=>{if(network&&solution&&panel.open&&$('.cvPlot'))map()});
  function reset(){
    watchLoading.disconnect();token++;worker?.terminate();controller?.abort();resize.disconnect();
    network=null;ranking=null;solution=null;cell=-1;roads=[];zoom=1;
  }
  panel.onclose=()=>{reset();if(location.hash==='#coverage')history.replaceState(null,'',location.pathname+'#live')};
  window.addEventListener('popstate',()=>{if(panel.open)panel.close()});
  panel.onkeydown=e=>{
    e.stopPropagation();
    if(e.target.matches('[data-cell]')&&(e.key===' '||e.key==='Enter')){e.preventDefault();inspect(+e.target.dataset.cell)}
  };
  function shell(){
    panel.innerHTML='<div class="cvHead">'+button('home','‹ &nbsp; Vigia',false,'cvHome')+'<b>Care coverage</b>'+button('area','Change area')+'<span></span>'+button('names',local?'English names':'Local names')+button('export','Export ↓')+button('close','×',false,'cvExit')+'</div><div class="cvMain"></div>';
    $('.cvExit').setAttribute('aria-label','Close coverage');
    $('[data-cover=export]').disabled=true;
  }
  // A decorative isometric study, never a layer in the geographic comparison.
  // Local coordinates keep both animated paths on the streets and over the bridge.
  function cityStudy(){
    const project=([x,y,z=0])=> [+(500+.94*(x-y)).toFixed(2),+(65+.47*(x+y)-z).toFixed(2)];
    const line=points=>'M'+points.map(project).join('L');
    const fill=(points,c,attrs='')=>'<path d="'+line(points)+'Z" fill="'+c+'" '+attrs+'/>';
    const path=(d,c,w,attrs='')=>'<path d="'+d+'" stroke="'+c+'" stroke-width="'+w+'" fill="none" '+attrs+'/>';
    const rect=(x,y,w,h,z=0)=>[[x,y,z],[x+w,y,z],[x+w,y+h,z],[x,y+h,z]];
    const slab=(x,y,w,h,z,d,tones)=>{
      const [a,b,c,e]=rect(x,y,w,h,z), [A,B,C,E]=rect(x,y,w,h,z+d);
      return fill([B,C,c,b],tones[2])+fill([C,E,e,c],tones[1])+fill([A,B,C,E],tones[0]);
    };
    const defs='<defs>'+
      '<linearGradient id="cvWater" x2="0.5" y2="1"><stop stop-color="#15354b"/><stop offset="1" stop-color="#256482"/></linearGradient>'+
      '<linearGradient id="cvLand" x2=".28" y2="1"><stop stop-color="#253f53"/><stop offset="1" stop-color="#14293b"/></linearGradient>'+
      '<linearGradient id="cvWall" x2="0" y2="1"><stop stop-color="#52778d"/><stop offset="1" stop-color="#2a445a"/></linearGradient>'+
      '<linearGradient id="cvShadow" x2="0" y2="1"><stop stop-color="#07111b"/><stop offset="1" stop-color="#0e1a24"/></linearGradient></defs>';
    const base=slab(0,0,460,460,-23,23,['url(#cvLand)','#203649','#15293b'])+
      path(line(rect(0,0,460,460))+'Z','#51778e',1.3);
    const river=[[183,0],[183,72],[208,115],[211,164],[189,213],[173,269],[182,309],[211,351],[211,398],[192,460]];
    const bank=river.map(([x,y])=>[x+53,y]);
    const water=fill(river.concat([...bank].reverse()),'url(#cvWater)')+
      fill([[192,460],[245,460],[245,460,-23],[192,460,-23]],'#174865')+
      [river,bank].map(p=>path(line(p),'#5a899c',1.7)+path(line(p.map(([x,y])=>[x,y,3])),'#83adc4',.6)).join('');
    let shore='',buildings=[];
    for(const [x,y,w,h] of [[15,18,53,70],[85,106,82,56],[17,300,49,85],[278,19,64,55],[405,101,43,64],[264,347,70,97],[351,352,92,91],[94,404,76,44]]){
      shore+=fill(rect(x,y,w,h),'#214345');
    }
    for(const [x,y] of [[197,16],[221,55],[232,128],[250,146],[211,209],[207,291],[202,305],[232,367],[248,379],[224,427]]){
      shore+=path(line([[x,y],[x,y+14]]),'#6bafc8',1.5,'class="cvWake"')+
        path(line([[x+7,y-3],[x+7,y+6]]),'#b2d8e6',1,'class="cvWake"');
    }
    const streets=[[[0,96],[181,96]],[[262,96],[460,96]],[[0,170],[193,170]],[[0,255],[460,255]],[[0,291],[170,291]],
      [[0,392],[202,392]],[[264,86],[264,308],[281,325],[460,325]],[[261,178],[460,178]],[[0,357],[163,357],[184,378]],
      [[76,0],[76,159],[38,197],[38,277]],[[130,9],[130,255]],[[146,255],[146,385]],[[82,291],[82,450]],
      [[275,0],[275,189],[306,220],[306,324]],[[340,0],[340,94]],[[390,0],[390,278],[376,292],[376,323]],
      [[348,325],[348,459]],[[389,362],[460,362]],[[295,410],[460,410]],[[44,49],[157,49]],[[0,126],[70,126]]];
    for(const s of streets){
      const d=line(s);
      shore+=path(d,'#416177',9)+path(d,'#14283a',7.4)+path(d,'#526f83',.85);
    }
    for(const y of [83,255]){
      const x=y===83?170:160,w=y===83?98:94;
      shore+=slab(x,y-7,w,14,-3,3,['#24394a','#112132','#172634']);
      for(const n of [-6,6])shore+=path(line([[x,y+n],[x+w,y+n]]),'#86aaba',1.4);
      if(y===83)shore+=path(line([[125,y],[285,y]]),'#638096',1);
    }
    function tree(x,y,h){
      const [sx,sy]=project([x,y]);
      const shape='<path d="M-1 0v-8" stroke="#71959e" stroke-width="1.5"/><path d="M0 -3C-9 -4 -5 -17 0 -19C5 -17 9 -4 0 -3" fill="#326569"/><path d="M0 -3C-9 -4 -5 -17 0 -19Z" fill="#528d89"/>';
      buildings.push([x+y, '<g transform="translate('+sx+' '+sy+') scale('+h+')">'+shape+'</g>']);
    }
    for(const [x,y,dx,dy,n] of [[14,22,0,13,5],[88,115,13,0,6],[24,305,0,13,6],[58,314,0,13,5],[283,36,12,0,5],[441,105,0,13,5],[275,348,0,14,7],[325,353,0,14,7],[355,386,13,0,7],[357,430,13,0,6],[174,137,0,12,3],[130,406,0,12,4],[33,202,0,14,3],[89,273,12,0,4],[410,240,12,0,3],[280,280,0,14,3],[309,64,12,0,3]]){
      for(let j=0;j<n;j++)tree(x+dx*j,y+dy*j,.73+(j%3)*.14);
    }
    const house=['#7798ae','url(#cvWall)','#20384e'],high=['#6287a5','#375872','#192f46'];
    function block(x,y,w,h,z,tall=false){
      const palette=tall?high:house;
      let s=slab(x,y,w,h,0,z,palette);
      s+=fill(rect(x+2,y+2,w-4,h-4,z),'#4d6e87');
      if(w>16)s+=slab(x+3,y+3,w*.44,h*.48,z,3,['#85a4ba','#435e71','#2f465c']);
      let windows='';
      for(let k=5;k<z-2;k+=7){
        windows+=line([[x+3,y+h,k],[x+w-3,y+h,k]])+line([[x+w,y+3,k],[x+w,y+h-3,k]]);
      }
      s+=path(windows,'#0e2336',2.4);
      if(z>22)s+=path(line([[x+3,y+h,z-6],[x+w*.48,y+h,z-6]]),'#9ecadb',2);
      buildings.push([x+y+w+h,s]);
    }
    for(const row of [[40,59,25,24,20],[83,10,19,31,42],[107,12,13,28,21],[88,58,27,24,54],[141,14,19,27,17],[143,62,25,25,29],
      [13,104,27,14,29],[17,139,27,21,15],[50,102,17,17,16],[145,133,19,22,19],[143,187,24,34,41],[144,229,17,13,17],
      [19,184,11,26,24],[7,267,37,11,20],[53,267,22,13,10],[98,307,31,22,33],[92,338,28,11,16],[17,417,21,21,23],[44,408,26,35,18],
      [112,366,24,15,12],[162,328,14,21,31],[151,402,30,29,15],[295,10,22,18,18],[355,22,25,45,57],[403,46,22,35,62],[432,56,17,22,28],
      [284,116,17,43,55],[411,196,23,26,32],[443,188,12,21,14],[355,188,22,32,28],[320,193,23,39,39],[280,206,16,28,23],
      [316,266,20,19,22],[405,270,24,27,14],[434,275,14,19,24],[294,356,23,35,13],[367,339,29,14,16],[418,338,23,16,23],
      [388,398,33,8,7],[286,419,25,19,9]]){
      block(...row,row[4]>=30);
    }
    function hospital(x,y,ink,dark,cl){
      const wall=['#c5dae9','#88abbf','#4b728c'];
      let s=slab(x-10,y-4,82,63,0,4,['#68889d','#335268','#2b495e'])+
        slab(x,y,58,41,4,70,wall)+slab(x+45,y+11,21,35,4,36,wall);
      for(let z=12;z<74;z+=9){
        s+=path(line([[x+3,y+41,z],[x+55,y+41,z]]),'#274860',4);
        s+=path(line([[x+58,y+2,z],[x+58,y+38,z]]),'#152e45',4);
        if(z<40)s+=path(line([[x+47,y+46,z],[x+63,y+46,z]]),'#2b495c',4);
      }
      s+=slab(x-2,y-2,62,45,74,3,['#d5eafa',dark,'#426180'])+fill(rect(x+3,y+3,52,35,77.1),'#6a8da4')+
        slab(x+5,y+5,16,27,77.2,6,wall)+slab(x+10,y+40,26,9,4,65,[ink,dark,'#2c4b65']);
      const plus=[[6,0],[12,0],[12,6],[18,6],[18,12],[12,12],[12,18],[6,18],[6,12],[0,12],[0,6],[6,6]];
      const face=plus.map(([a,b])=>[x+14+a,y+49,64-b]);
      s+=fill(face,'#fff','class="cvCross '+cl+'"');
      for(const n of [15,22,29])s+=path(line([[x+n,y+49,15],[x+n,y+49,36]]),ink,2.7);
      s+=slab(x+7,y+43,34,12,13,3,[ink,'#abcad7',dark])+fill(rect(x+14,y+50,16,15,4),ink);
      s+=fill(plus.map(([a,b])=>[x+28+a,y+11+b,78]),'#ecfaff');
      buildings.push([x+y+105,s]);
    }
    hospital(54,188,'#71e6ff','#087997','cvBlue');
    hospital(314,109,'#d7c1ff','#7757c1','cvViolet');
    const origin=[300,325,1];
    const route=(r,c,k)=>{
      const d=line([origin,...r]);
      return path(d,'#071a2b',10)+path(d,c,5)+path(d,'#f8feff',4,'pathLength="100" class="cvTravel '+k+'"');
    };
    const routes=route([[264,325,1],[264,255,1],[76,255,1],[76,241,1]],'#5ad4f7','cvBlue')+
      route([[376,325,1],[376,292,1],[390,278,1],[390,178,1],[336,178,1],[336,162,1]],'#b99aff','cvViolet');
    const [ox,oy]=project(origin);
    const mark='<g transform="translate('+ox+' '+oy+')"><g class="cvPin"><path fill="#f3fbff" d="M0 0C-3 -7 -15 -17 -15 -26A15 15 0 0 1 15 -26C15 -17 3 -7 0 0"/><path fill="#1c516d" d="M-6 -26a6 6 0 1 0 12 0a6 6 0 1 0 -12 0"/></g></g>';
    return '<svg class="cvStudy" aria-hidden="true" focusable="false" viewBox="0 0 1000 565" stroke-linecap="round" stroke-linejoin="round">'+defs+
      '<g class="cvCity">'+base+water+shore+routes+buildings.sort((a,b)=>a[0]-b[0]).map(b=>b[1]).join('')+mark+'</g></svg>';
  }
  // Preserve the same animation while the three independent requests settle.
  const stages=['Care directory','Road network','Population estimates'];
  const checkmark='<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8l4 4 8-8" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function wait(step){
    if(!$('.cvWait')){
      const bones=(...widths)=>widths.map(w=>'<i style="--span:'+w+'%"></i>').join('');
      $('.cvMain').innerHTML='<div class="cvWait"><div class="cvStage">'+
        '<div class="cvBackdrop"><div class="cvTitle"><h2></h2></div><div class="cvScene">'+cityStudy()+
        '<div class="cvCaption" role="status"></div></div></div>'+
        '<div class="cvReplica cvGhost" aria-hidden="true"><div>'+bones(30,65,84,38)+'</div><div>'+[64,51].map(w=>'<div class="cvGhostRoute">'+bones(7,w,14)+'</div>').join('')+'</div></div></div>'+
        '<aside class="cvAside"><h2>Calculating care coverage</h2><ul class="cvChecks" aria-live="polite">'+
        stages.map((s,i)=>'<li data-step="'+i+'">'+s+'<span>Checking</span></li>').join('')+'</ul>'+
        '<div class="cvGhost cvSummary" aria-hidden="true"><div>'+bones(49,49)+'</div><div>'+bones(23,23,23,23)+'</div><section>'+bones(34,56,94,83)+'</section>'+
        [74,56,70].map(w=>'<div class="cvGhostRoute">'+bones(w,14)+'</div>').join('')+'</div></aside></div>';
      watchLoading.observe($('.cvWait'));
    }
    $('.cvWait h2').textContent=area.title||area.city||'Finding area';
    $('.cvCaption').textContent=step;
    $('[data-cover=export]').disabled=true;
  }
  function stageState(n,state){
    const row=$('[data-step="'+n+'"]');
    if(!row)return;
    row.dataset.state=state;
    const pending=panel.querySelectorAll('.cvChecks li:not([data-state])');
    if(pending.length===1) $('.cvCaption').textContent=[
      'Checking the care directory…','Checking the road network…','Checking population estimates…'
    ][+pending[0].dataset.step];
    row.querySelector('span').innerHTML=state==='ready'?checkmark+'Ready':state==='saved'?'Saved data':'No data';
  }
  const watchLoading=new IntersectionObserver(([e])=>{
    if(e.target.isConnected)e.target.classList.toggle('cvStill',!e.isIntersecting);
  });
  document.addEventListener('visibilitychange',()=>$('.cvWait')?.classList.toggle('cvHidden',document.hidden));
  function fail(text){
    watchLoading.disconnect();
    $('.cvMain').innerHTML='<div class="cvFail"><small>CARE COVERAGE</small><h2>'+esc(area?.title||'Location')+'</h2><p>'+esc(text)+'. Coverage is unknown for this selection.</p>'+button('retry','Try again')+' '+button('area','Choose another area')+'</div>';
    $('[data-cover=export]').disabled=true;
  }
  async function get(url,ms=38000){
    const r=await fetch(url,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(ms)])});
    if(!r.ok)throw Error('Request failed');return r.json();
  }
  function pick(){
    window.selectLocation(o=>open({title:o.name+' · '+o.country,origin:[o.lon,o.lat],countryCode:o.code}),true);
  }
  async function open(next){
    reset();const id=token;
    controller=new AbortController();area=next;raw=null;isReference=false;
    excluded=[];mode='served';radius=5;anchor=-1;emergency=false;cut=false;view='reach';
    if(!panel.open)panel.showModal();
    else if(location.hash==='#coverage'&&next.countryCode){
      const url=new URL(location.href);
      url.searchParams.set('city',next.title.split(' · ')[0]);history.replaceState(null,'',url);
    }
    shell();wait('Finding care sites and nearby roads…');
    try{
      if(next.city){
        const places=await get('cities.json');
        if(token!==id)return;
        const city=places.find(r=>r[0].toLowerCase()===next.city.toLowerCase());
        if(!city)return fail('Choose a city from the European index');
        area={title:city[0]+' · '+new Intl.DisplayNames(['en'],{type:'region'}).of(city[1]),countryCode:city[1],origin:[city[3],city[2]]};
        wait('Finding care sites and nearby roads…');
      }
      const coord=point(area.origin),pt=area.origin.slice().reverse().map(v=>v.toFixed(4)).join(',');
      const stored=area.data;
      // Use current public sources first. The portable exercise is always explicitly identified.
      async function track(request,index,valid,saved){
        const result=await Promise.resolve(request).catch(()=>null);
        if(id===token)stageState(index,valid(result)?'ready':saved?'saved':'unavailable');
        return result;
      }
      const [directory,graph,cells]=await Promise.all([
        track(get('/api/hospitals/around/'+coord+'/25'),0,r=>r?.items?.length,area.routes?.length),
        track(stored?.ways?.length&&!area.reference?stored:get('/api/ops/surface/'+pt,62000),1,r=>r?.ways?.length,area.reference&&stored?.ways?.length),
        track(stored?.cells?.length?stored.cells:get('/api/ops/cells/'+pt),2,r=>r?.length,area.reference&&stored?.cells?.length)
      ]);
      if(token!==id)return;
      const fallback=area.reference&&stored;
      if(!graph?.ways?.length&&!fallback)return fail('No usable road network was returned');
      if(!cells?.length&&!fallback)return fail('No resident estimates were returned');
      if(!directory?.items?.length&&!area.routes?.length)return fail('No care sites returned by the directory');
      isReference=!!(fallback&&(!graph?.ways?.length||!directory?.items?.length));
      const data=graph?.ways?.length?graph:stored;
      const suspended=area.excluded||[];
      const source=directory?.items?.length?directory.items:area.routes.map(r=>r.h);
      const sites=source.filter(h=>['Hospital','Urgent care'].includes(h.category||'Hospital')&&
        !h.referenceOnly&&h.emergency!=='no'&&h.name&&!/^(hospital|clinic|лікарня|больница)$/iu.test(h.name.trim())&&!suspended.includes(h.id)&&
        !/vet[eé]rin|dental|dentist|stomatol|consultas externas|ambulatório|laborat|rehabilitation|управління|адміністрац|стоматолог|відділення|харчоблок|лабораторія|відпочинку|хоспіс|охорони здоров|аптека|пластичної|администрац|лікувальний пляж|будинок відпочинку|база відпочинку|господарчій блок/i.test(h.name))
        .map(h=>({...h,country:h.country||area.countryCode}));
      if(!sites.length)return fail('No candidate hospitals or urgent care sites in this sample');
      raw={vertices:data.vertices,ways:data.ways,at:data.at||area.at,origin:area.origin,cells:cells||stored?.cells,sites,
        directoryAt:directory?.base||directory?.at||area.at,sources:directory?.sources?.join(' · ')||'Selected case sites only'};
      solve();
    }catch{if(token===id)fail('The area could not be calculated')}
  }
  let reopenSettings=false;
  function solve(){
    reopenSettings=!!$('.cvSettings')?.open;
    network=null;solution=null;anchor=-1;cell=-1;roads=[];zoom=1;resize.disconnect();
    worker?.terminate();
    const recheck=!$('.cvWait');
    wait('Comparing road distances to care sites…');
    if(recheck)stages.forEach((_,i)=>stageState(i,'saved'));
    const blob=new Blob([reachNetwork.toString(),'\n(',reachWorker.toString(),')()'],{type:'text/javascript'});
    const url=URL.createObjectURL(blob);
    worker=new Worker(url);URL.revokeObjectURL(url);
    const current=worker;
    worker.onerror=()=>{if(current===worker)fail('The local calculation could not finish')};
    worker.onmessage=({data})=>{
      if(current!==worker||!panel.open)return;
      if(data.error)return fail(data.error);
      if(data.result){
        network=data.result;network.footprints=network.cells.map(footprint);
        build();rank();return;
      }
      if(data.cell===cell&&data.ids.join()===solution?.ids.join()){roads=data.paths;map()}
    };
    worker.postMessage({vertices:raw.vertices,ways:raw.ways,cells:raw.cells,origin:raw.origin,sites:raw.sites,cut:cut?area.pin:null});
  }
  function build(){
    watchLoading.disconnect();
    // Keep the original SVG mounted and its animation clock running until streets paint.
    const host=$('.cvBackdrop');
    $('.cvWait').className='cvResults';
    $('.cvCaption').textContent='Drawing the street map…';
    host.className='cvMap';
    if(cut||isReference) $('.cvTitle').insertAdjacentHTML('beforeend',cut?
      '<small>CHECKPOINT SIMULATION</small>':'<small>SAVED REFERENCE</small>');
    host.insertAdjacentHTML('afterbegin','<div class="cvBase"></div><svg class="cvPlot" role="group" aria-label="Select a shaded area to compare road distances. Use the arrow keys to move between areas."></svg>');
    host.insertAdjacentHTML('beforeend','<div class="cvZoom">'+button('plus','+')+button('minus','−')+button('fit','Fit')+'</div><div class="cvLegend"></div><div class="cvCredits"><span></span>OpenFreeMap · © OpenStreetMap · GHSL 2025</div>');
    $('.cvReplica').outerHTML='<section class="cvProbe"></section>';
    $('.cvAside').replaceChildren();
    $('[data-cover=plus]').setAttribute('aria-label','Zoom in');
    $('[data-cover=minus]').setAttribute('aria-label','Zoom out');
    $('[data-cover=fit]').setAttribute('aria-label','Fit study area');
    resize.observe($('.cvMap'));
  }
  function rank(){
    ranking=reachRank(network,radius,mode,anchor,emergency,excluded);
    if(!ranking){
      $('.cvScene')?.remove();solution=null;$('.cvAside').innerHTML='<h2>No eligible sites</h2><p>No matched facility has an emergency tag in this sample.</p>'+button('clear','Show all candidate sites');
      $('.cvPlot').replaceChildren();$('.cvProbe').replaceChildren();$('.cvLegend').replaceChildren();$('[data-cover=export]').disabled=true;return;
    }
    if(mode==='backup'&&ranking.pool.length<2){mode='served';return rank()}
    choose(ranking.rows[0]);
  }
  function choose(row){
    solution=row;roads=[];cell=-1;zoom=1;
    const priority={gained:4,lost:3,same:2,outside:1};
    const best=network.cells.map((p,n)=>({n,group:priority[difference(n)],pop:p[2]})).sort((a,b)=>b.group-a.group||b.pop-a.pop)[0];
    $('[data-cover=export]').disabled=false;
    sidebar();inspect(best.n);
  }
  function inspect(n){
    cell=n;roads=[];probe();map();
    worker.postMessage({query:{cell,ids:solution.ids}});
  }
  // Distances are approximate. Never round a site over the limit down to it.
  function km(n){
    if(!Number.isFinite(n))return 'No route found';
    if(n>radius&&+n.toFixed(1)===radius)return '>'+radius+' km';
    if(n>0&&n<.1)return '<0.1 km';
    return n.toFixed(1)+' km';
  }
  const siteCount=count=>count===1?'1 site':count+' sites';
  const qualification=()=>mode==='backup'?'Both sites within '+radius+' km':'At least one site within '+radius+' km';
  const which=()=>mode==='backup'?'both sites':'at least one site';
  function comparison(n){
    const from=matches(ranking.nearest,n),to=matches(solution,n);
    const roadsFor=r=>r.ids.map(i=>entry(i).values[n]);
    const before=roadsFor(ranking.nearest),after=roadsFor(solution);
    const noLink=after.some(v=>!Number.isFinite(v));
    const one=solution.ids.length===1;
    const headline=to===0?(noLink?'No sampled route within ':one?'Selected site beyond ':'Neither selected site within ')+radius+' km by road':
      (to===2?'Both sites':one?'Site':'One site')+' within '+radius+' km by road';
    const shortest=arr=>esc(km(Math.min(...arr)));
    const desc=mode==='backup'?
      'Sites within '+radius+' km':one?'Road distance':'Shortest road distance';
    const pairDistance=(arr,num)=>mode==='backup'?siteCount(num):shortest(arr);
    const details=one?desc+' · '+shortest(after):
      desc+'<br><span>Nearest pair <b>'+pairDistance(before,from)+'</b></span> <span>Selected pair <b>'+pairDistance(after,to)+'</b></span>';
    return {headline,details,from,to};
  }
  function probe(){
    const p=network.cells[cell],group=difference(cell);
    const {headline,details}=comparison(cell);
    const rows=solution.ids.map((i,k)=>{
      const v=entry(i),d=v.values[cell];
      const connector=Math.round(v.offset*1000);
      return '<div class="cvRoute"><i style="--ink:'+colors[k]+'">'+'AB'[k]+'</i><div><b title="'+esc(v.h.name)+'">'+esc(name(v.h))+'</b><small>'+esc(v.h.authority||v.h.category||'Directory listing')+(connector?' · '+connector+' m from mapped road':'')+'</small></div><strong style="color:'+(d<=radius?colors[k]:'#ffac88')+'">'+esc(km(d))+'</strong></div>';
    }).join('');
    const text=group==='outside'?'#bccbd8':group==='same'?'#bae1ff':modeColors[group];
    $('.cvProbe').innerHTML='<div class="cvReading" aria-live="polite"><small>Selected area</small><h3>'+fmt(p[2])+' residents</h3>'+
      '<strong style="color:'+text+'">'+headline+'</strong><details class="cvCompareDist"><summary>Compare distances</summary>'+details+'</details></div>'+
      '<section class="cvRoutes"><div class="cvRouteLabel">Selected '+(solution.ids.length===1?'site':'pair')+' · road distance from area centre</div>'+rows+
      '<div class="cvVerify">'+(cut?'Driving estimates cannot include this simulated closure.':button('check','Check driving routes'))+'</div></section>';
  }
  function selectChange(group){
    const options=network.cells.map((p,n)=>({n,pop:p[2]})).filter(x=>difference(x.n)===group)
      .sort((a,b)=>b.pop-a.pop);
    if(!options.length)return;
    const ix=options.findIndex(x=>x.n===cell);
    view='difference';zoom=1;
    inspect(options[(ix+1)%options.length].n);
    const toggle=$('[data-cover=map]');
    if(toggle)toggle.textContent='Show sites in range';
    $('.cvMain').scrollTop=0;
    $('.cvPlot [tabindex="0"]')?.focus({preventScroll:true});
  }
  function coverageSummary(summary,net,gain,loss,swap){
    const {nearest,total}=ranking;
    const single=nearest.ids.length===1;
    const baseline=nearest.ids.map(i=>esc(name(entry(i).h))).join(' and ');
    const delta=(key,title,count)=>'<span>'+ (count?button('show:'+key,title+'<svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14"><path fill="none" stroke="currentColor" stroke-width="1.5" d="M4 12l8-8M5 4h7v7"/></svg>'):title)+'<b>'+fmt(count)+'</b></span>';
    return '<section class="cvScore"><small>'+summary.toUpperCase()+'</small><div aria-live="polite"><strong>'+fmt(solution[mode])+'</strong><b>'+pct(solution[mode],total)+'</b></div>'+
      '<p>of '+fmt(total)+' mapped residents can reach '+(single?'this site':which())+' within <strong>'+radius+' km by road</strong>.</p>'+
      '<div class="cvBar" aria-hidden="true"><i style="width:'+pct(solution[mode],total)+'"></i>'+(single?'':'<b style="left:'+pct(nearest[mode],total)+'"></b>')+'</div>'+
      (single?'<p>Only one site qualifies. Include more sites to compare pairs.</p>':
      '<details class="cvChange" '+(view==='difference'?'open':'')+'><summary>Compare with nearest pair <b>'+signed(net)+'</b></summary>'+
      '<details class="cvBaseline"><summary>Nearest pair <b>'+fmt(nearest[mode])+' residents</b></summary><p>'+baseline+' are closest to the search point in a straight line. The white mark on the bar shows how many residents meet the same road distance limit with that pair.</p></details>'+

      '<div class="cvDelta">'+delta('gained','In range only with the selected pair',gain)+delta('lost','In range only with the nearest pair',loss)+'</div>'+
      '<div class="cvBetween cvNet"><span>Net change in residents in range</span><strong style="color:'+(net<0?'#ffa789':'#a0dcff')+'">'+signed(net)+'</strong></div>'+swap+'</details>')+'<small class="cvLimit">Road access only. Services and capacity are unverified.</small></section>';
  }
  function sidebar(){
    const {nearest,rows,pool,frontier}=ranking;
    const net=solution[mode]-nearest[mode];
    let gain=0,loss=0;
    network.cells.forEach((v,i)=>{const d=difference(i);if(d==='gained')gain+=v[2];if(d==='lost')loss+=v[2]});
    const names=r=>r.ids.map(i=>esc(name(entry(i).h))).join(' + ');
    const pair=(r,k,tag)=>button(k,'<span><small>'+tag+'</small>'+names(r)+'</span><b>'+fmt(r[mode])+'</b>',solution.ids.join()===r.ids.join(),'cvPair');
    const all=network.sites.length;
    const tagged=network.sites.filter((s,i)=>s.h.emergency==='yes'&&!excluded.includes(i)).length;
    const chosen=rows.findIndex(r=>r.ids.join()===solution.ids.join());
    const safest=frontier.at(-1), retained=rows[safest];
    const tradeoff=frontier.length>1;
    const protection=retained.lost?'Keep the most existing coverage':'Keep all covered areas';
    const switchBack=chosen===safest;
    const other=switchBack?rows[0]:retained;
    const label=switchBack?'Show highest coverage':protection;
    const consequence=other.lost?fmt(other.lost)+' in range only with the nearest pair':'Every area covered by the nearest pair stays in range';
    const swap=tradeoff?button('pair:'+(switchBack?0:safest),'<span><b>'+label+'</b><small>'+fmt(other[mode])+' residents in range<br>'+consequence+'</small></span><svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18"><path fill="none" stroke="currentColor" stroke-width="1.5" d="M2 9h13M10 3l6 6-6 6"/></svg>',false,'cvRetain'):'';
    const summary=chosen===safest&&tradeoff?(retained.lost?'Most existing coverage kept':'All covered areas kept'):chosen<0?'Nearest to search point':chosen===0?(anchor>=0?'Best with fixed site':'Highest coverage'):'Alternative '+(chosen+1);
    const opts=[[-1,'Any site'],...pool.map(i=>[i,name(entry(i).h)])];
    const body=$('.cvAside'),scroll=body.scrollTop;
    const compareOpen=body.querySelector('.cvChange')?.open;
    const editsOpen=reopenSettings || body.querySelector('.cvSettings')?.open;
    reopenSettings=false;
    body.innerHTML='<h2>'+(pool.length>1?'Which two sites reach the most people?':'Who can reach this site?')+'</h2>'+
      coverageSummary(summary,net,gain,loss,swap)+
      '<div class="cvCriteria"><b>Maximum road distance</b>'+
      '<div class="cvDistance">'+limits.map(v=>button('radius:'+v,v+' km',v===radius)).join('')+'</div>'+
      '<div class="cvSwitch">'+button('served','At least one site',mode==='served')+(pool.length>1?button('backup','Both sites',mode==='backup'):'')+'</div>'+
      '</div><div class="cvBetween"><b>Site options</b>'+button('map',view==='difference'?'Show sites in range':'Compare on map')+'</div>'+
      '<div class="cvRows">'+rows.slice(0,3).map((r,i)=>pair(r,'pair:'+i,(i?(i===safest?protection:'Alternative '+(i+1)):'Top match')+(r.ids.join()===nearest.ids.join()?' · nearest to search point':''))).join('')+(safest>2&&retained.ids.join()!==nearest.ids.join()?pair(retained,'pair:'+safest,protection):'')+(rows.slice(0,3).some(r=>r.ids.join()===nearest.ids.join())?'':pair(nearest,'nearest','Nearest to search point'))+'</div>'+
      '<details class="cvSettings" '+(editsOpen?'open':'')+'><summary>Adjust sites and filters</summary>'+
      '<label class="cvCheck"><input type="checkbox" id="cvEmergency" '+(emergency?'checked':'')+(tagged?'':' disabled')+'>'+(tagged?'Only sites tagged for emergency care <span>('+tagged+')</span>':'Emergency care tags unavailable for these sites')+'</label>'+
      '<div class="cvSkip">'+(pool.length>1?solution.ids.map((i,k)=>button('skip:'+i,'Exclude '+'AB'[k])).join(''):'')+(excluded.length?button('restore','Restore '+excluded.length):'')+'</div>'+
      '<div class="cvAnchor"><label for="cvAnchor">Keep one site fixed</label><select aria-label="Keep one site fixed" id="cvAnchor">'+opts.map(([i,text])=>'<option value="'+i+'" '+(anchor===i?'selected':'')+'>'+esc(text)+'</option>').join('')+'</select></div>'+

      (area.pin?'<label class="cvCheck"><input type="checkbox" id="cvCut" '+(cut?'checked':'')+'>Apply simulated checkpoint closure</label>':'')+
      '</details><p>'+siteCount(pool.length)+(pool.length>1?' · '+fmt(rows.length)+' pairs':'')+' evaluated</p>'+
      '<details><summary>Sources &amp; limits</summary><p>'+esc(raw.sources)+' · '+esc(stamp(raw.directoryAt))+'<br>OSM road graph · '+esc(stamp(raw.at))+' UTC<br>GHSL 2025 · 1 km cells</p>'+
      '<p>'+all+' candidates retained from '+network.eligible+' listings within 7 km. Up to 48 nearest named hospital or urgent care listings, excluding negative emergency tags, case suspensions matched by ID, unnamed sites and some non-care labels. Nearby records within 150 m or sharing a road node count once. Tags and names do not establish clinical suitability.</p>'+
      '<p>Resident cell centres within 7 km attach to road nodes within 500 m. Site limit 300 m. The model counts each cell once and includes both straight connectors. '+fmt(network.unknown)+' unmatched residents and '+network.missing+' cells without estimates excluded.</p>'+
      '<p>Major roads only. The sample respects mapped one-way links but misses local roads, some restrictions and current disruptions. A missing path is inconclusive. The map compares estimates for the same population using different sites. A route missing from the sample cannot count toward coverage. In two-site mode, an area can fall below the goal and still be within range of one site. Ties favour keeping existing coverage, then the other access goal and shorter mean distance.</p></details>';
    body.scrollTop=scroll;
    const change=body.querySelector('.cvChange');
    if(change && compareOpen)change.open=true;
    $('#cvAnchor').onchange=e=>{anchor=+e.target.value;rank()};
    $('#cvEmergency').onchange=()=>{emergency=!emergency;anchor=-1;rank()};
    if($('#cvCut'))$('#cvCut').onchange=()=>{cut=!cut;solve()};
  }
  // GHSL population estimates live in 1 km World Mollweide cells. Derive
  // shared corners from the same projection as operations.exposure, not
  // from pixel distances or a convex hull that could bridge unsampled areas.
  function footprint([lon,lat]){
    const a=6378.137*Math.SQRT2,r=Math.PI/180,phi=lat*r;
    let t=phi;
    for(let i=0;i<10;i++)t-=(2*t+Math.sin(2*t)-Math.PI*Math.sin(phi))/(2+2*Math.cos(2*t));
    const x=2*a*Math.cos(t)*lon*r/Math.PI,y=a*Math.sin(t);
    const col=Math.floor(x),row=Math.floor(y);
    // Detached case files can also contain non-grid sample points.
    const grid=Math.abs(x-col-.5)<.004&&Math.abs(y-row-.5)<.004;
    const corner=(u,v)=>{
      const theta=Math.asin(v/a);
      return [u*Math.PI/(2*a*Math.cos(theta)*r), Math.asin((2*theta+Math.sin(2*theta))/Math.PI)/r];
    };
    return [[0,0],[1,0],[1,1],[0,1]].map(([i,j])=>grid?
      corner(col+i,row+j):corner(x+(i-.5)*.62,y+(j-.5)*.62));
  }
  function legendKeys(){
    if(ranking.pool.length===1)return {same:['In range',modeColors.same],outside:['Out of range',modeColors.outside]};
    if(view==='reach')return {2:['Both sites','#c8aeff'],1:['One site','#65cbfa'],0:['No sites',modeColors.outside]};
    return {gained:['Selected pair only',modeColors.gained],lost:['Nearest pair only',modeColors.lost],
      same:['Both pairs',modeColors.same],outside:['Neither pair',modeColors.outside]};
  }
  function coverAreas(xy){
    const layers=new Map(),keys=legendKeys();
    let hitAreas='';
    for(const [n,p] of network.cells.entries()){
      const count=matches(solution,n),change=difference(n);
      const group=view==='difference'||ranking.pool.length===1?change:count;
      const corners=network.footprints[n].map(xy).map(p=>p.join(','));
      const d='M'+corners.join('L')+'Z';
      const [label,color]=keys[group];
      if(!layers.has(group))layers.set(group,{color,paths:[],edges:new Map()});
      const {paths,edges}=layers.get(group);
      paths.push(d);
      corners.forEach((s,i)=>{
        const t=corners[(i+1)%4];
        if(!edges.delete(t+'L'+s))edges.set(s+'L'+t,true);
      });
      const desc=fmt(p[2])+' residents · '+siteCount(count)+' within '+radius+' km by road'+(view==='difference'?' · '+qualification()+': '+label:'')+' · '+point(p);
      hitAreas+='<path d="'+d+'" data-cell="'+n+'" data-change="'+change+'" role="button" aria-pressed="'+(cell===n)+'" aria-label="'+esc(desc)+'" tabindex="'+(cell===n?0:-1)+'"><title>'+esc(desc)+'</title></path>';
    }
    let svg='';
    for(const [group,{color,paths,edges}] of layers){
      const quiet=group==='outside'||group===0;
      const alpha=quiet ? .12 : group==='same' ? .24 : .42;
      svg+='<path class="cvRegion" fill="'+color+'" opacity="'+alpha+'" d="'+paths.join('')+'"/>'+
        '<path fill="none" stroke="'+color+'" stroke-opacity="'+(quiet ? .52 : .94)+'" stroke-width="'+(quiet?1:1.55)+'" d="M'+[...edges.keys()].join('M')+'"/>';
    }
    return svg+hitAreas;
  }
  function map(){
    if(!network||!solution)return;
    const plot=$('.cvPlot'),base=$('.cvBase');
    if(!plot||!base)return;
    const w=base.clientWidth,h=base.clientHeight;
    if(!w||!h)return;
    const focal=network.cells[cell],centre=world(area.origin),target=world(focal);
    const span=Math.min(w-32,Math.max(120,h-(w<610?153:125)))*40075*Math.cos(area.origin[1]*Math.PI/180)/15.4*zoom;
    const left=span*(centre[0]+(target[0]-centre[0])*(1-1/zoom))-w/2;
    const top=span*(centre[1]+(target[1]-centre[1])*(1-1/zoom))-h/2+17;
    const xy=p=>world(p).map((v,i)=>+(v*span-(i?top:left)).toFixed(1));
    const key=[w,h,left,top,span,local].join('/');
    if(base.dataset.key!==key){
      base.dataset.key=key;
      const ready=()=>{
        const scene=base.parentNode?.querySelector('.cvScene');
        if(!scene||scene.dataset.leaving)return;
        if(!scene.animate||matchMedia('(prefers-reduced-motion: reduce)').matches)return scene.remove();
        scene.dataset.leaving='1';
        scene.querySelector('.cvCaption')?.remove();
        const finish=()=>scene.remove();
        scene.animate([{opacity:1},{opacity:0}],{duration:230,easing:'ease-out'}).finished.then(finish,finish);
      };
      VigiaStreets.draw(base,{width:w,height:h,left,top,span,local,
        avoid:[[w*.32,34,w*.32,37],[w-40,89,29,79],[w/2,h-37,w/2,36]],
        firstTile:ready,done:state=>{
        ready();
        if(!panel.open||!base.isConnected||!$('.cvCredits span'))return;
        $('.cvCredits span').textContent=state==='ready'?'':'Map incomplete · ';
      }});
    }
    plot.setAttribute('viewBox','0 0 '+w+' '+h);
    const [ox,oy]=xy(area.origin),[fx,fy]=xy(focal);
    let svg=coverAreas(xy);
    svg+='<path d="M'+ox+' '+(oy-6)+'l6 6-6 6-6-6Z" fill="#fff" stroke="#101c29" stroke-width="2" pointer-events="none"><title>Search point</title></path>';
    if(cut&&area.pin){
      const [x,y]=xy(area.pin);
      svg+='<circle cx="'+x+'" cy="'+y+'" r="9" stroke="#ff9878" fill="#331c17" stroke-width="2"><title>Simulated closure</title></circle>';
    }
    for(const [k,line] of roads.entries()){
      if(!line.length)continue;
      const shape='M'+line.map(xy).join('L'),site=entry(solution.ids[k]);
      svg+='<g pointer-events="none" fill="none" stroke-linejoin="round" stroke-linecap="round"><path d="'+shape+'" stroke="#0b141e" stroke-width="7"/><path d="'+shape+'" stroke="'+colors[k]+'" stroke-width="3.5"/><path class="cvFlow" d="'+shape+'" stroke="#fff" stroke-dasharray="3 28" stroke-width="2"/><path d="M'+xy(focal)+'L'+xy(line[0])+' M'+xy(line.at(-1))+'L'+xy(site.point)+'" stroke="'+colors[k]+'" stroke-dasharray="2 4" stroke-width="2"/></g>';
    }
    svg+='<g pointer-events="none" fill="none" stroke="#fff"><circle class="cvRing" cx="'+fx+'" cy="'+fy+'" r="18"/><circle cx="'+fx+'" cy="'+fy+'" r="6" stroke-width="2.5" fill="#162837"/></g>';
    const used=[];
    for(const [k,i] of solution.ids.entries()){
      const v=entry(i),[x,y]=xy(v.point);
      const clash=used.some(([a,b])=>Math.hypot(a-x,b-y)<36), dy=clash?38:0;
      used.push([x,y]);
      svg+='<g transform="translate('+x+' '+y+')" pointer-events="none"><path d="M0 0v'+dy+'" stroke="'+colors[k]+'"/><circle cy="'+dy+'" r="15" fill="#0b1a25" stroke="'+colors[k]+'" stroke-width="2.5"/><text y="'+(5+dy)+'" text-anchor="middle" fill="'+colors[k]+'" font-size="14" font-weight="700">'+'AB'[k]+'</text></g>';
    }
    const focus=document.activeElement?.hasAttribute('data-cell');
    plot.innerHTML=svg;
    if(focus)plot.querySelector('[data-cell="'+cell+'"]')?.focus({preventScroll:true});
    const compare=view==='difference'&&ranking.pool.length>1;
    const heading=qualification()+' by road'+(compare?' · Pair comparison':'');
    $('.cvLegend').innerHTML='<strong>'+heading+'</strong><div>'+Object.values(legendKeys()).map(([label,color])=>'<span style="--ink:'+color+'">'+label+'</span>').join('')+'</div>';
  }
  async function checkRoutes(){
    const node=$('.cvVerify'),id=token,origin=network.cells[cell].slice(0,2);
    const targets=solution.ids.map(i=>entry(i).h),paths=[];
    node.innerHTML='<small role="status">Checking OSRM…</small><div class="opShimmer"></div>';
    for(const h of targets){
      if(!node.isConnected||id!==token||!panel.open)return;
      try{
        const r=await get('/api/ops/journey/'+point(origin)+'/'+point([h.lon,h.lat]),18000);
        if(!r.line?.length||!Number.isFinite(r.minutes)||!Number.isFinite(r.km)||!Number.isFinite(r.snap))throw Error();
        paths.push({...r,h})
      }catch{paths.push(null)}
      if(paths.length<targets.length)await new Promise(r=>setTimeout(r,1050));
    }
    if(!node.isConnected||id!==token||!panel.open)return;
    const valid=paths.filter(Boolean);
    node.innerHTML='<small>'+paths.map((r,i)=>'AB'[i]+' · '+(r?r.minutes+' min · '+km(r.km):'No OSRM result')).join('<br>')+'</small>'+
      (valid.length?button('review','Review in Operations →'):button('check','Retry driving routes'));
    node.candidate=valid.length?{origin,title:area.title,at:valid[0].at,routes:valid,countryCode:area.countryCode,
      coverage:{population:network.cells[cell][2],roadLimitKm:radius,cells:network.cells.length,sources:raw.sources,roadSnapshot:raw.at,unverified:true}}:null;
  }
  function save(){
    const report={
      generated:new Date().toISOString(),area:area.title,origin:area.origin,mode,roadLimitKm:radius,excludedIds:excluded.map(i=>entry(i).h.id),
      roadSnapshot:raw.at,careSources:raw.sources,careDate:raw.directoryAt,population:'GHSL 2025',emergencyTagOnly:emergency,
      checkpointSimulation:cut?area.pin:null,pairs:ranking.rows.length,matched:ranking.total,unmatched:network.unknown,missingCells:network.missing,
      fixedSite:anchor>=0?entry(anchor).h.id:null,
      assumptions:'7 km study radius. Road sample only. Connectors up to 500 m for population and 300 m for sites. No service, intake or clearance verified.',
      comparison:{baseline:'Closest eligible sites by straight-line distance to the search point',
        target:qualification()+' by sampled road distance',unit:'estimated residents per 1 km² area',
        change:{gained:'Selected sites meet the target, nearest sites do not',lost:'Nearest sites meet the target, selected sites do not',same:'Both selections meet the target',outside:'Neither selection meets the target'},
        unknown:'A null distance means no sampled path was found. It does not establish an actual loss of access.'},
      chosen:solution,nearest:ranking.nearest,tradeoffs:ranking.frontier.map(i=>ranking.rows[i]),alternatives:ranking.rows.slice(0,10),
      sites:network.sites.map(({h,offset},i)=>({index:i,id:h.id,original:h.name,english:VigiaNames.name(h),coordinates:[h.lon,h.lat],offsetKm:offset,tag:h.emergency,source:h.registry})),
      cells:network.cells.map(([lon,lat,residents],i)=>({lon,lat,residents,change:difference(i),chosenKm:solution.ids.map(k=>entry(k).values[i]),nearestKm:ranking.nearest.ids.map(k=>entry(k).values[i])}))
    };
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
    a.download='vigia-coverage.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2500);
  }
  panel.addEventListener('keydown',e=>{
    if(!e.target.matches('[data-cell]')||!e.key.startsWith('Arrow'))return;
    e.preventDefault();
    const axis=e.key==='ArrowRight'||e.key==='ArrowLeft'?0:1;
    const sign=e.key==='ArrowRight'||e.key==='ArrowUp'?1:-1;
    const scale=Math.cos(network.cells[cell][1]*Math.PI/180);
    let i=cell,best=Infinity;
    network.cells.forEach((p,n)=>{
      const delta=[(p[0]-network.cells[cell][0])*scale,p[1]-network.cells[cell][1]];
      const forward=delta[axis]*sign,side=Math.abs(delta[1-axis]);
      if(forward<=0||side>forward*1.65)return;
      const score=forward+side*2;
      if(score<best){best=score;i=n}
    });
    if(i===cell)return;
    inspect(i);$('[data-cell="'+i+'"]')?.focus({preventScroll:true});
  });
  panel.onclick=e=>{
    const areaHit=e.target.closest('[data-cell]');
    if(areaHit){inspect(+areaHit.dataset.cell);return}
    const action=e.target.closest('[data-cover]')?.dataset.cover;
    if(!action)return;
    const [k,v]=action.split(':');
    switch(k){
      case 'close':panel.close();return;
      case 'home':panel.close();document.querySelector('#command[open]')?.close();document.querySelector('.brand')?.click();return;
      case 'check':checkRoutes();return;
      case 'review':{
        const next=$('.cvVerify')?.candidate;
        if(next){panel.close();VigiaOps.review(next)}
        return;
      }
      case 'area':pick();return;
      case 'show':selectChange(v);return;
      case 'retry':open(area);return;
      case 'names':local=!local;$('[data-cover=names]').textContent=local?'English names':'Local names';if(solution){sidebar();probe();map()}return;
      case 'served':case 'backup':mode=k;rank();return;
      case 'radius':radius=+v;rank();return;
      case 'nearest':choose(ranking.nearest);return;
      case 'pair':choose(ranking.rows[+v]);return;
      case 'skip':excluded.push(+v);if(anchor===+v)anchor=-1;rank();return;
      case 'restore':excluded=[];rank();return;
      case 'clear':excluded=[];emergency=false;anchor=-1;rank();return;
      case 'map':view=view==='difference'?'reach':'difference';sidebar();map();return;
      case 'plus':zoom=Math.min(5,zoom*1.6);map();return;
      case 'minus':zoom=Math.max(1,zoom/1.6);map();return;
      case 'fit':zoom=1;map();return;
      case 'export':save();return;
    }
  };
  window.VigiaCoverage={open,pick,footprint};
  document.querySelector('#openCoverage').onclick=pick;
  if(location.hash==='#coverage')open({city:new URLSearchParams(location.search).get('city')||'Strasbourg'});
})();
