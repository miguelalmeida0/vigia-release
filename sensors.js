(()=>{
const satellites={
 62261:['Sentinel-1C',250,'Radar'],66315:['Sentinel-1D',250,'Radar'],
 40697:['Sentinel-2A',290,'Optical'],42063:['Sentinel-2B',290,'Optical'],60989:['Sentinel-2C',290,'Optical'],
 39084:['Landsat 8',185,'Optical'],49260:['Landsat 9',185,'Optical'],
 43013:['NOAA-20',3060,'VIIRS'],54234:['NOAA-21',3060,'VIIRS'],27424:['Aqua',2330,'MODIS']
};
const utc=t=>new Date(t).toISOString().slice(5,16).replace('T',' ');
async function looks(data,x,y,signal){
 const {gcDist,subsolar,bearing}=VigiaGlobe.math, now=Date.now(),list=[];
 for(const [id,lines] of Object.entries(data.elements)){
  const [name,width,type]=satellites[id],rec=satellite.twoline2satrec(...lines);
  if(Math.abs(now-(rec.jdsatepoch-2440587.5)*864e5)>7*864e5)continue;
  const point=t=>{
   const date=new Date(t),pos=satellite.propagate(rec,date)?.position;
   if(!pos)return null;
   const g=satellite.eciToGeodetic(pos,satellite.gstime(date));
   return [satellite.degreesLong(g.longitude),satellite.degreesLat(g.latitude)]
  };
  let best=null;
  for(let t=now;t<=now+86400000;t+=10000){
   if((t-now)%6000000===0){await new Promise(r=>setTimeout(r,0));if(signal.aborted)return []}
   const p=point(t);if(!p)continue;
   const km=gcDist(...p,x,y);
   // Sentinel-1's nominal IW swath is offset to the right of track.
   if(km<(type==='Radar'?750:width/2+40)){
    if(!best||km<best.km)best={km,t,p};
   }else if(best){
    const {t:at,p:q,km:d}=best;best=null;
    const sun=subsolar(new Date(at)),day=gcDist(sun.lon,sun.lat,x,y)<10007;
    if(type==='Radar'){
     const ahead=point(at+10000);
     if(!ahead||d<350||d>600||Math.sin((bearing(...q,x,y)-bearing(...q,...ahead))*Math.PI/180)<=0)continue;
    }else if(d>width/2||type==='Optical'&&!day)continue;
    const index=data.cloud?.time.indexOf(new Date(Math.round(at/36e5)*36e5).toISOString().slice(0,16));
    list.push({name,type,at,day,cloud:data.cloud?.cloud_cover[index]})
   }
  }
 }
 return list.sort((a,b)=>a.at-b.at)
}
// Warp street tiles into the same geographic window as the provider raster.
// Only fetch the visible tiles. The data plane remains usable during outages.
function geography(target,west,north,width,height,signal){
 const map=document.createElement('canvas');
 map.setAttribute('aria-hidden','true');
 map.className='obsBase';
 map.width=680;map.height=Math.round(680*height/width/Math.cos((north-height/2)*Math.PI/180));
 const ctx=map.getContext('2d');
 const z=Math.max(5,Math.min(14,Math.round(Math.log2(360*680/width/256)))),n=2**z;
 const px=lon=>(lon+180)/360*n,py=lat=>(1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*n;
 const x0=px(west),scale=680/(px(west+width)-x0);
 target.prepend(map);
 for(let i=Math.floor(x0);i<=Math.floor(px(west+width));i++){
  for(let j=Math.floor(py(north));j<=Math.floor(py(north-height));j++){
   const img=new Image();
   img.onload=()=>{
    if(signal.aborted||!map.isConnected)return;
    for(let row=0;row<map.height;row++){
     const v=py(north-height*(row+.5)/map.height)-j;
     if(v>=0&&v<1)ctx.drawImage(img,0,v*255,256,1,Math.floor((i-x0)*scale),row,Math.ceil(scale)+1,1);
    }
   };
   img.src=(window.VIGIA_API||'')+'/api/basemap/'+z+'/'+i+'/'+j
  }
 }
 const credit=document.createElement('a');
 credit.href='https://www.openstreetmap.org/copyright';credit.textContent='© OpenStreetMap contributors';
 credit.target='_blank';credit.rel='noopener';credit.className='obsCredit';
 target.after(credit)
}
window.sensorDesk=(stage,aside,origin,reports,esc)=>{
 const tabs={sky:'Sky clock',flood:'Flood extent',fire:'Lightning & fire',gnss:'GNSS integrity',radar:'Radar change'};
 let y=origin.lat,x=origin.lon,key='sky',controller,timer,closed=false;
 stage.innerHTML='<div class="labTitle"><div><small>Observation desk · UTC</small><h2 id="obsTitle"></h2></div><button id="obsReload">Refresh</button></div><div class="obsTabs">'+Object.entries(tabs).map(([k,v])=>'<button data-obs="'+k+'">'+v+'</button>').join('')+'</div><section id="obsOut" aria-live="polite"></section>';
 aside.innerHTML='<h3>Observation point</h3><form id="obsForm"><label>Latitude<input required type="number" step="any" min="34" max="72" value="'+y.toFixed(4)+'"></label><label>Longitude<input required type="number" step="any" min="-26" max="46" value="'+x.toFixed(4)+'"></label><button>Apply</button></form><div id="obsInfo"></div>';
 const out=stage.querySelector('#obsOut'),info=aside.querySelector('#obsInfo'),form=aside.querySelector('form');
 const title=stage.querySelector('h2');
 title.textContent=origin.title||'Selected point';
 form.onsubmit=e=>{e.preventDefault();y=+form.elements[0].value;x=+form.elements[1].value;title.textContent=y.toFixed(4)+'°, '+x.toFixed(4)+'°';load()};
 stage.querySelectorAll('[data-obs]').forEach(b=>b.onclick=()=>{key=b.dataset.obs;load()});
 stage.querySelector('#obsReload').onclick=()=>load();
 async function load(quiet=false){
  if(closed)return;
  controller?.abort();clearTimeout(timer);controller=new AbortController();
  const {signal}=controller;
  const url=k=>'/api/sensors/'+k+'/'+y.toFixed(4)+','+x.toFixed(4);
  stage.querySelectorAll('[data-obs]').forEach(b=>b.setAttribute('aria-pressed',String(key===b.dataset.obs)));
  if(!quiet){
   info.innerHTML='';
   out.innerHTML='<div class="loadRows" role="status" aria-label="Checking observations"><i></i><i></i><i></i><i></i></div>'
  }
  const note=(src,copy)=>info.innerHTML='<h3>'+tabs[key]+'</h3><p>'+copy+'</p><small>'+src+'</small>';
  try{
   const res=await fetch(url(key),{signal:AbortSignal.any([signal,AbortSignal.timeout(45000)])});
   if(!res.ok)throw Error();
   const d=await res.json();if(signal.aborted)return;
   if(key==='sky'){
    const rows=await looks(d,x,y,signal);if(signal.aborted)return;
    note('CelesTrak · Open-Meteo',Object.keys(d.elements).length+' of 10 orbit records received. Estimated viewing opportunities over the next 24 hours. Optical sensors require daylight. Radar can see through clouds. Tasking and image delivery are unconfirmed.');
    out.innerHTML='<h3>Next possible observations</h3>'+rows.map(r=>'<div class="obsRow"><time>'+utc(r.at)+'</time><strong>'+r.name+'</strong><span>'+r.type+' · '+(r.day?'Day':'Night')+'</span><span>'+(r.cloud==null?'Clouds unknown':r.cloud+'% cloud')+'</span></div>').join('')||'';
    if(!rows.length)out.insertAdjacentHTML('beforeend','<p>No passes found with available recent orbital elements.</p>')
   }
   if(key==='gnss'){
    info.querySelector('.obsRetry')?.remove();
    note('adsb.lol · ODbL · Sampled '+utc(d.at*1000)+' UTC','Each square covers half a degree. Amber indicates reports with navigation integrity below NIC 7. Low integrity alone cannot establish interference. Samples accumulate each minute while this point is open.');
    const draw=i=>{
     const h=d.hours[i];if(!h){out.textContent='No recent position integrity reports here.';return}
     const n=h.cells.reduce((s,c)=>s+c[2],0),bad=h.cells.reduce((s,c)=>s+c[3],0);
     const cols=h.cells.map(c=>c[1]),lats=h.cells.map(c=>c[0]),left=Math.min(...cols),top=Math.max(...lats);
     const w=2*(Math.max(...cols)-left)+1,lines=2*(top-Math.min(...lats))+1;
     out.innerHTML='<h3>'+bad+' of '+n+' position reports below NIC 7</h3><div class="obsTabs">'+d.hours.map((a,j)=>'<button aria-pressed="'+(i===j)+'">'+utc(a.hour*36e5)+'</button>').join('')+'</div><p>North ↑ · Select a cell for coordinates and counts</p><div class="obsGrid obsGeo" style="--cols:'+w+';grid-template-rows:repeat('+lines+',1fr);aspect-ratio:'+w*Math.cos(y*Math.PI/180)/lines+'">'+h.cells.map(([a,b,total,low])=>'<button style="grid-area:'+(1+2*(top-a))+'/'+(1+2*(b-left))+';background:'+(low?'#a44717d9':'#19465a66')+'" aria-label="'+a+', '+b+'">'+low+'/'+total+'</button>').join('')+'</div><p role="status"></p>';
     geography(out.querySelector('.obsGrid'),left-.25,top+.25,w/2,lines/2,signal);
     out.querySelectorAll('.obsTabs button').forEach((b,j)=>b.onclick=()=>draw(j));
     out.querySelectorAll('.obsGrid button').forEach((b,j)=>b.onclick=()=>{const [a,l,t,v]=h.cells[j];out.lastElementChild.textContent=a+'°, '+l+'° · '+v+' low integrity out of '+t+' reports'})
    };draw(0);timer=setTimeout(()=>load(true),61000)
   }
   if(key==='flood'||key==='fire'){
    const fire=key==='fire';
    note(fire?'EFFIS · FMI · VIIRS':'Copernicus GFM · Sentinel-1',fire?'Today’s forecast fire danger. EUMETSAT flash areas include in-cloud lightning. Squares mark ground flashes or roughly 9 km flash cells with high or greater forecast danger at their centres. FMI ground observations are regional. A later satellite heat signal is a reason to investigate. It cannot prove ignition or its cause.':'Daily radar layer centred on the selected point. A detection dates the observation. The flood may have started earlier. Blank areas can mean no satellite coverage.');
    const observed=d.days?.filter(a=>a[1]===1);
    out.innerHTML='<h3>'+(fire?'Fire danger · '+d.date:observed.length?'First detection in seven days · '+observed.at(-1)[0]:'No flood detection at this point in available samples')+'</h3><div class="obsTabs"></div><div class="obsMap"><img alt="Regional observation layer"><canvas width="513" height="513"></canvas></div><p id="obsLegend"></p><div id="watch"></div>';
    const img=out.querySelector('img'),canvas=out.querySelector('canvas'),ctx=canvas.getContext('2d'),legend=out.querySelector('#obsLegend');
    geography(out.querySelector('.obsMap'),x-.65/Math.cos(y*Math.PI/180),y+.65,1.3/Math.cos(y*Math.PI/180),1.3,signal);
    img.onerror=()=>{if(!signal.aborted)legend.textContent='Layer unavailable for this date.'};
    img.onload=()=>{
     if(signal.aborted)return;
     ctx.clearRect(0,0,513,513);ctx.drawImage(img,0,0);img.hidden=true;
     legend.textContent=fire?'Low · green    Moderate · lime    High · gold    Very high · orange    Extreme · red    Very extreme · maroon':'Pink · flood extent. Crosshair · selected point. Blank · no extent shown.';
     const colors=['9cffc0','cde24e','e6ac00','d97010','ad060e','3a0015'],watch=[];
     for(const [lat,lon,t,kind] of [...(d.strikes||[]).map(r=>[...r,"Ground"] ),...(d.flashes?.areas||[]).map(r=>[...r,"Flash area"])]){
      const u=Math.round(256+(lon-x)*Math.cos(y*Math.PI/180)*513/1.3),v=Math.round(256+(y-lat)*513/1.3);
      if(u<0||u>=513||v<0||v>=513)continue;
      const color=Array.from(ctx.getImageData(u,v,1,1).data.slice(0,3)).map(n=>n.toString(16).padStart(2,'0')).join('');
      if(colors.indexOf(color)<2)continue;
      const matches=reports().filter(r=>r.kind==='heat'&&Date.parse(r.when)>=Date.parse(t)&&Date.parse(r.when)-Date.parse(t)<=48*36e5&&VigiaGlobe.math.gcDist(lon,lat,r.lon,r.lat)<=5);
      watch.push([u,v,kind+' '+utc(t)+' · '+lat.toFixed(3)+', '+lon.toFixed(3)+' · '+matches.length+' subsequent heat signals within 5 km in loaded reports'])
     }
     if(fire){
      const f=d.flashes;
      out.querySelector('#watch').textContent=(f?.received?'EUMETSAT · '+f.received+'/6 five-minute layers through '+utc(f.end*1000)+' UTC · '+f.areas.length+' illuminated cell samples. ':'EUMETSAT flash layers unavailable. ')+(d.strikes===null?'No FMI ground coverage here. ':d.strikes.length+' FMI ground flashes in the past day. ')+watch.map(v=>v[2]).join(' / ');
     }
     ctx.fillStyle='#111';for(const [u,v] of watch)ctx.fillRect(u-3,v-3,6,6);
     ctx.strokeStyle='#fff';ctx.strokeRect(250,250,12,12)
    };
    if(fire)img.src=url('danger');
    else{
     const buttons=d.days.map(([date,val],i)=>{
      const b=document.createElement('button');b.textContent=date.slice(5)+' · '+(val===1?'Flood':val===0?'No flood':'No data');
      b.onclick=()=>{buttons.forEach(o=>o.setAttribute('aria-pressed',String(o===b)));ctx.clearRect(0,0,513,513);legend.textContent='Retrieving radar layer…';img.src=url('day'+i)};
      out.querySelector('.obsTabs').append(b);return b
     });buttons[Math.max(0,d.days.findIndex(a=>a[1]===1||a[1]===0))].click()
    }
   }
   if(key==='radar'){
    note('Microsoft Planetary Computer · Sentinel-1 RTC','Each 2.24 km cell compares mean VV radar return in decibels. Amber is an increase, blue a decrease. Moisture and land use can cause change. Damage requires independent evidence.');
    out.innerHTML=d.scenes.length?'<h3>Relative orbit '+d.orbit[0]+' · '+esc(d.orbit[1])+'</h3>'+d.scenes.map((s,i)=>'<p>'+utc(d.dates[i])+' UTC<br><small>'+esc(s)+'</small></p>').join(''):'No matching acquisitions found.';
    if(d.scenes.length)out.insertAdjacentHTML('beforeend',d.cells?'<div class="obsGrid" style="--cols:9">'+d.cells.map(v=>'<span style="background:'+(v==null?'#242a31':v>0?'#874f34ba':'#265579ad')+'">'+(v??'—')+'</span>').join('')+'</div><p>North ↑ · Centre cell contains the point. — means insufficient common coverage.</p>':'<p>Scene metadata only. Radar pixels unavailable. No damage assessment.</p>')
   }
   if(key==='radar'&&d.cells){
    const map=out.querySelector('.obsGrid'),dy=10.08/111.32,dx=dy/Math.cos(y*Math.PI/180);
    map.classList.add('obsGeo');map.style.aspectRatio='1';
    geography(map,x-dx,y+dy,2*dx,2*dy,signal)
   }
   info.insertAdjacentHTML('beforeend','<p>Checked '+utc(d.checked)+' UTC</p>')
  }catch(e){
   if(signal.aborted)return;
   if(key==='gnss'){
    timer=setTimeout(()=>load(true),61000);
    if(quiet && out.querySelector('.obsGrid')){
     if(!info.querySelector('.obsRetry'))info.insertAdjacentHTML('afterbegin','<p role="alert" class="obsRetry">Refresh unavailable. Showing an older sample. Retrying in one minute.</p>');
     return
    }
   }
   out.textContent='Observation unavailable. Refresh to retry or choose another point.'
  }
 }
 load();return ()=>{closed=true;controller?.abort();clearTimeout(timer)}
}
})();
