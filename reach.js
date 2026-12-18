// Pure solver. Runs in a worker in the app. Each site gets one reverse shortest-path tree.
// Only the distance vector for populated cells crosses back to the main thread.
function reachNetwork({vertices,ways,cells,origin,sites,cut}) {
  const scale=111.195*Math.cos(origin[1]*Math.PI/180);
  const km=(a,b)=>Math.hypot((a[0]-b[0])*scale,(a[1]-b[1])*111.195);
  const blocked=(a,b)=>{
    if(!cut)return false;
    const dx=(b[0]-a[0])*scale,dy=(b[1]-a[1])*111.195;
    const x=(cut[0]-a[0])*scale,y=(cut[1]-a[1])*111.195;
    const t=Math.max(0,Math.min(1,(x*dx+y*dy)/(dx*dx+dy*dy||1)));
    return Math.hypot(x-t*dx,y-t*dy)<=.09;
  };
  if(!vertices?.length||!ways?.length)throw Error('Missing road graph');
  if(!cells?.some(p=>p[2]>0))throw Error('Missing population estimates');
  const inbound=vertices.map(()=>[]), grid=new Map();
  const tile=p=>[Math.floor(p[0]*scale),Math.floor(p[1]*111.195)];
  vertices.forEach((v,i)=>{
    const key=tile(v).join();
    if(!grid.has(key))grid.set(key,[]);
    grid.get(key).push(i);
  });
  for(const [oneway,ids] of ways){
    for(let i=1;i<ids.length;i++){
      const a=ids[i-1],b=ids[i];
      if(blocked(vertices[a],vertices[b]))continue;
      const length=km(vertices[a],vertices[b]);
      inbound[b].push([a,length]);if(!oneway)inbound[a].push([b,length]);
    }
  }
  function snap(p,radius){
    const [x,y]=tile(p);
    let at=-1,offset=radius;
    for(let i=x-1;i<=x+1;i++)for(let j=y-1;j<=y+1;j++){
      for(const n of grid.get([i,j].join())||[]){
        const d=km(p,vertices[n]);
        if(d<=offset){at=n;offset=d}
      }
    }
    return {at,offset,closed:at>=0&&blocked(p,vertices[at])};
  }
  // Restrict both sides of the comparison to the same inner sample. Edge holes are unknown.
  const inside=cells.filter(p=>km(origin,p)<=7);
  const valid=inside.filter(p=>p[2]>0).map(p=>({p,...snap(p,.5)}));
  const population=valid.filter(c=>c.at>=0);
  const unknown=valid.filter(c=>c.at<0).reduce((s,c)=>s+c.p[2],0);
  const missing=inside.filter(p=>p[2]==null).length;
  if(!population.length)throw Error('No populated cells matched the sampled roads');
  function distances(site){
    const next=new Int32Array(vertices.length).fill(-1);
    const cost=new Float64Array(vertices.length).fill(Infinity);
    const heap=[];
    function push(n,d){
      let i=heap.length;
      while(i>0){
        const j=(i-1)>>1;
        if(heap[j][1]<=d)break;
        heap[i]=heap[j];i=j;
      }
      heap[i]=[n,d];
    }
    if(!site.closed){cost[site.at]=site.offset;push(site.at,site.offset)}
    while(heap.length){
      const [u,d]=heap[0],last=heap.pop();
      if(heap.length){
        let i=0;
        while(2*i+1<heap.length){
          let child=i*2+1;
          if(child+1<heap.length&&heap[child+1][1]<heap[child][1])child++;
          if(heap[child][1]>=last[1])break;
          heap[i]=heap[child];i=child;
        }
        heap[i]=last;
      }
      if(cost[u]<d)continue;
      for(const [v,length] of inbound[u]){
        const candidate=d+length;
        if(candidate<cost[v]){
          cost[v]=candidate;next[v]=u;push(v,candidate);
        }
      }
    }
    return {next,values:population.map(c=>c.closed?Infinity:cost[c.at]+c.offset)};
  }
  const eligible=sites.map(h=>({h,point:[h.lon,h.lat]}))
    .map(v=>({...v,d:km(origin,v.point)})).filter(v=>v.d<=7)
    .sort((a,b)=>a.d-b.d||String(a.h.id).localeCompare(String(b.h.id)));
  const selected=[];
  for(const v of eligible){
    const match=snap(v.point,.3);
    if(match.at<0||selected.some(s=>s.at===match.at||s.h.id===v.h.id||km(v.point,s.point)<.15))continue;
    selected.push({...v,...match});
    if(selected.length===48)break;
  }
  if(!selected.length)throw Error('No eligible site matched a road within 300 m');
  const trees=selected.map(distances);
  const result={unknown,missing,eligible:eligible.length,cells:population.map(c=>c.p),
    sites:selected.map((s,i)=>({...s,values:trees[i].values}))};
  function path(cell,site){
    if(!Number.isFinite(trees[site].values[cell]))return [];
    const line=[];
    for(let n=population[cell].at;n>=0&&line.length<=vertices.length;n=trees[site].next[n])line.push(vertices[n]);
    return line;
  }
  return {result,path};
}

