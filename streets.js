// Both street views use the exact same Web Mercator bounds as the route overlay.
// Background vectors and labels are separate so no place name is baked into a bitmap.
window.VigiaStreets = (() => {
  const tiles = new Map(), frames = new WeakMap();
  function get(z,x,y) {
    const key = [z,x,y].join('/');
    if (tiles.has(key)) return tiles.get(key);
    const load = fetch('/api/streets/'+key, {signal:AbortSignal.timeout(14500)})
      .then(async r => {
        if (!r.ok) throw Error('Map unavailable');
        const b = new Uint8Array(await r.arrayBuffer());
        if (!b.length || b[0] !== 26) throw Error('Empty map');
        const v = new VigiaTiles.VectorTile(new VigiaTiles.Pbf(b));
        if (!Object.keys(v.layers).length) throw Error('No layers');
        return v.layers;
      }).catch(e => {tiles.delete(key);throw e});
    tiles.set(key,load);
    if (tiles.size>52) tiles.delete(tiles.keys().next().value);
    return load;
  }
  const styles = {
    landcover:['#1b302f'], landuse:['#252f39'], park:['#1b3331'], water:['#102b40'],
    building:['#35414b'], waterway:[null,'#224058',1.8], boundary:[null,'#536070',.8],
    minor:[null,'#3b4a57',1], secondary:[null,'#566573',1.55], primary:[null,'#6a7987',2.2],
    motorway:[null,'#82909a',2.7], rail:[null,'#44505c',.75]
  };
  function renderTile(layers, size, zoom, pixel) {
    const image=document.createElement('canvas'), ctx=image.getContext('2d');
    image.width=image.height=Math.ceil(size*pixel);
    ctx.scale(image.width/size,image.height/size);
    const paths={}, labels=[];
    for(const key of ['landuse','landcover','park','water','waterway','building','boundary','transportation','water_name','transportation_name','place']){
      const layer=layers[key];
      if(!layer || (key==='building' && zoom<13))continue;
      const scale=size/layer.extent;
      for(let i=0;i<layer.length;i++){
        const f=layer.feature(i),props=f.properties, kind=props.class;
        if(key==='place'||key.endsWith('_name')){
          if(!props.name || (key==='transportation_name' && zoom<13))continue;
          if(key==='place' && ['country','state','province','continent'].includes(kind))continue;
          const line=f.loadGeometry()[0];
          if(!line?.length)continue;
          const p=line[line.length>>1],x=p.x*scale,y=p.y*scale;
          if(x<0||y<0||x>=size||y>=size)continue;
          const rank=key==='place'?({city:1,town:2,suburb:3,quarter:4,village:5}[kind]||6):key==='water_name'?7:9;
          labels.push({props,rank,x,y});
          continue;
        }
        let style=key;
        if(key==='landcover' && !['wood','grass','forest','scrub'].includes(kind))continue;
        if(key==='landuse' && !['commercial','industrial','retail','railway'].includes(kind))continue;
        if(key==='boundary' && props.admin_level>7)continue;
        if(key==='transportation'){
          if(['path','track','service','pier','aerialway','ferry'].includes(kind)&&zoom<15)continue;
          style=({motorway:'motorway',trunk:'motorway',primary:'primary',secondary:'secondary',tertiary:'secondary',rail:'rail',transit:'rail'})[kind]||'minor';
        }
        const path=paths[style]??=new Path2D();
        for(const line of f.loadGeometry()){
          for(let j=0;j<line.length;j++){
            const {x,y}=line[j];
            if(j)path.lineTo(x*scale,y*scale);else path.moveTo(x*scale,y*scale);
          }
          if(f.type===3)path.closePath();
        }
      }
    }
    ctx.lineJoin='round';
    for (const [k,[fill,stroke,width]] of Object.entries(styles)){
      if(!paths[k])continue;
      if(fill){ctx.fillStyle=fill;ctx.fill(paths[k])}
      if(stroke){
        ctx.strokeStyle=stroke;ctx.lineWidth=width*Math.min(2,Math.max(.75,size/440));
        ctx.setLineDash(k==='boundary'?[5,4]:[]);
        ctx.stroke(paths[k]);
      }
    }
    return {image,labels};
  }
  function draw(node,{width:w,height:h,left,top,span,local=false,avoid=[],firstTile,done,globe=false}){
    const pixel=globe ? 1 : Math.min(2,window.devicePixelRatio||1);
    const zoom=Math.log2(span/256), z=Math.max(5,Math.min(14,Math.floor(zoom)-(globe?1:0)));
    const size=span/2**z, canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d'), list=[], jobs=[];
    const key={};frames.set(node,key);
    canvas.width=w*pixel;canvas.height=h*pixel;canvas.style.width=canvas.style.height='100%';
    canvas.setAttribute('aria-hidden','true');
    node.replaceChildren(canvas);
    node.dataset.state='pending';delete node.dataset.failed;
    ctx.scale(pixel,pixel);
    const active=()=>node.isConnected&&frames.get(node)===key;
    let failed=0,pending=0,frame=0;
    function paint(){
      frame=0;if(!active())return;
      ctx.fillStyle='#212c36';
      if(globe)ctx.clearRect(0,0,w,h);else ctx.fillRect(0,0,w,h);
      const labels=[];
      for(const {image,x,y,entries} of list){
        if(globe)ctx.fillRect(Math.floor(x),Math.floor(y),Math.ceil(x+size)-Math.floor(x),Math.ceil(y+size)-Math.floor(y));
        ctx.drawImage(image,Math.floor(x),Math.floor(y),Math.ceil(x+size)-Math.floor(x),Math.ceil(y+size)-Math.floor(y));
        for(const e of entries)labels.push({...e,x:e.x+x,y:e.y+y});
      }
      const occupied=avoid.slice(),seen=new Set();
      ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';
      for(const {x,y,rank,props} of labels.sort((a,b)=>a.rank-b.rank||a.y-b.y||a.x-b.x)){
        if(x<0||y<15||x>w||y>h-15)continue;
        const text=local?props.name:VigiaNames.place(props);
        if(!text||seen.has(text))continue;
        const font=rank<2?17:rank<4?14:rank<7?12:11;
        ctx.font=(rank<=3?'600 ':'500 ')+font+'px system-ui,sans-serif';
        const half=ctx.measureText(text).width/2+8;
        if(x-half<3||x+half>w-3||occupied.some(([a,b,c,d])=>Math.abs(x-a)<half+c && Math.abs(y-b)<font*.65+d))continue;
        occupied.push([x,y,half,font*.65+4]);seen.add(text);
        ctx.strokeStyle='#111b26';ctx.lineWidth=3.5;ctx.strokeText(text,x,y);
        ctx.fillStyle=rank<3?'#dce4ec':rank<7?'#b7c8d6':rank===7?'#78b6d2':'#9eacba';
        ctx.fillText(text,x,y);
      }
      canvas.setAttribute('aria-label',[...seen].join(', '));
      if(firstTile && list.length){firstTile();firstTile=null}
      if(!pending){
        node.dataset.state=failed?(list.length?'partial':'failed'):'ready';
        if(failed)node.dataset.failed='1';
        canvas.removeAttribute('aria-hidden');canvas.setAttribute('role','img');
        done?.(node.dataset.state);
      }
    }
    for(let x=Math.floor(left/size);x*size<left+w;x++)
      for(let y=Math.floor(top/size);y*size<top+h;y++)
        jobs.push({x,y,dx:x*size-left,dy:y*size-top});
    jobs.sort((a,b)=>Math.hypot(a.dx+size/2-w/2,a.dy+size/2-h/2)-Math.hypot(b.dx+size/2-w/2,b.dy+size/2-h/2));
    pending=jobs.length;
    async function worker(){
      while(active()&&jobs.length){
        const {x,y,dx,dy}=jobs.shift();
        try{
          if(location.protocol==='file:')throw Error('Offline');
          const layers=await get(z,x,y);
          if(!active())return;
          const {image,labels}=renderTile(layers,size,zoom,Math.min(pixel,1536/size));
          list.push({image,entries:labels,x:dx,y:dy});
        }catch{failed++}
        pending--;
        if(!frame)frame=requestAnimationFrame(paint);
      }
    }
    for(let i=0;i<5;i++)worker();
  }
  return {draw};
})();
