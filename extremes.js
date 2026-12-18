/* Daily minima. All threshold decisions come from extremes.py. */
(() => {
  const panel = document.createElement('dialog');
  panel.id = 'extremes';
  panel.setAttribute('aria-label','Daily extremes in Iberia');
  document.body.append(panel);
  const el = s => panel.querySelector(s), day = 86400000;
  let data, index, station, peak, newest, timer, request, returning;
  const iso = i => new Date(Date.parse(data.start) + i*day).toISOString().slice(0,10);
  const label = (i,year=false) => new Date(iso(i)).toLocaleDateString('en-GB',{
    day:'numeric', month:'short',year:year?'numeric':undefined,timeZone:'UTC'});
  const temp = x => x == null ? '—' : x.toFixed(1)+'°';
  const at = (s,i) => s.rows?.[i];
  const run = (s,i) => at(s,i)?.[6];
  const persistent = (s,i) => Math.abs(run(s,i))>=3;
  const category = r => r?.[6]==null ? 'gap' : r[6]===0 ? 'normal' :
    (r[6]>0?'warm':'cold') + (Math.abs(r[6])>=3?' sustained':'');
  function open(mode='pushState'){
    if(panel.open)return;
    data=null; returning=false;
    history[mode]({...history.state,view:'weather',extremes:true},'','#extremes');
    panel.innerHTML=`<header><button id="xBack">← Weather</button><strong>Daily extremes</strong>
      <button id="xExport" disabled>Export evidence ↓</button><button id="xClose" aria-label="Close daily extremes">×</button></header>
      <div class="xBody"><section class="xMain"><div class="xTag">Spain & Portugal &nbsp; / &nbsp; Station archive</div>
      <h1>Where did unusual lows persist?</h1>
      <p>Find three or more consecutive days when the daily minimum stayed unusually warm or cold for that station and season.</p>
      <div id="xContent"></div></section><aside id="xDetail"></aside></div>`;
    panel.showModal();
    el('#xClose').onclick=el('#xBack').onclick=()=>panel.close();
    el('#xExport').onclick=download;
    load();
  }
  panel.onclose=()=>{
    clearTimeout(timer);request?.abort();
    if(!returning && location.hash==='#extremes'){
      const state={...history.state}; delete state.extremes;
      history.replaceState(state,'','#weather');
    }
    document.querySelector('#dailyLink')?.focus({preventScroll:true});
  };
  panel.onkeydown=e=>e.stopPropagation();
  function leave(){returning=true;panel.close()}
  function skeleton(count){
    return '<div class="xWaiting">'+ '<i></i>'.repeat(count)+'</div>';
  }
  async function load(){
    const controller=request=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),15000);
    try{
      el('#xContent').innerHTML='<p role="status">Checking NOAA station records…</p>'+skeleton(12);
      el('#xDetail').innerHTML=skeleton(5);
      const response=await fetch('/api/extremes',{signal:controller.signal,cache:'no-store'});
      if(!response.ok)throw Error();
      const next=await response.json();
      if(!panel.open || controller!==request)return;
      const ready=next.stations.filter(s=>s.rows);
      if(next.stations.some(s=>s.status==='checking')){
        el('[role=status]').textContent='Checking station records · '+ready.length+' of '+next.stations.length+' retrieved';
        timer=setTimeout(load,1100);
        return;
      }
      if(!ready.length)throw Error();
      data=next;
      const last=ready[0].rows.length-1, first=last-364;
      newest=peak=null;
      let max=0;
      for(let i=first;i<=last;i++){
        if(ready.some(s=>at(s,i)))newest=i;
        const n=ready.filter(s=>persistent(s,i)).length;
        if(n && n>=max){max=n;peak=i}
      }
      if(newest==null)throw Error();
      el('#xContent').innerHTML=`<div class="xTools"><h2 id="xDate"></h2>
        <button id="xPeak" title="Most stations with persistent extremes on the same day in the past year">Widest overlap</button>
        <button id="xNew">Latest reading</button></div>
        <div id="xStatus" aria-live="polite"></div><div id="xTable"></div>
        <div class="xLegend"><span><i class="warm sustained"></i>Warm streak</span><span><i class="cold sustained"></i>Cold streak</span>
        <span><i class="warm"></i><i class="cold"></i>1–2 days</span><span><i class="normal"></i>Typical</span><span><i class="gap"></i>Insufficient data</span></div>
        <div class="xSlide"><button id="xPrev" aria-label="Previous day">←</button><input id="xRange" aria-label="Observation date" type="range" min="${first}" max="${last}"><button id="xNext" aria-label="Next day">→</button></div>
        <div class="xEnds"><span>${label(first,true)}</span><span>${label(last,true)}</span></div>
        <p>Archive only · Latest observation ${label(newest,true)}. Station updates can lag by weeks. ${data.stations.length-ready.length} unavailable · ${ready.filter(s=>s.status==='retained').length} cached after a failed refresh.</p>`;
      el('#xPeak').disabled=peak==null;
      el('#xPeak').onclick=()=>choose(peak);
      el('#xNew').onclick=()=>choose(newest);
      el('#xRange').oninput=e=>choose(+e.target.value,station);
      el('#xPrev').onclick=()=>choose(index-1,station);
      el('#xNext').onclick=()=>choose(index+1,station);
      el('#xTable').onclick=e=>{
        const row=e.target.closest('[data-s]');
        if(row)choose(Number(e.target.dataset.i??index),data.stations[+row.dataset.s]);
      };
      choose(peak??newest);
    }catch{
      if(!panel.open||controller!==request)return;
      el('#xContent').innerHTML='<p role="alert">No station history available. Use the Vigia server and retry. Failed sources are checked again after five minutes.</p><button>Retry</button>';
      el('#xContent button').onclick=load;
      el('#xDetail').replaceChildren();
    }finally{clearTimeout(timeout)}
  }
  function choose(i,s){
    index=i;
    const all=data.stations, usable=all.filter(t=>run(t,i)!=null), hits=usable.filter(t=>persistent(t,i));
    station=s||hits[0]||usable[0]||all.find(t=>at(t,i))||all[0];
    const slider=el('#xRange');
    slider.value=i;
    slider.setAttribute('aria-valuetext',label(i,true));
    el('#xPrev').disabled=i<=+slider.min;
    el('#xNext').disabled=i>=+slider.max;
    el('#xDate').textContent=label(i,true);
    el('#xPeak').setAttribute('aria-pressed',i===peak);
    el('#xNew').setAttribute('aria-pressed',i===newest);
    el('#xStatus').textContent=(i===peak?'Most simultaneous streaks in 365 days · ':'')+
      (usable.length?hits.length+' of '+usable.length+' classifiable stations':'No classifiable stations')+
      (usable.length?' · '+hits.filter(t=>run(t,i)>0).length+' warm, '+hits.filter(t=>run(t,i)<0).length+' cold':'')+
      ' · '+(all.length-usable.length)+' unknown';
    const width=matchMedia('(max-width:620px)').matches?12:28,
      start=Math.max(+slider.min,Math.min(i-Math.floor(width*.72),+slider.max-width+1)),
      days=Array.from({length:width},(_,j)=>start+j);
    const focused=document.activeElement.closest('[data-s]')?.dataset.s;
    el('#xTable').style.setProperty('--days',width);
    el('#xTable').innerHTML='<div class="xRow xLabels"><span>Station</span><span>'+label(start)+'</span><span>'+label(start+width-1)+'</span><span>Low °C</span></div>'+
      all.map((t,n)=>`<div class="xRow" data-s="${n}" data-on="${t===station}">
        <button aria-pressed="${t===station}">${t.name}</button>
        ${days.map(j=>`<i class="${category(at(t,j))}${j===i?' xDay':''}" data-i="${j}" title="${label(j)} · ${temp(at(t,j)?.[0])}"></i>`).join('')}
        <strong>${temp(at(t,i)?.[0])}</strong></div>`).join('');
    if(focused)el('[data-s="'+focused+'"] button').focus({preventScroll:true});
    el('#xExport').disabled=!station.rows;
    inspect();
  }
  function chart(s){
    const points=s.rows.slice(Math.max(0,index-29),index+1).map(r=>r?.[1]==null?null:r);
    const vals=points.flatMap(r=>r?r.slice(0,4):[]);
    if(!vals.length)return '';
    const hi=Math.max(...vals)+1, lo=Math.min(...vals)-1;
    const y=v=>140-125*(v-lo)/(hi-lo), x=i=>7+330*i/(points.length-1);
    let paths='';
    points.forEach((r,j)=>{
      if(!r)return;
      const p=points[j-1];
      if(p)paths+=`<polygon fill="#274459" points="${x(j-1)},${y(p[1])} ${x(j)},${y(r[1])} ${x(j)},${y(r[3])} ${x(j-1)},${y(p[3])}"/>
        <line x1="${x(j-1)}" y1="${y(p[0])}" x2="${x(j)}" y2="${y(r[0])}" stroke="#e8f4ff" stroke-width="2"/>`;
      if(r[0]>r[3]||r[0]<r[1]||!p||!points[j+1])paths+=`<circle cx="${x(j)}" cy="${y(r[0])}" r="3" fill="${r[0]>r[3]?'#ffad76':r[0]<r[1]?'#75c9ff':'#fff'}"/>`;
    });
    return `<svg viewBox="0 0 344 150" role="img" aria-label="Daily minimum in white against the local 10th to 90th percentile band">${paths}</svg>
      <div class="xEnds"><span>${label(index-points.length+1)}</span><span>${label(index)}</span></div><p>White line · Daily low &nbsp; / &nbsp; Shaded band · Typical range</p>`;
  }
  function inspect(){
    const s=station,r=at(s,index),k=r?.[6], warm=k>0;
    el('#xDetail').innerHTML=`<div class="xTag">${label(index,true)} &nbsp; / &nbsp; ${s.code.startsWith('PO')?'Portugal':'Spain'}</div>
      <h2>${s.name}</h2><div class="xMetric">${temp(r?.[0])} <small>daily minimum</small></div>
      <strong class="xVerdict" data-tone="${k?(warm?'up':'down'):''}">${!s.rows?'Station unavailable':!r?'No reading on this date':r[1]==null?'Insufficient history':k==null?'Incomplete three-day window':!k?'Within the local range':
      (Math.abs(k)>=3?'At least ':'')+Math.abs(k)+(Math.abs(k)===1?' day':' days')+(warm?' above the warm threshold':' below the cold threshold')}</strong>
      ${r?.[1]!=null?`<p>Typical lows for this date range from ${temp(r[1])} to ${temp(r[3])}. The median is ${temp(r[2])}.</p>`:''}
      ${s.rows?chart(s):''}
      <h3>Last three days</h3>${[index-2,index-1,index].map(j=>{
        const a=at(s,j);
        return `<div class="xProof"><span>${label(j)}</span><b>${temp(a?.[0])}</b><span>${a?.[1]==null?'No comparison':a[0]>a[3]?'Above '+temp(a[3]):a[0]<a[1]?'Below '+temp(a[1]):'In range'}</span></div>`
      }).join('')}
      <details><summary>How we calculate this</summary><p>We compare each daily low with the same station’s 1991–2020 readings within seven calendar days of that date. ${r?.[4]?r[4]+' valid lows across '+r[5]+' years for the selected date.':''} We require 300 readings across 20 years. Each day must be strictly above its 90th or below its 10th percentile for three consecutive days in the same direction. Gaps reset the count.</p>
      <p>This measures daily minima. It cannot establish overnight exposure, a heatwave or an emergency. This archive can be revised.</p></details>
      ${s.rows?`<p>${s.status==='retained'?'Cached · ':''}Data through ${s.through} · Retrieved ${s.retrieved.slice(0,10)}</p><a href="${s.url}" target="_blank" rel="noopener">NOAA GHCN-Daily · ${s.code} ↗</a>`:''}`;
  }
  function download(){
    const {rows,...source}=station;
    const file={source,version:data.version,fields:data.fields,selected:iso(index),method:'1991–2020 ±7 days, nearest-rank P10/P90, minimum 300 days and 20 years. Signed runs require 3 consecutive valid dates. Missing days reset the run.',
      evidence:rows.slice(Math.max(0,index-29),index+1).reverse().map((row,j)=>({date:iso(index-j),row})).reverse()};
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify(file,null,2)],{type:'application/json'}));
    a.download='Vigia-'+source.code+'-'+iso(index)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  }
  matchMedia("(max-width:620px)").addEventListener("change",()=>{if(panel.open && data && el("#xRange"))choose(index,station)});
  window.VigiaExtremes={open,leave};
})();