function reachRank({sites,cells},limit,objective,lock=-1,emergency=false,excluded=[]){
  const pool=sites.map((s,i)=>i).filter(i=>!excluded.includes(i)&&(!emergency||sites[i].h.emergency==='yes'));
  if(!pool.length)return null;
  const total=cells.reduce((sum,c)=>sum+c[2],0);
  // Test preservation cell by cell. Equal totals can hide two disjoint catchments.
  const baseline=pool.slice(0,2);
  const servedMode=objective==='served';
  const inRange=(a,b)=>servedMode?Math.min(a,b)<=limit:Math.max(a,b)<=limit;
  const prior=cells.map((_,n)=>inRange(sites[baseline[0]].values[n],
    baseline.length===2?sites[baseline[1]].values[n]:Infinity));
  function score(ids){
    let served=0,backup=0,cost=0,lost=0;
    for(let n=0;n<cells.length;n++){
      const a=sites[ids[0]].values[n],b=ids.length>1?sites[ids[1]].values[n]:Infinity;
      const pop=cells[n][2];
      if(prior[n]&&!inRange(a,b))lost+=pop;
      if(Math.min(a,b)<=limit){served+=pop;cost+=Math.min(a,b)*pop}
      if(Math.max(a,b)<=limit)backup+=pop;
    }
    return {ids,served,backup,lost,mean:served?cost/served:null};
  }
  const nearest=score(baseline);
  const rows=[];
  if(pool.length===1)rows.push(nearest);
  for(const [n,i] of pool.entries())for(const j of pool.slice(n+1)){
    if(lock<0||i===lock||j===lock)rows.push(score([i,j]));
  }
  if(!rows.length)return null;
  const other=objective==='served'?'backup':'served';
  rows.sort((a,b)=>b[objective]-a[objective]||a.lost-b.lost||b[other]-a[other]||(a.mean??Infinity)-(b.mean??Infinity));
  // For a given loss budget the first affordable row maximises reach. Offer only
  // points where giving up some reach actually rescues additional residents.
  const frontier=[];
  let minLoss=Infinity;
  for(const [i,row] of rows.entries()){
    if(row.lost>=minLoss)continue;
    frontier.push(i);minLoss=row.lost;
    if(minLoss===0)break;
  }
  return {nearest,rows,total,pool,frontier};
}

function reachWorker(){
  let model;
  self.onmessage=({data})=>{
    try{
      if(data.query){
        const {cell,ids}=data.query;
        self.postMessage({cell,ids,paths:ids.map(i=>model.path(cell,i))});
      }else{
        model=reachNetwork(data);
        self.postMessage({result:model.result});
      }
    }catch(e){self.postMessage({error:e.message})}
  };
}
