/* Forecasts are issued and verified by forecast.py. The browser only selects evidence. */
(() => {
  const panel=document.createElement('dialog');
  panel.id='forecast';
  panel.setAttribute('aria-label','European warm night forecasts');
  document.body.append(panel);
  const el=s=>panel.querySelector(s);
  const stamp=d=>d?d.slice(0,16).replace('T',' ')+' UTC':'—';
  const date=d=>d?new Date(d+'T00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'}):'—';
  const deg=x=>x==null?'—':x.toFixed(1)+'°';
  const pct=x=>x==null?'—':(100*x).toFixed(0)+'%';
  const signed=x=>x==null?'—':(x>0?'+':'')+deg(x);
  const escape=v=>String(v).replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
  const countries=new Intl.DisplayNames(['en'],{type:'region'});
  const country=code=>countries.of(data.sites[code].country);
  const age=r=>r?Math.floor((Date.now()-Date.parse(r.time))/60000):Infinity;
  const fresh=r=>age(r)>=0&&age(r)<90;
  const matchKey=t=>t.toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  let query='';
  let data,selected,lead,mode,region,scoreSet,abort,poll,closing;
  const section=()=>el('.fContent');
  const label=code=>escape(data.sites[code].name);
  const pick=(key,choices,active)=>choices.map(([id,text])=>`<button data-${key}="${id}" aria-pressed="${id===active}">${text}</button>`).join('');
  function open(how='pushState'){
    if(panel.open)return;
    query='';data=null;selected=null;mode='outlook';region='all';lead=1;scoreSet='replay';closing=false;
    history[how]({...history.state,forecast:true,view:'weather'},'','#forecast');
    panel.innerHTML=`<header><button id="fBack">← Weather</button><strong>Warm nights</strong>
      <nav aria-label="Forecast workspace"></nav><a href="/api/forecast/evidence" download hidden>Export evidence ↓</a>
      <button id="fClose" aria-label="Close forecast">×</button></header><main class="fContent"></main>`;
    panel.showModal();
    el('#fBack').onclick=el('#fClose').onclick=()=>panel.close();
    load();
  }
  panel.onclose=()=>{
    clearTimeout(poll);abort?.abort();
    if(!closing && location.hash==='#forecast'){
      const state={...history.state};delete state.forecast;
      history.replaceState(state,'','#weather');
      document.getElementById('forecastLink')?.focus({preventScroll:true});
    }
  };
  function loading(){
    section().innerHTML=`<div class="fBusy" role="status"><p>Checking model runs and station observations…</p>
        <div>${'<i></i>'.repeat(9)}</div><aside>${'<i></i>'.repeat(5)}</aside></div>`;
  }
  async function load(attempt=0){
    clearTimeout(poll);abort?.abort();
    const req=abort=new AbortController();
    if(!data&&!attempt) loading();
    const timer=setTimeout(()=>req.abort(),12000);
    try{
      const response=await fetch('/api/forecast',{cache:'no-store',signal:req.signal});
      if(!response.ok)throw Error();
      const result=await response.json();
      if(!panel.open||req!==abort)return;
      if(result.state==='starting' && attempt<45){
        poll=setTimeout(()=>load(attempt+1),2000);return;
      }
      if(!result.sites||!result.models)throw Error();
      const changed=data?.updated!==result.updated||data?.state!==result.state;
      data=result;
      if(changed)draw();
      poll=setTimeout(()=>load(),data.rapid?.checked ? 300000 : 30000);
    }catch{
      if(req!==abort||!panel.open)return;
      if(data){data.state='retained';draw();}
      else section().innerHTML='<div class="fMessage" role="alert"><h1>Forecast service unavailable</h1><p>Open Vigia through its server to check forecasts and recorded outcomes.</p><button id="fRetry">Try again</button></div>';
      poll=setTimeout(()=>load(),60000);
    }finally{clearTimeout(timer)}
  }
  function draw(){
    const keep=document.activeElement?.outerHTML;
    const searchFocus=document.activeElement===el('.fSearch');
    const scroll=el('.fRows')?.scrollTop||0;
    const expanded=el('.fInspector details')?.open;

    el('header nav').innerHTML=pick('mode',[['outlook','Outlook'],['quality','Verification']],mode);
    el('header a').hidden=false;
    const stale=data.state==='retained'||data.today!==new Date().toISOString().slice(0,10);
    const notice=stale?'Refresh failed or overdue. Last check '+stamp(data.updated)+'.':
      data.status==='recorded'?'':data.status==='awaiting'?'Today’s 00 UTC run is checked from 08 UTC.':'Today’s complete forecast run is unavailable.';
    section().innerHTML=(notice?`<div class="fWarn" role="status">${notice} ${data.current?'Showing the '+data.current+' issue.':'Only archived data is shown.'} <button id="fRetry">Check again</button></div>`:'')+
      (mode==='quality'?quality():outlook())+
      `<footer>Open-Meteo · ECMWF, NOAA &amp; DWD &nbsp; / &nbsp; <a href="https://aviationweather.gov/" target="_blank" rel="noopener">NOAA Aviation Weather</a> · <a href="https://mesonet.agron.iastate.edu/request/download.phtml" target="_blank" rel="noopener">Iowa Environmental Mesonet</a> &nbsp; / &nbsp; NOAA GHCN-Daily &nbsp; · &nbsp; <a href="/FORECAST.md" target="_blank" rel="noopener">Method &amp; limitations ↗</a></footer>`;
    if(el('.fRows')){
      el('.fRows').scrollTop=scroll;
      el('.fSearch').value=query;
      filterRows();
      if(searchFocus)el('.fSearch').focus({preventScroll:true});
      if(expanded&&el('.fInspector details'))el('.fInspector details').open=true;
    }
    if(keep){
      const fingerprint=s=>s.replace(/aria-pressed="(true|false)"/g,'');
      [...panel.querySelectorAll('button')].find(n=>fingerprint(n.outerHTML)===fingerprint(keep))?.focus({preventScroll:true});
    }
  }
  function days(){
    const dates=[1,2,3].map(d=>data.shown.find(r=>r.days===d)?.target);
    return `<div class="fSeg" role="group" aria-label="Forecast day">${pick('lead',[1,2,3].map(d=>[d,'Day '+d+(mode==='outlook'&&dates[d-1]?' · '+date(dates[d-1]):'')]),lead)}</div>`;
  }
  function outlook(){
    const rows=data.shown.filter(row=>row.days===lead).sort((a,b)=>(b.chance??-1)-(a.chance??-1));
    if(!rows.length)return days()+'<div class="fMessage"><h1>No recorded forecast yet</h1><p>Vigia checks the 00 UTC model cycle daily. See Verification for the archived comparison.</p></div>';
    const r=rows.find(p=>p.station===selected)||rows[0];selected=r.station;
    const scored=rows.filter(v=>v.chance!=null);
    const preview=!data.current;
    const count=new Set(rows.map(v=>data.sites[v.station].country)).size;
    const reporting=rows.filter(v=>fresh(data.sites[v.station].nearby)).length;

    return `<div class="fTitle"><div><div class="fKicker">Europe &nbsp; / &nbsp; ${preview?'Historical reconstruction':'Research forecast'} &nbsp; · &nbsp; ${r.run} &nbsp;00 UTC</div>
      <h1>Where could nights stay unusually warm?</h1>
      <p>Chance that the daily low exceeds the local seasonal threshold. No public warnings are issued.</p></div>${days()}</div>
      <div class="fSplit"><section class="fList"><div class="fListHead"><h2>${date(r.target)} · Station outlook</h2><span>${scored.length} of ${rows.length} scored</span></div>
      <input class="fSearch" type="search" placeholder="Find a station or country" aria-label="Find a station or country">
      <div class="fScope"><span>${count} countries · ${rows.length} stations</span>${preview?'':`<span>${reporting} recent airport readings</span>`}</div>
      <div class="fRow fLabels"><span>Station</span><span class="fNow">Nearby now</span><span>Low</span><span>Local limit</span><span>Chance</span></div>
      <div class="fRows">${rows.map(v=>`<button class="fRow" data-site="${v.station}" aria-pressed="${v.station===selected}">
         <span>${label(v.station)}<small>${escape(country(v.station))}</small></span>
         <span class="fNow">${!preview&&fresh(data.sites[v.station].nearby)?deg(data.sites[v.station].nearby.temp):'—'}</span><strong>${deg(v.adjusted)}</strong><span>${deg(v.cut)}</span>
         <span class="fOdds ${v.chance>=.5?'high':''}">${v.chance==null?'<small>Unscored</small>':`<i><b style="width:${100*v.chance}%"></b></i>${pct(v.chance)}`}</span></button>`).join('')}
      <p class="fNone" hidden>No matching stations. Try a country or an airport code.</p></div>
      <p class="fFoot">Nearby readings are less than 90 minutes old and within 25 km. Temperatures in °C. The local limit is the 90th percentile of daily lows around this date in 1991–2020. A missing score means there is too little evidence.</p>
      </section><aside class="fInspector">${detail(r)}</aside></div>`;
  }
  function filterRows(){
    const filter=matchKey(query.trim());
    let visible=0;
    for(const row of panel.querySelectorAll('button.fRow')){
      const key=row.dataset.site;
      const s=data.sites[key];
      row.hidden=!matchKey([s.name,country(key),s.country,key,s.nearby?.airport].join(' ')).includes(filter);
      if(!row.hidden)visible++;
    }
    el('.fNone').hidden=visible>0;
  }
  panel.addEventListener('input',e=>{
    if(!e.target.matches('.fSearch'))return;
    query=e.target.value;filterRows();el('.fRows').scrollTop=0;
  });
  function stationFeed(s){
    if(!data.current)return '';
    const n=s.nearby;
    if(!n)return '<p>No recent airport report matched within 25 km.</p>';
    const day=n.yesterday;
    const state=fresh(n)?deg(n.temp)+'C · '+age(n)+' min ago':'No recent reading';
    return `<div class="fRapid"><div class="fLine">Nearby air temperature<b>${state}</b></div>
      <p>${escape(n.airport)} · ${n.km.toFixed(1)} km away · ${escape(n.provider)} METAR<br>Last report ${stamp(n.time)}</p>
      <div class="fLine">${date(day.date)} · Sampled low<b>${day.minimum==null?'Incomplete':deg(day.minimum)+'C'}</b></div>
      <p>${day.hours} of 24 UTC hours reported. Airport readings give local context. Only the daily station record verifies the forecast.</p></div>`;
  }
  function detail(r){
    const s=data.sites[r.station];
    const reason=r.cut==null?'The 1991–2020 record is too sparse to set a reliable local threshold for this date.':
      r.central==null?'A provider is missing a complete 24-hour forecast.':r.chance==null?'At least 30 earlier forecast and observation pairs are needed. '+r.n+' are available.':'';
    const v=data.shown.filter(p=>p.station===r.station).sort((a,b)=>a.days-b.days);
    const diff=r.adjusted-r.cut;
    const lag=r.trainEnd?Math.floor((Date.parse(r.run)-Date.parse(r.trainEnd))/86400000):null;
    const note=lag>30?
      `<p class="fWarn">Station data lag · The last paired reading used for this forecast was ${r.trainEnd}, ${lag} days before the run. Verification may take weeks.</p>`:
      r.trainEnd?`<p>Last reading used for calibration · ${r.trainEnd}</p>`:'';

    return `<div class="fKicker">${escape(country(r.station))} &nbsp; / &nbsp; ${date(r.target)}</div>
      <h2 tabindex="-1">${label(r.station)}</h2>
      ${reason?`<p class="fWarn">${reason}</p>`:`<div class="fFeature"><strong>${pct(r.chance)}</strong><span>chance of a low above <b>${deg(r.cut)}C</b><br>Estimated low <b>${deg(r.adjusted)}C</b></span></div>
      <p>${Math.abs(diff)<.05?'At the local threshold':deg(Math.abs(diff))+'C '+(diff>0?'above':'below')+' the local threshold'}. Estimated range ${deg(r.interval[0])} to ${deg(r.interval[1])}C based on earlier forecast errors.</p>`}
      ${stationFeed(s)}
      ${note}
      ${v.some(x=>x.adjusted!=null)?chart(v):''}
      <h3>Model estimates <small>Daily low · °C</small></h3>
      ${Object.entries(data.models).map(([k,name])=>`<div class="fLine">${name}<b>${deg(r.raw[k])}</b></div>`).join('')}
      <div class="fLine">Middle estimate<b>${deg(r.central)}</b></div>
      <div class="fLine">Local correction<b>${signed(r.bias?.central)}</b></div>
      <details><summary>How was this calculated?</summary>
       <p>Each model supplies 24 hourly temperatures for the UTC day. Vigia takes the lowest value from each model, then the median across models. A daily minimum can occur outside nighttime hours.</p>
       ${r.bias?`<p>We added the average local error from ${r.n} paired days between ${r.trainStart} and ${r.trainEnd}. The range uses the 10th and 90th percentiles of those errors.</p>`:''}
       ${r.chance!=null?`<p>${r.above} of these ${r.n} past errors would put the current estimate above the limit. Adding one example on each side prevents absolute certainty. This probability is experimental.</p>`:''}
       <p>${r.issued?'Recorded '+stamp(r.issued)+' · '+r.leadHours.toFixed(1)+' h before the UTC day began.':'Reconstructed after the event. Actual lead time unknown.'} ${r.issued?'Latest station reading on file · '+(s.last||'unknown')+(!s.refreshed?' · retained data':'')+'.':''}</p>
       <p><a href="${escape((data.sources?.[r.forecastHash]||data.source).url)}" target="_blank" rel="noopener">Original model run ↗</a> &nbsp; <a href="${escape(s.url)}" target="_blank" rel="noopener">Station record ↗</a></p>
      </details><button class="fNext" data-review="${r.station}">Check this station’s track record →</button>`;
  }
  function chart(rows){
    const vals=rows.flatMap(r=>[r.cut,r.adjusted,...(r.interval||[])]).filter(x=>x!=null);
    const lo=Math.floor(Math.min(...vals))-1,hi=Math.ceil(Math.max(...vals))+1;
    const y=v=>24+100*(hi-v)/(hi-lo),x=d=>68+113*(d-1);
    const line=k=>rows.map((r,i)=>i&&r[k]!=null&&rows[i-1][k]!=null?`<path d="M${x(rows[i-1].days)} ${y(rows[i-1][k])} L${x(r.days)} ${y(r[k])}" stroke="${k==='cut'?'#ffbf81':'#85ceff'}" stroke-width="2" ${k==='cut'?'stroke-dasharray="5 4"':''}/>`:'').join('');
    return `<figure><figcaption><span>Forecast low</span><span>Local limit</span></figcaption><svg viewBox="0 0 355 158" role="img" aria-label="${rows.map(r=>date(r.target)+' low '+deg(r.adjusted)+' limit '+deg(r.cut)).join(', ')}">
      <rect x="${x(lead)-46}" y="4" width="92" height="149" rx="5" fill="#1c2b37"/>
      ${[hi,Math.floor((hi+lo)/2),lo].map(v=>`<path d="M30 ${y(v)}h320" stroke="#394855"/><text x="10" y="${y(v)+4}">${v}°</text>`).join('')}
      ${line('cut')}${line('adjusted')}
      ${rows.map(r=>`<g transform="translate(${x(r.days)},0)">${r.interval?`<path stroke="#87cfff" opacity=".32" stroke-width="14" d="M0 ${y(r.interval[0])}V${y(r.interval[1])}"/><path stroke="#91d3ff" stroke-width="4" d="M-8 ${y(r.adjusted)}h16"/>`:''}
      ${r.cut==null?'':`<path stroke="#ffbf81" stroke-width="2" d="M-8 ${y(r.cut)}h16"/>`}<text y="145">${date(r.target)}</text></g>`).join('')}
      </svg></figure>`;
  }
  function quality(){
    const summer=scoreSet==='summer',archived=scoreSet!=='verified', stats=data[scoreSet][region+'-'+lead];
    const site=selected||'SP000003195';
    const compare=stats && stats.models.adjusted;
    const rate=(hits,total)=>total?Math.round(hits/total*100)+'%':'—';
    const history=summer?`June–August 2026 · ${data.summerSites.length} stations outside Iberia, held apart from the original benchmark. Same model rules and 50% cutoff. ${data.summerDays} archived runs and revised observations, with a 14-day calibration delay. Missing runs are excluded.`:archived?`${data.days} original forecast runs retrieved later. The reconstruction uses revised station readings with a 14-day delay. Actual publication times are unknown.`:
      `${data.settled} scored predictions checked · ${data.pending} waiting for observations · ${data.gaps} unscored across all stations and lead times. Only predictions stored before the day began count here.`;
    return `<div class="fTitle"><div><div class="fKicker">Europe &nbsp; / &nbsp; Verification</div>
      <h1>How often did we get it right?</h1><p>Every comparison uses the same station-days. A day counts as unusually warm when its recorded minimum exceeds the local limit.</p></div>${days()}</div>
      <div class="fFilters"><div class="fSeg">${pick('sample',[['replay','Iberian replay'],...(data.summerDays?[['summer','Summer test']]:[]),['verified','Recorded forecasts']],scoreSet)}</div>
       <div class="fSeg">${pick('region',[['all','All stations'],...(summer?[]:[['SP','Spain'],['PO','Portugal']]),...(summer?[]:[[site,label(site)]])],region)}</div></div>
      <p class="fFoot">${history}</p>
      ${summer?`<div class="fSampleSites">${pick('region',data.summerSites.map(k=>[k,label(k)]),region)}</div>`:''}
      ${!stats?`<div class="fMessage"><h2>${archived?'No eligible station-days':'No verified forecasts for this selection yet'}</h2><p>${archived?'We need a seasonal threshold, three complete model estimates and 30 earlier paired days to score a local forecast.':'Vigia waits for the day to end and for NOAA to publish a quality-controlled minimum. Some stations report weeks later. Missing measurements stay unverified.'}</p></div>`:
      `<div class="fSplit"><section class="fList"><div class="fListHead"><h2>${stats.n.toLocaleString('en-GB')} station-days</h2><span>${stats.start} – ${stats.end}</span></div>
      <div class="fMetrics">${[['Warm days caught',pct(compare.recall),compare.hits+' of '+(compare.hits+compare.missed)],['Correct flags',pct(compare.precision),compare.false+' false alarms'],['First days caught',rate(compare.firstHits,compare.first),compare.firstHits+' of '+compare.first]].map(([k,v,t])=>`<div>${k}<b>${v}</b>${t}</div>`).join('')}</div>
      <div class="fScroll"><table><caption>Forecast performance · Day ${lead}</caption>
       <thead><tr><th>Method</th><th>Recall</th><th>Precision</th><th>Misses</th><th>False flags</th><th>Mean error¹</th></tr></thead>
       <tbody>${Object.entries(stats.models).map(([k,m])=>`<tr><th>${({central:'Median',adjusted:'Vigia',...data.models})[k]}</th><td>${pct(m.recall)}</td><td>${pct(m.precision)}</td><td>${m.missed}</td><td>${m.false}</td><td>${m.mae.toFixed(2)}°</td></tr>`).join('')}</tbody></table></div>
       <p>Recall measures how many warm days we caught. Precision measures how many flagged days turned out warm. A first day follows a known day at or below its limit.</p>
       <p>Vigia flags a day at 50% probability or higher. Each other method flags a day if its low exceeds the local limit. ¹ Average absolute error in °C. Lower is better.</p>
       ${stats.persistence?.three?`<table><caption>Would the previous rule have worked?</caption>
       <thead><tr><th>Rule</th><th>Recall</th><th>Precision</th><th>Misses</th><th>False flags</th></tr></thead>
       <tbody>${Object.entries(stats.persistence).map(([k,m])=>`<tr><th>${{one:'One warm day',three:'Three in a row',adjusted:'Vigia'}[k]}</th><td>${pct(m.recall)}</td><td>${pct(m.precision)}</td><td>${m.missed}</td><td>${m.false}</td></tr>`).join('')}</tbody></table>
       <p>Same ${stats.persistence.three.n} station-days with all three prior lows known. The old rules assume those readings were already available. Vigia uses model forecasts and readings at least 14 days old.</p>`:''}
       <p>Forecasts use hourly values in UTC. Station daily reporting windows can differ. These counts describe the selected observations, with no adjustment for correlated days or nearby stations.</p>
       </section><aside class="fInspector"><div class="fKicker">Calibration</div><h2>Do the odds match reality?</h2>
       <p>For each probability range, compare the average prediction with the share of days that actually exceeded the limit.</p>
       <table><thead><tr><th>Chance</th><th>Predicted</th><th>Actual</th><th>Days</th></tr></thead><tbody>
       ${stats.reliability.map((b,i)=>`<tr><th>${i*20}–${i*20+20}%</th><td>${pct(b.predicted)}</td><td>${pct(b.observed)}</td><td>${b.n}</td></tr>`).join('')}</tbody></table>
       <h3>Probability error <small>Brier score</small></h3><div class="fLine">Vigia<b>${stats.brier.toFixed(3)}</b></div><div class="fLine">Fixed 10% chance<b>${stats.reference.toFixed(3)}</b></div>
       <p>Lower is better. The reference always predicts the historical one-in-ten rate. Small samples can shift sharply with a single event.</p></aside></div>`}
      <button class="fNext" data-mode="outlook">← Return to outlook</button>`;
  }
  panel.addEventListener('click',e=>{
    const button=e.target.closest('button');
    if(!button)return;
    const d=button.dataset;
    if(button.id==='fRetry')return load();
    if(d.lead)lead=Number(d.lead);
    else if(d.mode)mode=d.mode;
    else if(d.site){
      selected=d.site;
      if(!['all','SP','PO'].includes(region))region='all';
    }
    else if(d.review){
      region=d.review;mode='quality';
      scoreSet=data.summerSites?.includes(region)?'summer':/^(SP|PO)/.test(region)?'replay':'verified';
    }
    else if(d.region)region=d.region;
    else if(d.sample){scoreSet=d.sample;region='all';}
    else return;
    draw();
    if(d.site && matchMedia('(max-width: 900px)').matches) {
      el('.fInspector h2').focus({preventScroll:true});
      el('.fInspector').scrollIntoView({block:'start'});
    }else if(d.mode||d.review){panel.scrollTop=0;el('header [aria-pressed=true]').focus({preventScroll:true});}
    else if(d.lead)el('[data-lead][aria-pressed=true]').focus({preventScroll:true});
    else if(d.site)el('[data-site][aria-pressed=true]').focus({preventScroll:true});
  });
  window.VigiaForecast={open,leave(){closing=true;panel.close()}};
})();
