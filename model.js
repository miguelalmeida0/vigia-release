// Coordinates in [longitude, latitude]. Distances in km over a local tangent plane.
function incidentModel(area, dataset) {
  const scale=111.195*Math.cos(area.origin[1]*Math.PI/180);
  const dist=(a,b)=>Math.hypot((a[0]-b[0])*scale,(a[1]-b[1])*111.195);
  function segment(p,a,b){
    const x=(b[0]-a[0])*scale,y=(b[1]-a[1])*111.195;
    const dx=(p[0]-a[0])*scale,dy=(p[1]-a[1])*111.195;
    const t=Math.max(0,Math.min(1,(dx*x+dy*y)/(x*x+y*y||1)));
    return Math.hypot(dx-x*t,dy-y*t)
  }
  const along=(line,p)=>line.reduce((d,b,i)=>i?Math.min(d,segment(p,line[i-1],b)):d,Infinity);
  const vertices=dataset.vertices||[], ways=dataset.ways||[];
  const inbound=vertices.map(()=>[]), buckets=new Map();
  const key=(x,y)=>x+'/'+y;
  const bin=a=>[Math.floor(a[0]*scale),Math.floor(a[1]*111.195)];
  vertices.forEach((v,i)=>{
    const k=key(...bin(v));
    if(!buckets.has(k)) buckets.set(k,[]);
    buckets.get(k).push(i)
  });
  for (const [one,chain] of ways) for(let j=1;j<chain.length;j++){
    const a=chain[j-1],b=chain[j];
    inbound[b].push(a);
    if(!one) inbound[a].push(b)
  }
  function snap(v){
    const [x,y]=bin(v);
    let at=-1,min=.8;
    for(let i=x-1;i<=x+1;i++)for(let j=y-1;j<=y+1;j++)
      for(const n of buckets.get(key(i,j))||[]){
        const d=dist(v,vertices[n]);
        if(d<min){min=d;at=n}
      }
    return at
  }
  const targets=area.routes.map(r=>snap([r.h.lon,r.h.lat]));
  const cells=(dataset.cells||[]).filter(v=>v[2]===null||v[2]>0).map(v=>({p:v,n:snap(v)}));
  // Reverse reachability preserves one-way restrictions. Each cell contributes once.
  const cache=new Map();
  function reachable(target,cut){
    const id=target.join(',')+':'+(cut?cut.join(','):'');
    if(cache.has(id))return cache.get(id);
    const seen=new Uint8Array(vertices.length);
    const q=target.filter(i=>i>=0);
    for(const n of q)seen[n]=1;
    for(let k=0;k<q.length;k++){
      const n=q[k];
      for(const i of inbound[n]){
        if(seen[i]||cut&&segment(cut,vertices[n],vertices[i])<=.09)continue;
        seen[i]=1;q.push(i);
      }
    }
    if(cache.size>=20)cache.clear();
    cache.set(id,seen);
    return seen
  }
  const base=reachable(targets,null);
  function project(plan,events,now,minutes){
    const time=now+minutes*60000,cut=plan.close&&minutes>=plan.delay;
    const radius=plan.radius+minutes/60*plan.growth;
    const routes=area.routes.map((r,i)=>{
      const matches=e=>e.site===i&&e.service===plan.service;
      const last=kind=>events.findLast(e=>matches(e)&&kind.includes(e.kind));
      const accept=last(['accept','withdraw']);
      const service=last(['outage','restore']);
      const active=e=>e&&e.at<=time&&e.at+e.ttl*60000>time;
      const down=service?.kind==='outage'&&active(service);
      const pending=service?.kind==='outage'&&!active(service);
      const shared=along(r.line,plan.pin)<=.09;
      const blocked=cut&&shared;
      const valid=accept?.kind==='accept'&&active(accept)&&(!service||accept.rev>service.rev);
      const eligible=!blocked&&!down&&!pending&&r.minutes<=plan.limit&&r.snap<=300;
      const places=valid&&eligible?accept.places:0;
      const reason=blocked?'Path interrupted':down?'Service suspended':pending?'Recheck service':r.snap>300?'Endpoint gap':r.minutes>plan.limit?'Over time limit':!valid?accept?'Reconfirm intake':'Intake unknown':places?places+' places reported':'No intake';
      return {...r,i,blocked,shared,down,pending,valid,accept,service,places,eligible,reason}
    });
    const connected=reachable(targets.filter((_,i)=>!routes[i].down&&!routes[i].pending),cut?plan.pin:null);
    let exposed=0,isolated=0,unknown=0,incomplete=!cells.length;
    const population=cells.map(({p,n})=>{
      const hit=dist(plan.pin,p)<=radius;
      if(p[2]===null&&hit)incomplete=true;
      if(hit)exposed+=p[2]||0;
      const lost=hit&&base[n]&&!connected[n];
      if(lost)isolated+=p[2];
      if(hit&&!base[n])unknown+=p[2];
      return {p,hit,lost}
    });
    const places=routes.reduce((s,r)=>s+r.places,0);
    const gap=Math.max(0,plan.demand-places);
    const shared=routes.filter(r=>r.shared).length;
    const blocked=routes.filter(r=>r.blocked).length;
    const ranking=routes.filter(r=>r.places).sort((a,b)=>a.minutes-b.minutes);
    let remaining=plan.demand;
    const allocation=ranking.map(r=>{
      const count=Math.min(remaining,r.places);remaining-=count;
      return {site:r.h.name,count}
    }).filter(a=>a.count);
    const expiries=events.filter(e=>e.ttl&&e.at+e.ttl*60000>time).map(e=>e.at+(e.ttl-minutes)*60000);
    const expires=Math.min(now+15*60000,...expiries);
    const advice=blocked===routes.length?'Find an independent route':gap?places?'Confirm '+gap+' more places':'Verify receiving capacity':'Review allocation with dispatch';
    const bounded=dist(area.origin,plan.pin)+radius<=10;
    return {minutes,routes,radius,shared,blocked,places,gap,expires,advice,allocation,population,cut,
      exposed:incomplete||!bounded?null:exposed,
      matched:targets.filter(n=>n>=0).length,isolated:!ways.length||targets.some(n=>n<0)||incomplete||!bounded?null:isolated,unknown}
  }
  return {project,dist,along}
}
