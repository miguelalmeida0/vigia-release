/* Satellite location inspection. Raw canvas pixels, nearby reports and
   independent Sentinel acquisitions have separate clocks and provenance. */
window.createAreaLens = function({view,inspector,esc,get,km,pt,reports,zoom,terrain,clearPin}){
  const panel=document.createElement('section'),hud=document.createElement('div');
  panel.id='imArea';panel.hidden=true;
  hud.id='imLoupe';hud.hidden=true;
  hud.innerHTML='<canvas width="160" height="160"></canvas><div><b></b><span></span><button hidden id="laQuick"></button></div>';
  inspector.prepend(panel);
  view.append(hud);
  const quick=hud.querySelector('#laQuick');
  const el=id=>panel.querySelector('#'+id);
  const coord=p=>p.lat.toFixed(4)+'°, '+p.lon.toFixed(4)+'°';
  const date=d=>new Date(d).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
  const fmt=n=>n==null?'Unknown':n.toLocaleString('en-GB');
  const pct=n=>(100*n).toFixed(1)+'%';
  const diff=n=>(n>0?'+':'')+n.toFixed(3);
  const info={
    ndvi:['Vegetation','NDVI','Higher values usually indicate greener vegetation. Harvest, moisture and season can change the signal.'],
    ndwi:['Water','NDWI','A rise can reflect more open water. Shadows and built surfaces can give similar readings.'],
    nbr:['Burn index','NBR','A fall can reflect vegetation loss or drying. It cannot confirm burning or measure damage on its own.']
  };
  let active=null, generation=0, timer,waiter, fetcher,dialog,radius=10;
  function reset(){
    generation++;
    clearTimeout(timer);clearTimeout(waiter);fetcher?.abort();
    dialog?.close();dialog?.remove();dialog=null;
    quick.hidden=true;quick.onclick=null;
    active=null;panel.hidden=true;hud.hidden=true;
    panel.replaceChildren();
  }
  function dismiss(){
    reset();clearPin();view.focus({preventScroll:true});
  }
  function magnify(source,x,y,point){
    const c=hud.querySelector('canvas').getContext('2d');
    c.clearRect(0,0,160,160);
    c.imageSmoothingEnabled=false;
    const px=x*source.width/view.clientWidth,py=y*source.height/view.clientHeight;
    c.drawImage(source,px-20,py-20,40,40,0,0,160,160);
    hud.hidden=false;
    hud.classList.toggle('rightSide',x<view.clientWidth*.55);
    hud.classList.toggle('lower',y<110);
    hud.querySelector('b').textContent=point?'Selected area':'Local preview';
    hud.querySelector('span').textContent=point?coord(point):'40 × 40 pixels';
  }
  function choose({point,x,y,source,selectedDate,upload}){
    reset();
    magnify(source,x,y,point);
    if(upload)return;
    const id=generation;
    active={point,asOf:selectedDate,radius,reportList:[],sceneStatus:'Searching'};
    const key=pt(point);
    panel.hidden=false;
    panel.innerHTML=`
      <div class="laHead"><small>Selected area</small><button id="laClose" aria-label="Close area inspection">×</button></div>
      <h3 id="laPlace">Satellite inspection</h3><div class="laSub">${coord(point)}</div>
      <div class="laTools"><button id="laZoom">Zoom here</button><button id="laTerrain">Explore terrain ↗︎</button><button id="laMeasure">Measure</button></div>
      <div id="laSurvey" aria-live="polite"></div>
      <div class="laSection"><div class="laHead"><h4>Within ${radius} km</h4>
        <div class="laRadius" aria-label="Search radius">${[5,10,25].map(n=>'<button data-radius="'+n+'" aria-pressed="'+(radius===n)+'">'+n+' km</button>').join('')}</div></div>
        <div id="laCounts"></div><div id="laReports"></div><div id="laCare"></div>
        <p>Population estimates use GHSL 2025. Mapped facilities may be closed or unable to accept patients.</p>
      </div>
      <div class="laTools"><button id="laEvidence">Export area</button><a rel="noopener noreferrer" target="_blank" href="https://browser.dataspace.copernicus.eu/?lat=${point.lat}&lng=${point.lon}&zoom=13">Copernicus ↗︎</a></div>`;
    el('laClose').onclick=dismiss;
    el('laZoom').onclick=()=>zoom(point,active.place);
    el('laMeasure').onclick=()=>inspector.querySelector('#imRuler')?.click();
    el('laTerrain').onclick=()=>terrain(point);
    el('laEvidence').onclick=()=>inspector.querySelector('#imExport').click();
    panel.querySelectorAll('[data-radius]').forEach(button=>button.onclick=()=>{
      radius=+button.dataset.radius;
      active.radius=radius;
      panel.querySelector('.laSection h4').textContent='Within '+radius+' km';
      panel.querySelectorAll('[data-radius]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
      context();
    });
    inspector.scrollTop=0;
    const main=inspector.parentElement;
    if(innerWidth<=900 && !view.matches(':focus-visible')){
      main.scrollTop=Math.max(0,view.getBoundingClientRect().top-main.getBoundingClientRect().top+main.scrollTop-8);
    }
    function pending(){
      el('laSurvey').innerHTML='<div class="laWait"><div></div><div></div></div><p id="laStep">Checking Sentinel-2 scenes…</p>';
    }
    pending();
    context();
    timer=setTimeout(()=>{
      if(generation!==id)return;
      get('/cities.json',86400000).then(list=>{
        if(id!==generation)return;
        let best=Infinity,city;
        for(const [name,country,lat,lon] of list){
          if(Math.abs(lat-point.lat)>2||Math.abs(lon-point.lon)>8)continue;
          const d=km(point,{lon,lat});
          if(d<best){city=name+' · '+country;best=d;}
        }
        if(city&&best<150){
          active.place=city;active.cityDistanceKm=+best.toFixed(1);
          el('laPlace').textContent=best<1?city:best.toFixed(best<10?1:0)+' km from '+city;
          hud.querySelector('b').textContent=city;
        }
      }).catch(()=>{});
      get('/api/ops/population/'+key,3600000).then(r=>{
        if(generation===id){active.people=r.counts;context();}
      }).catch(()=>{if(generation===id){active.people=null;context();}});
      get('/api/hospitals/around/'+key+'/25',1800000).then(r=>{
        if(generation!==id)return;
        active.facilities=(r.items||[]).map(h=>({name:window.VigiaNames?.name(h,'en')||h.name,category:h.category,
          lat:h.lat,lon:h.lon,km:+km(point,h).toFixed(3)})).filter(s=>Number.isFinite(s.km)).sort((a,b)=>a.km-b.km);
        active.careSources=Array.isArray(r.sources)?r.sources:[];active.partial=!!r.partial;
        context();
      }).catch(()=>{if(generation===id){active.facilities=null;context();}});
      start();
    },550);
    function start(){
      pending();
      const until=Date.now()+95000;
      active.sceneStatus='Searching';
      fetcher=new AbortController();
      async function poll(){
        if(id!==generation)return;
        try{
          const r=await fetch('/api/scene/'+key+'/'+selectedDate,{signal:AbortSignal.any([fetcher.signal,AbortSignal.timeout(15000)])});
          const data=await r.json();
          if(id!==generation)return;
          if(r.status===202 && Date.now()<until){
            el('laStep').textContent=data.step+'…';
            waiter=setTimeout(poll,1200);return;
          }
          if(!r.ok||!data.scenes?.length)throw Error(data.reason||data.error||'No comparable scenes returned.');
          active.survey=data;
          active.sceneStatus=data.reason||'Paired scenes';
          survey(data);
        }catch(e){
          if(id!==generation)return;
          const msg=e.name==='Error'&&e.message?e.message:'Sentinel-2 archive unavailable.';
          active.sceneStatus=msg;
          el('laSurvey').innerHTML='<h4>Sentinel-2</h4><p>'+esc(msg)+'</p><button id="laRetry">Retry search</button>';
          el('laRetry').onclick=start;
        }
      }
      poll();
    }
  }
  function context(){
    if(!active)return;
    const a=active,kind={heat:'Heat detection',quake:'Earthquake',civil:'Fire report'};
    const recent=reports().filter(r=>kind[r.kind]&&Number.isFinite(r.lon)&&Number.isFinite(r.lat));
    const nearby=recent.map(r=>({name:r.title,kind:kind[r.kind],status:r.status,source:r.source,
      time:r.when,lat:r.lat,lon:r.lon,km:+km(a.point,r).toFixed(3)})).filter(r=>r.km<=radius).sort((a,b)=>a.km-b.km);
    const facilities=a.facilities?.filter(h=>h.km<=radius);
    a.reportList=nearby;a.inRange=facilities;
    const cell=(label,v)=>'<div><b>'+v+'</b><span>'+label+'</span></div>';
    el('laCounts').innerHTML=cell('Est. residents',a.people===undefined?'…':fmt(a.people?.[radius]))+
      cell('Care sites',a.facilities===undefined?'…':fmt(facilities?.length))+
      cell('Reports · 24 h',recent.length?nearby.length:'—');
    el('laReports').innerHTML=nearby.length?'<h4>Recent reports</h4>'+nearby.slice(0,4).map(r=>
      '<div class="laRow"><b>'+r.kind+' · '+r.km.toFixed(1)+' km</b><span>'+esc([r.status,r.source,r.time.slice(11,16)+' UTC'].filter(Boolean).join(' · '))+'</span></div>').join(''):
      '<p>'+(recent.length?'No matching heat, fire or earthquake reports in the loaded feeds.':'No recent reports available for a cross-check.')+'</p>';
    const care=el('laCare'),open=care.querySelector('details')?.open;
    care.innerHTML=facilities?.length?'<details '+(open?'open':'')+'><summary>Nearest care sites'+(a.partial?' · partial':'')+'</summary>'+
      facilities.slice(0,8).map(h=>'<div class="laRow"><b>'+esc(h.name||h.category||'Unnamed facility')+'</b><span>'+esc(h.category||'Care site')+' · '+h.km.toFixed(1)+' km</span></div>').join('')+
      '<p>'+esc((a.careSources||[]).join(' · '))+'</p></details>':a.facilities===null?'<p>Care directory unavailable.</p>':'';
  }
  function survey(s){
    const pair=s.scenes.length===2,metric=s.metrics.ndvi;
    const box=el('laSurvey');
    box.innerHTML=`<div class="laHead"><h4>Sentinel-2</h4><span>4.8 km across</span></div>
      <button id="laScenes" aria-label="Review Sentinel-2 imagery">${s.scenes.map(f=>'<span><img alt="" src="'+f.rgb+'"><b>'+date(f.date)+'</b></span>').join('')}</button>
      ${metric?'<div class="laRead"><b>'+pct(metric.paired/(s.side*s.side))+' matched</b><span>NDVI '+diff(metric.end-metric.start)+'</span></div>':''}
      <p>${esc(s.reason||'Dim areas failed the cloud or surface check. These dates are independent of the NASA view.')}</p>
      <button id="laOpen">${pair?'Compare scenes':'Inspect scene'} <span>↗︎</span></button>`;
    quick.hidden=false;
    quick.textContent=pair?'Compare scenes →':'Inspect scene →';
    quick.onclick=e=>{e.stopPropagation();review(s);};
    el('laOpen').onclick=el('laScenes').onclick=()=>review(s);
  }
  function evidence(){
    if(!active)return null;
    const {facilities,people,survey,...rest}=active;
    return {...rest,residents:people?.[radius],populationSource:'GHSL 2025',survey:survey&&{...survey,
      scenes:survey.scenes.map(({rgb,...meta})=>meta),
      method:'Sentinel-2 L2A, 10 m grid, SCL 4/5/6. NDVI B08/B04, NDWI B03/B08, NBR B08/B12 normalized differences. 240 m cells with at least 70% jointly usable pixels. SWIR and SCL resampled from 20 m. Change alone cannot establish cause.'}};
  }
  function review(s){
    const paired=s.scenes.length===2,latest=s.scenes.at(-1),n=s.side/s.block;
    const modal=document.createElement('dialog');
    dialog=modal;
    modal.id='laReview';
    modal.setAttribute('aria-label','Sentinel-2 scene comparison');
    const keys=Object.keys(s.metrics);
    let mode='image',cell=null,anchor=null,limit=.30,manual=false;
    const focusPoint=active.point;
    modal.innerHTML=`
      <div class="laTop"><div><small>Copernicus Sentinel-2 · L2A</small>
      <h2>${esc(active.place?'Near '+active.place:coord(active.point))}</h2></div>
      <button id="laReturn">Back to imagery</button></div>
      <div class="laGrid">
        <section>
        <div class="laModes"><button data-metric="image" aria-pressed="true">${paired?'Swipe':'Scene'}</button>
        ${keys.map(k=>'<button data-metric="'+k+'" aria-pressed="false">'+info[k][0]+'</button>').join('')}</div>
        <div id="laFrame" tabindex="0" role="group" aria-label="Satellite comparison. In an index layer use arrow keys to inspect neighbouring areas. Hold Shift to extend the selection.">
        ${s.scenes.map(f=>'<img alt="Sentinel-2 '+date(f.date)+'" src="'+f.rgb+'">').join('')}
        <canvas width="${s.side}" height="${s.side}" hidden></canvas>
        <div class="laDates">${s.scenes.map(f=>'<span>'+date(f.date)+'</span>').join('')}</div>
        <div id="laDivider" ${paired?'':'hidden'}></div><i id="laBox" hidden></i>
        <div class="laScale">1 km</div>
        </div>
        <input id="laRange" aria-label="Earlier scene visible percentage" type="range" min="0" max="100" value="50" ${paired?'':'hidden'}>
        <div id="laKey" hidden><span>−0.30</span><i></i><span>+0.30</span></div>
        </section>
        <aside><div id="laInsight"></div>
        <details><summary>Sources and exclusions</summary>
          <p>Earth Search · Sentinel-2 L2A. Up to five candidates in the 45 days ending ${date(s.end)}. Ranking favours recent scenes with less cloud. Acquisition times are UTC.</p>
          ${s.checks.map(c=>'<div class="laRow"><b>'+esc(c.date.slice(0,16).replace('T',' '))+' · '+(c.error?'Unavailable':pct(c.clear)+' usable')+'</b><span>'+esc(c.id)+'</span></div>').join('')}
          <p>Scene classification retains water, vegetation and bare ground. Dim pixels failed this check or lack RGB data. Undetected haze, shadows and seasonal changes can affect results. SWIR and scene classes use 20 m samples on a 10 m grid.</p>
          <p>Pairs require at least 60% usable per scene, 50% overlap and five days apart. Each coloured block needs at least 70% usable pairs. Average changes use all matched pixels.</p>
          <p>Contains modified Copernicus Sentinel data. Imagery supplied via Element 84 Earth Search.</p>
        </details>
        <div class="laTools"><button id="laSave">Export evidence</button><button id="laImage">Save image</button></div>
        </aside>
      </div>`;
    document.querySelector('#lab').append(modal);
    const get=id=>modal.querySelector('#'+id),frame=get('laFrame'),range=get('laRange'),box=get('laBox'),
      plot=frame.querySelector('canvas'),ctx=plot.getContext('2d'),imgs=frame.querySelectorAll('img'),insight=get('laInsight');
    modal.onclose=()=>{modal.remove();if(dialog===modal)dialog=null;};
    get('laReturn').onclick=()=>modal.close();
    get('laSave').onclick=()=>inspector.querySelector('#imExport').click();
    get('laImage').onclick=async()=>{
      await Promise.all([...imgs].map(img=>img.decode()));
      if(!modal.open)return;
      const c=document.createElement('canvas'),g=c.getContext('2d');
      c.width=s.side;c.height=s.side+84;
      g.fillStyle='#10171e';g.fillRect(0,0,c.width,c.height);
      g.drawImage(imgs[0],0,0);
      if(mode==='image'&&paired){
        const x=+range.value*s.side/100;
        g.save();g.beginPath();g.rect(x,0,s.side-x,s.side);g.clip();g.drawImage(imgs[1],0,0);g.restore();
        g.fillStyle='white';g.fillRect(x,0,1,s.side);
      }else if(mode!=='image'){g.drawImage(imgs[1],0,0);g.drawImage(plot,0,0);}
      if(mode!=='image'){
        const {col,row,width,height}=active.inspected.bounds;
        g.strokeStyle='#07101c';g.lineWidth=4;
        g.strokeRect(col*s.block,row*s.block,width*s.block,height*s.block);
        g.strokeStyle='white';g.lineWidth=2;
        g.strokeRect(col*s.block,row*s.block,width*s.block,height*s.block);
      }
      g.fillStyle='#ffffff';g.font='14px sans-serif';
      g.fillText('Vigia   /   '+s.scenes.map(f=>date(f.date)).join(' → ')+'   /   '+coord(focusPoint),12,s.side+22);
      g.fillText(mode==='image'?'True colour · dim areas excluded · 4.8 km across':
        info[mode][1]+' change · amber −'+limit.toFixed(2)+' to blue +'+limit.toFixed(2)+' · 240 m cells',12,s.side+46);
      g.fillText('Modified Copernicus Sentinel data via Earth Search',12,s.side+69);
      const a=document.createElement('a');a.download='Vigia-'+mode+'-'+s.end+'.png';a.href=c.toDataURL();a.click();
    };
    function split(){
      if(!paired)return;
      imgs[1].style.clipPath=mode==='image'?'inset(0 0 0 '+range.value+'%)':'';
      get('laDivider').style.left=range.value+'%';
    }
    range.oninput=split;
    // Rectangle snaps to the same grid on every band. Weight means by
    // matched pixels, counting excluded cells against total area coverage.
    function select(i,extend=false){
      if(mode==='image')return;
      cell=Math.max(0,Math.min(n*n-1,i));
      if(!extend||anchor==null)anchor=cell;
      const col=Math.min(cell%n,anchor%n),row=Math.floor(Math.min(cell,anchor)/n);
      const width=1+Math.abs(cell%n-anchor%n),height=1+Math.abs(Math.floor(cell/n)-Math.floor(anchor/n));
      box.hidden=false;
      Object.assign(box.style,{left:col*100/n+'%',top:row*100/n+'%',width:width*100/n+'%',height:height*100/n+'%'});
      frame.querySelector('.laScale').hidden=col<6&&row+height>=18;
      const cells=s.metrics[mode].cells;
      let a=0,b=0,count=0;
      for(let y=row;y<row+height;y++)for(let x=col;x<col+width;x++){
        const v=cells[y*n+x];
        if(v){a+=v[0]*v[2];b+=v[1]*v[2];count+=v[2];}
      }
      const coverage=count/(width*height*s.block**2);
      const readings=coverage>=.70?[+(a/count).toFixed(4),+(b/count).toFixed(4),count]:null;
      const centre=s.centres[anchor].map((v,j)=>+((v+s.centres[cell][j])/2).toFixed(6));
      const size=width*height===1?'240 m area':width*240+' × '+height*240+' m';
      active.inspected={index:mode,cell,centre,readings,bounds:{col,row,width,height},coverage};
      get('laLocal').innerHTML='<b>'+size+' · '+centre.map(v=>v.toFixed(4)+'°').join(', ')+'</b><span>'+
        (readings?readings[0].toFixed(3)+' → '+readings[1].toFixed(3)+' · '+diff(readings[1]-readings[0]):'Insufficient matched pixels')+
        ' · '+pct(coverage)+' matched</span>';
      for(const b of insight.querySelectorAll('[data-cell]'))b.setAttribute('aria-pressed',String(+b.dataset.cell===cell&&anchor===cell));
    }
    function show(key){
      mode=key;
      for(const b of modal.querySelectorAll('[data-metric]'))b.setAttribute('aria-pressed',String(key===b.dataset.metric));
      const image=key==='image';
      plot.hidden=get('laKey').hidden=image;
      range.hidden=get('laDivider').hidden=!image||!paired;
      frame.querySelector('.laDates').hidden=!image;
      box.hidden=true;frame.style.cursor=image&&paired?'ew-resize':'crosshair';
      split();
      if(image){
        frame.querySelector('.laScale').hidden=false;
        delete active.inspected;
        insight.innerHTML='<small>4.8 km across · 10 m grid</small><h3>'+(paired?'What changed here?':'One usable view')+'</h3>'+
          '<p>'+(paired?'Drag across the image to reveal each pass. Dim areas were excluded from analysis.'+(s.reason?' '+esc(s.reason):''):esc(s.reason))+'</p>'+
          s.scenes.map(f=>'<div class="laRead"><b>'+date(f.date)+'</b><span>'+pct(f.clear)+' usable</span></div>').join('')+
          (keys.length?'<h4>Average change</h4>'+keys.map(k=>{
            const m=s.metrics[k];
            return '<button class="laMetric" data-layer="'+k+'"><span><b>'+info[k][0]+' · '+info[k][1]+'</b><em>'+m.start.toFixed(3)+' → '+m.end.toFixed(3)+'</em></span><strong>'+diff(m.end-m.start)+' ↗︎</strong></button>';
          }).join('')+'<p>Open an index to locate the largest changes. These signals alone cannot establish cause.</p>':'');
        for(const b of insight.querySelectorAll('[data-layer]'))b.onclick=()=>show(b.dataset.layer);
        return;
      }
      const m=s.metrics[key],labels=info[key],sorted=[];
      ctx.clearRect(0,0,s.side,s.side);
      m.cells.forEach((v,i)=>{
        if(!v)return;
        sorted.push({i,delta:v[1]-v[0]});
      });
      sorted.sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
      limit=Math.max(.05,Math.min(.30,Math.ceil(Math.abs(sorted[0]?.delta||0)*20)/20));
      get('laKey').firstElementChild.textContent='−'+limit.toFixed(2);
      get('laKey').lastElementChild.textContent='+'+limit.toFixed(2);
      sorted.forEach(({i,delta})=>{
        const alpha=Math.min(.87,Math.abs(delta)/limit*.87);
        ctx.fillStyle=delta>0?'rgba(51,187,255,'+alpha+')':'rgba(255,154,62,'+alpha+')';
        ctx.fillRect(i%n*s.block,Math.floor(i/n)*s.block,s.block,s.block);
      });
      const top=sorted.filter(v=>Math.abs(v.delta)>=.001).slice(0,5);
      insight.innerHTML='<small>'+labels[1]+' · '+pct(m.paired/s.side**2)+' matched</small><h3>'+labels[0]+' change</h3>'+
        '<div class="laRead"><b>'+s.scenes.map(f=>date(f.date)).join(' → ')+'</b><span>'+diff(m.end-m.start)+'</span></div>'+
        '<p>'+labels[2]+' Amber shows decreases, blue shows increases. Scale adjusts per layer. Drag to measure an area.</p>'+
        '<div id="laLocal" class="laRow" aria-live="polite"></div><h4>Largest changes</h4>'+
        (top.map(({i,delta})=>'<button class="laMetric" data-cell="'+i+'"><span>'+s.centres[i].map(a=>a.toFixed(4)+'°').join(', ')+'</span><strong>'+diff(delta)+'</strong></button>').join('')||'<p>No measurable block changes.</p>');
      for(const b of insight.querySelectorAll('[data-cell]'))b.onclick=()=>{manual=true;select(+b.dataset.cell);};
      if(manual)select(cell,true);
      else select(top[0]?.i??Math.floor(n/2)*(n+1));
    }
    for(const b of modal.querySelectorAll('[data-metric]'))b.onclick=()=>show(b.dataset.metric);
    function locate(e,extend){
      const r=frame.getBoundingClientRect(),x=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y=Math.max(0,Math.min(1,(e.clientY-r.top)/r.height));
      if(mode==='image'){range.value=String(x*100);split();}
      else {manual=true;select(Math.min(n-1,Math.floor(y*n))*n+Math.min(n-1,Math.floor(x*n)),extend);}
    }
    frame.onpointerdown=e=>{frame.setPointerCapture(e.pointerId);locate(e);};
    frame.onpointermove=e=>{if(frame.hasPointerCapture(e.pointerId))locate(e,true);};
    frame.onkeydown=e=>{
      const step={ArrowLeft:-1,ArrowRight:1,ArrowDown:n,ArrowUp:-n}[e.key];
      if(!step)return;
      e.preventDefault();
      if(mode==='image'){range.value=String(+range.value+Math.sign(step)*5);split();}
      else {
        if(step===1&&cell%n===n-1||step===-1&&cell%n===0||cell+step<0||cell+step>=n*n)return;
        manual=true;select(cell+step,e.shiftKey);
      }
    };
    show('image');modal.showModal();
  }
  return {choose,reset,evidence,context};
};
