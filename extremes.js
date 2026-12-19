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
  // The three nights that decide a streak, each against its own thresholds. The smallest
  // margin is the reading a revision would most easily overturn.
  function proof(s){
    const days=[index-2,index-1,index].map(j=>({j,r:at(s,j)})).filter(d=>d.r&&d.r[1]!=null&&d.r[0]!=null);
    if(days.length<2)return '';
    // Scale to each low and the threshold it is closest to, so a 0.1 °C margin is visible.
    const near=r=>Math.abs(r[0]-r[3])<=Math.abs(r[0]-r[1])?r[3]:r[1];
    const vals=days.flatMap(d=>[d.r[0],near(d.r)]), pad=Math.max(0.6,(Math.max(...vals)-Math.min(...vals))*0.35);
    const hi=Math.max(...vals)+pad, lo=Math.min(...vals)-pad;
    const y=v=>Math.max(14,Math.min(126,18+104*(hi-v)/(hi-lo))), cx=n=>58+(n*114);
    const inside=v=>v<=hi&&v>=lo;
    const margin=r=>r[0]>r[3]?r[0]-r[3]:r[0]<r[1]?r[0]-r[1]:null;
    const beyond=days.filter(d=>margin(d.r)!=null);
    const close=beyond.length?beyond.reduce((a,b)=>Math.abs(margin(a.r))<=Math.abs(margin(b.r))?a:b):null;
    const cols=days.map((d,n)=>{
      const r=d.r,m=margin(r),x=cx(n),warm=m>0,edge=m==null?null:warm?r[3]:r[1],tight=close&&close.j===d.j;
      return `<g class="xp${tight?' xpTight':''}">
        <rect x="${x-26}" y="${y(r[3])}" width="52" height="${Math.max(1,y(r[1])-y(r[3]))}" rx="3" fill="#1f3445"/>
        ${inside(r[3])?`<line x1="${x-30}" x2="${x+30}" y1="${y(r[3])}" y2="${y(r[3])}" stroke="#ffad76" stroke-dasharray="3 3"/>`:''}
        ${inside(r[1])?`<line x1="${x-30}" x2="${x+30}" y1="${y(r[1])}" y2="${y(r[1])}" stroke="#75c9ff" stroke-dasharray="3 3"/>`:''}
        ${m!=null?`<line x1="${x}" x2="${x}" y1="${y(edge)}" y2="${y(r[0])}" stroke="${warm?'#ffad76':'#75c9ff'}" stroke-width="${tight?3:2}"/>`:''}
        <circle cx="${x}" cy="${y(r[0])}" r="${tight?5.5:4.5}" fill="${m==null?'#e8f4ff':warm?'#ffad76':'#75c9ff'}" stroke="#0b1117" stroke-width="1.5"/>
        <text x="${x+9}" y="${y(r[0])+4}" class="xpVal">${r[0].toFixed(1)}°</text>
        ${m!=null?`<text x="${x}" y="${(warm?Math.min(y(edge),y(r[0])):Math.max(y(edge),y(r[0])))+(warm?-7:15)}" text-anchor="middle" class="xpMargin">${m>0?'+':'−'}${Math.abs(m).toFixed(1)}°</text>`:''}
        <text x="${x}" y="144" text-anchor="middle" class="xpDay">${label(d.j)}</text></g>`;
    }).join('');
    const note=close&&Math.abs(margin(close.r))<0.5
      ?`<p class="xpNote"><b>Closest call · ${label(close.j)}.</b> The low cleared its threshold by ${Math.abs(margin(close.r)).toFixed(1)} °C. A revision of that size to this one reading would ${Math.abs(run(s,index))>=3?'break the streak':'change the result'}.</p>`
      :'';
    return `<svg class="xProofChart" viewBox="0 0 344 152" role="img" aria-label="Daily low for each of the last three days against its warm and cold thresholds">${cols}</svg>
      <div class="xpKey"><span><i style="background:#ffad76"></i>Warm threshold (P90)</span><span><i style="background:#75c9ff"></i>Cold threshold (P10)</span></div>${note}`;
  }
  function inspect(){
    const s=station,r=at(s,index),k=r?.[6], warm=k>0;
    el('#xDetail').innerHTML=`<div class="xTag">${label(index,true)} &nbsp; / &nbsp; ${s.code.startsWith('PO')?'Portugal':'Spain'}</div>
      <h2>${s.name}</h2><div class="xMetric">${temp(r?.[0])} <small>daily minimum</small></div>
      <strong class="xVerdict" data-tone="${k?(warm?'up':'down'):''}">${!s.rows?'Station unavailable':!r?'No reading on this date':r[1]==null?'Insufficient history':k==null?'Incomplete three-day window':!k?'Within the local range':
      (Math.abs(k)>=3?'At least ':'')+Math.abs(k)+(Math.abs(k)===1?' day':' days')+(warm?' above the warm threshold':' below the cold threshold')}</strong>
      ${r?.[1]!=null?`<p>Typical lows for this date range from ${temp(r[1])} to ${temp(r[3])}. The median is ${temp(r[2])}.</p>`:''}
      ${s.rows?chart(s):''}
      <h3>Last three days</h3>${s.rows?proof(s):''}${[index-2,index-1,index].map(j=>{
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
