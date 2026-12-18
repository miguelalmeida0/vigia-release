// Orthographic terrain in Vigia's Lambert equal-area space, 2 DEM samples per world unit.
window.vigiaEarth = function ({ map, read, proj, unproj, dirty, reduced, focus, near, fit }) {
  const el = (id) => document.getElementById(id),
    clamp = (n, l = 0, h = 1) => Math.max(l, Math.min(h, n)),
    rad = Math.PI / 180,
    HOUR = 3600000;
  const surface = document.createElement('canvas'),
    fx = document.createElement('canvas'),
    ctx = fx.getContext('2d');
  surface.id = 'earthSurface';
  fx.id = 'earthMotion';

  map.insertAdjacentHTML(
    'beforeend',
    `<div id="world" class="float">
<button id="worldBtn" aria-controls="worldMenu" aria-expanded="false"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2 9h11a3 3 0 1 0-3-3M2 13h17a3 3 0 1 0-3-3M5 17h8a2.5 2.5 0 1 1-2.5 2.5"/></svg>Atmosphere <span id="levelLabel">10 m</span><span aria-hidden="true">⌃</span></button>
<section id="worldMenu" hidden><header><b>Map environment</b><button aria-label="Close map environment" id="hideWorld">×</button></header>
<label>Terrain relief <output id="gainLabel">12×</output><input type="range" min="1" max="30" value="12" id="earthGain"></label>
<label>Solar lighting<input type="checkbox" checked id="solar"></label>
<label>Wind trails<input type="checkbox" checked id="wind"></label>
<div id="altitude" aria-label="Wind level" role="group"><button aria-pressed="true">10 m</button><button aria-pressed="false">850 hPa</button><button aria-pressed="false">500 hPa</button></div>
<label>Meteosat infrared<input type="checkbox" checked id="useIR"></label>
<div id="skyStamp"></div>
<label>Model clouds <output id="coverLabel">16%</output><input type="range" min="0" max="100" value="16" id="cover"></label>
<div id="strata" role="group" aria-label="Cloud layers"><button aria-pressed="true">Low</button><button aria-pressed="true">Mid</button><button aria-pressed="true">High</button></div>
<label>Event motion<input type="checkbox" checked id="eventMotion"></label>
<small>Rings mark new or revised reports. Halos fade with event age. Height shows heat power or recency in 3D.</small>
<div id="weatherStamp" role="status"></div><small><a href="https://view.eumetsat.int/" target="_blank" rel="noopener">© EUMETSAT</a> · Model grid · 5° spacing · Illustrative cloud heights. Wind animation is accelerated. Hover over the map to inspect wind.</small>
<a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo ↗</a> · <a href="https://registry.opendata.aws/noaa-gfs-bdp-pds/" target="_blank" rel="noopener">NOAA GFS ↗</a> · <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">AWS Terrain ↗</a>
</section></div>`,
  );
  const menu = el('worldMenu'),
    btn = el('worldBtn'),
    world = el('world');
  function open(v) {
    menu.hidden = !v;
    btn.setAttribute('aria-expanded', v);
    if (v) {
      el('layers').classList.remove('open');
      el('layBtn').setAttribute('aria-expanded', 'false');
    }
  }
  btn.onclick = () => open(menu.hidden);
  el('hideWorld').onclick = () => {
    open(false);
    btn.focus();
  };
  document.addEventListener('pointerdown', (e) => {
    if (!world.contains(e.target)) open(false);
  });
  document.addEventListener(
    'keydown',
    (e) => {
      if (!menu.hidden && e.key === 'Escape') {
        e.stopImmediatePropagation();
        open(false);
        btn.focus();
      }
    },
    true,
  );
  for (const type of ['wheel', 'pointermove', 'keydown'])
    world.addEventListener(type, (e) => e.stopPropagation());
  let level = 0,
    weather,
    loading = false,
    stamp = '',
    gain = 12,
    clouds = 0.16,
    light = true,
    wind = true,
    events = true,
    mask = [1, 1, 1],
    gpu,
    dem,
    active = false,
    lastFrame = '',
    field,
    grid,
    when,
    selected;
  function reset() {
    lastFrame = '';
    stamp = '';
    dirty();
    tick(true);
  }
  menu.oninput = () => {
    gain = +el('earthGain').value;
    clouds = +el('cover').value / 100;
    light = el('solar').checked;
    wind = el('wind').checked;
    events = el('eventMotion').checked;
    el('gainLabel').value = gain + '×';
    el('coverLabel').value = Math.round(clouds * 100) + '%';
    reset();
  };
  for (const group of ['altitude', 'strata'])
    Array.from(el(group).children).forEach(
      (button, i) =>
        (button.onclick = () => {
          if (group === 'altitude') {
            level = i;
            for (const b of el(group).children) b.setAttribute('aria-pressed', b === button);
          } else {
            mask[i] = 1 - mask[i];
            button.setAttribute('aria-pressed', !!mask[i]);
          }
          reset();
        }),
    );
  let retryWeatherAt = 0;
  async function fetchModel() {
    if (loading || !active || Date.now() < retryWeatherAt || location.protocol === 'file:') return;
    loading = true;
    try {
      const res = await fetch('/api/atmosphere', { signal: AbortSignal.timeout(22000) });
      if (!res.ok) throw Error();
      const d = await res.json();
      if (d.grid.length !== 200 || !d.times.length) throw Error();
      weather = d;
      weather.start = Date.parse(d.times[0] + 'Z');
    } catch {
      retryWeatherAt = Date.now() + 60000;
      setTimeout(() => {
        if (active && !document.hidden) fetchModel();
      }, 61000);
      if (weather && Date.now() - weather.start > 30 * HOUR) weather = null;
    } finally {
      loading = false;
      reset();
    }
  }
  setInterval(() => {
    if (!document.hidden && active) fetchModel();
  }, 1800000);
  let ir = null,
    requested = -1,
    irTimer,
    irJob = 0;
  function satellite(time, s) {
    const slot = Math.min(Math.floor(time / 900000), Math.floor(Date.now() / 900000) - 2);
    const status = el('skyStamp');
    if (!el('useIR').checked || location.protocol === 'file:' || !gpu) {
      status.textContent = '';
      requested = -1;
      irJob++;
      return;
    }
    if (slot === requested || requested === -2) return;
    const job = ++irJob;
    requested = slot;
    clearTimeout(irTimer);
    status.innerHTML = '<i class="satPending"></i>Retrieving infrared imagery';
    irTimer = setTimeout(
      async () => {
        try {
          const res = await fetch('/api/infrared/' + slot, { signal: AbortSignal.timeout(25500) });
          if (!res.ok) throw Error();
          const img = await createImageBitmap(await res.blob());
          if (job !== irJob) {
            img.close();
            return;
          }
          ir?.img.close();
          ir = { img, slot };
          status.textContent =
            'IR 10.8 µm · nearest ' +
            new Date(slot * 900000).toISOString().slice(5, 16).replace('T', ' ') +
            ' UTC';
          lastFrame = '';
          dirty();
        } catch {
          if (job === irJob) {
            status.textContent = 'Infrared unavailable';
            requested = -2;
            setTimeout(() => {
              if (requested === -2) {
                requested = -1;
                dirty();
              }
            }, 180000);
          }
        }
      },
      s.bin ? 680 : 120,
    );
  }
  const picture = new Image();
  picture.onload = () => {
    const c = document.createElement('canvas');
    c.width = picture.width;
    c.height = picture.height;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(picture, 0, 0);
    dem = x.getImageData(0, 0, c.width, c.height).data;
    try {
      gpu = makeSurface();
    } catch (e) {
      console.warn('Terrain unavailable', e);
    }
    reset();
  };
  surface.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    gpu = null;
    dirty();
  });
  surface.addEventListener('webglcontextrestored', () => {
    gpu = makeSurface();
    reset();
  });
  function elevation(x, y) {
    if (!dem || x < -32 || y < -32 || x >= 1503 || y >= 991) return 0;
    const i = 4 * (Math.round((y + 32) * 2) * 3072 + Math.round((x + 32) * 2));
    const h = dem[i] * 256 + dem[i + 1];
    if (detailGrid) {
      const { left, top, span, buf } = detailGrid,
        u = Math.floor(((x - left) * 512) / span),
        v = Math.floor(((y - top) * 512) / span);
      if (u >= 0 && u < 512 && v >= 0 && v < 512) {
        const j = 4 * (u + v * 512);
        return h + ((buf[j] * 256 + buf[j + 1] - h) * buf[j + 3]) / 255;
      }
    }
    return h;
  }
  function rise(r, s) {
    return active && gpu ? (elevation(r.x, r.y) * Math.min(65, (s.k * gain) / 4.644) * s.sin) / 1000 : 0;
  }
  let detailGrid = null,
    taskId = 0,
    timer = 0,
    target = '';
  function localTerrain(s) {
    if ((s.moving && !s.gliding) || s.k < 4 || s.sin < 0.02 || location.protocol === 'file:') {
      if (target) {
        taskId++;
        target = '';
        clearTimeout(timer);
      }
      return;
    }
    const zoom = clamp(Math.round(Math.log2(s.k)) + 4, 6, 9),
      n = 2 ** zoom;
    const [lon, lat] = unproj(s.x, s.y);
    if (lat < 25 || lat > 76 || lon < -35 || lon > 65) return;
    const X = Math.floor((n * (lon + 180)) / 360),
      Y = Math.floor((n * (1 - Math.asinh(Math.tan(lat * rad)) / Math.PI)) / 2);
    const id = [zoom, X, Y].join('/');
    if (target === id || detailGrid?.id === id) return;
    target = id;
    const job = ++taskId;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const c = document.createElement('canvas');
      c.width = c.height = 768;
      const x = c.getContext('2d', { willReadFrequently: true });
      try {
        for (let j = 0; j < 3; j++) {
          if (taskId !== job || !active) return;
          await Promise.all(
            [0, 1, 2].map(async (i) => {
              const r = await fetch('/api/dem/' + zoom + '/' + (X + i - 1) + '/' + (Y + j - 1), {
                signal: AbortSignal.timeout(13000),
              });
              if (!r.ok) throw Error();
              const img = await createImageBitmap(await r.blob());
              x.drawImage(img, 256 * i, 256 * j);
              img.close();
            }),
          );
        }
        if (taskId !== job) return;
        const raw = x.getImageData(0, 0, 768, 768).data,
          buf = new Uint8Array(512 * 512 * 4);
        const center = proj(
            ((X + 0.5) / n) * 360 - 180,
            Math.atan(Math.sinh(Math.PI * (1 - (2 * (Y + 0.5)) / n))) / rad,
          ),
          span = (2.8 * 2 * Math.PI * 1371.97 * Math.cos(lat * rad)) / n;
        const left = center[0] - span / 2,
          top = center[1] - span / 2;
        for (let y = 0; y < 512; y++) {
          if (y % 48 === 0) {
            await new Promise((r) => setTimeout(r, 0));
            if (job !== taskId) return;
          }
          for (let i = 0; i < 512; i++) {
            const [l, b] = unproj(left + (i * span) / 512, top + (y * span) / 512);
            const u = Math.floor(((n * (l + 180)) / 360 - X + 1) * 256),
              v = Math.floor(((n * (1 - Math.asinh(Math.tan(b * rad)) / Math.PI)) / 2 - Y + 1) * 256);
            if (u < 0 || u >= 768 || v < 0 || v >= 768) continue;
            const j = 4 * (u + 768 * v),
              a = 4 * (i + 512 * y);
            const h = Math.max(0, raw[j] * 256 + raw[j + 1] - 32768);
            buf[a] = h >> 8;
            buf[a + 1] = h % 256;
            buf[a + 3] = 255 * Math.min(1, Math.min(u, v, 767 - u, 767 - v, i, y, 511 - i, 511 - y) / 38);
          }
        }
        if (job === taskId) {
          detailGrid = { buf, left, top, span, id };
          lastFrame = '';
          dirty();
        }
      } catch {
        if (job === taskId) target = '';
      }
    }, 350);
  }

  function makeSurface() {
    const gl = surface.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true });
    if (!gl) return null;
    const p = gl.createProgram();
    function shader(type, src) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, '#version 300 es\nprecision highp float;\n' + src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh));
      gl.attachShader(p, sh);
    }
    const shared = `uniform sampler2D topo,met,noiseMap,patchDEM;uniform vec3 patchBox;uniform float zoomScale;
uniform vec2 res; uniform vec3 cam; uniform float tilt,lift,cover,lighting,phase;uniform vec3 layers;
float heightAt(vec2 uv){if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))return 0.;vec2 h=texture(topo,uv).rg;if(patchBox.z>0.){
vec2 q=(uv*vec2(1536.,1024.)-32.-patchBox.xy)/patchBox.z;
if(all(greaterThan(q,vec2(0.)))&&all(lessThan(q,vec2(1.)))){vec4 px=texture(patchDEM,q);h=mix(h,px.rg,px.a);}
}
return dot(h,vec2(65.28,.255));}`;
    shader(
      gl.VERTEX_SHADER,
      shared +
        `
out vec2 uv;out vec2 world;out vec2 geo;
void main(){
int i=gl_VertexID;vec2 q=vec2(i%321,i/321)/vec2(320.,200.);
vec2 px=(q-.5)*(res+vec2(6.,620.));
world=cam.xy+px/(cam.z*vec2(1.,tilt));uv=(world+32.)/vec2(1536.,1024.);
vec2 a=(world/1371.968606+vec2(-.54014743,-.39018064))*vec2(1.,-1.);
float r=max(.00001,length(a)),c=2.*asin(min(1.,r*.5)),v=sin(c),w=cos(c);
float lat=degrees(asin(clamp(w*.78801075+a.y*v*.61566148/r,-1.,1.)));
float lon=12.+degrees(atan(a.x*v,r*.61566148*w-a.y*.78801075*v));
geo=vec2((lon+35.)*.01,(75.-lat)*.02);
float z=heightAt(uv);px.y-=z*lift;
gl_Position=vec4(2.*px/res*vec2(1.,-1.),.85-q.y*1.7,1.);
}`,
    );
    shader(
      gl.FRAGMENT_SHADER,
      shared +
        `
in vec2 uv;in vec2 world;in vec2 geo;uniform sampler2D satelliteIR;uniform float irWeight;out vec4 outColor;
uniform highp sampler3D density;
float vapor(vec2 q,float c){
float f=texture(noiseMap,q).r*.58+texture(noiseMap,q*2.7).r*.27+texture(noiseMap,q*7.).r*.15;
return smoothstep(.44,.8,f+c*.65-.23)*sqrt(c);
}
void main(){
vec2 margin=min(uv,1.-uv);
float fade=smoothstep(.0,.046,min(margin.x,margin.y));
float h=heightAt(uv);vec2 d=vec2(1./3072.,1./2048.)/zoomScale;
vec2 slope=vec2(heightAt(uv+vec2(d.x,0))-heightAt(uv-vec2(d.x,0)),heightAt(uv+vec2(0,d.y))-heightAt(uv-vec2(0,d.y)));
vec4 f=texture(met,uv);
float sun=mix(.52,f.a*2.-1.,lighting);
float day=smoothstep(-.16,.22,sun);
float edge=exp(-abs(sun)*14.)*lighting;
float shadeSlope=heightAt(uv-d*3.)-h;
float hill=dot(normalize(vec3(-slope*3.*sqrt(zoomScale),1)),normalize(vec3(-.75,-.56,.54)));
vec3 sea=mix(vec3(.018,.029,.045),vec3(.025,.056,.084),day);
vec3 land=mix(vec3(.091,.122,.16),vec3(.118,.171,.207),day);
land+=vec3(.12,.148,.16)*(hill-.48)*(1.+day*.4)+vec3(.066,.075,.092)*min(2.5,h);
land+=vec3(.16,.18,.19)*smoothstep(1.7,3.8,h);
land*=1.-.27*smoothstep(.05,.7,shadeSlope);
vec3 col=mix(sea,land,smoothstep(.001,.036,h));
col+=vec3(.096,.045,.013)*edge;
if(irWeight>0.&&all(greaterThan(geo,vec2(0.)))&&all(lessThan(geo,vec2(1.)))){
float value=texture(satelliteIR,geo).r;
float m=min(min(geo.x,geo.y),min(1.-geo.x,1.-geo.y));
col=mix(col,vec3(.69,.78,.85),smoothstep(.2,.97,value)*irWeight*smoothstep(0.,.04,m));
}
if(cover>.001){
for(int j=0;j<3;j++){
float amount=f[j]*layers[j];if(amount<.01)continue;
vec2 q=world*.00067+float(j)*.173;
float v=0.;float shade=0.;
for(int i=0;i<4;i++){
float z=float(i)*.25;
float altitude=1.+float(j)*3.+z*2.;
vec2 puff=q+vec2(z*.0008,(1.-tilt)*(.012+float(j)*.023+z*.022));
puff.y+=min(.035,cam.z*.0007)*altitude*(1.-tilt);
vec3 cell=vec3(puff*1.52,phase+z*.035+float(j)*.25);
float volume=texture(density,cell).r;
float a=vapor(puff,amount*(1.-abs(z-.52)*.36)) * smoothstep(.08,.72,volume+.13);

v+=(1.-v)*a*.54;shade+=a*z*.32;
}
col*=1.-cover*.38*vapor(q+vec2(.007,-.009),amount);
col=mix(col,vec3(.55,.65,.73)*(.55+day*.32+shade),v*cover*.68*(1.-smoothstep(4.+(2.-float(j))*10.,15.+(2.-float(j))*10.,cam.z)));
}}
outColor=vec4(mix(vec3(.021,.036,.055),col,fade)+vec3(.025,.037,.048)*(1.-tilt)*smoothstep(.2,1.,gl_FragCoord.y/res.y),1.);
}`,
    );
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    gl.useProgram(p);
    const loc = (n) => gl.getUniformLocation(p, n),
      indices = [];
    for (let j = 0; j < 200; j++)
      for (let i = 0; i < 320; i++) {
        let a = j * 321 + i;
        indices.push(a, a + 321, a + 1, a + 1, a + 321, a + 322);
      }
    const fullCount = indices.length;
    for (let j = 0; j < 200; j += 4)
      for (let i = 0; i < 320; i += 4) {
        const a = j * 321 + i;
        indices.push(a, a + 1284, a + 4, a + 4, a + 1284, a + 1288);
      }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(indices), gl.STATIC_DRAW);
    function tex(i, n, repeat = false) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      for (const key of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
        gl.texParameteri(gl.TEXTURE_2D, key, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      for (const key of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
        gl.texParameteri(gl.TEXTURE_2D, key, gl.LINEAR);
      gl.uniform1i(loc(n), i);
    }
    tex(0, 'topo');
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 3072, 2048, 0, gl.RGBA, gl.UNSIGNED_BYTE, dem);
    tex(2, 'noiseMap', true);
    let seed = 37;
    const grain = Uint8Array.from(
      { length: 128 * 128 },
      () => (seed = Math.imul(seed, 1664525) + 1013904223) >>> 24,
    );
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 128, 128, 0, gl.RED, gl.UNSIGNED_BYTE, grain);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_3D, gl.createTexture());
    const voxels = Uint8Array.from(
      { length: 64 ** 3 },
      () => (seed = Math.imul(seed, 1664525) + 1013904223) >>> 24,
    );
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, 64, 64, 64, 0, gl.RED, gl.UNSIGNED_BYTE, voxels);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.uniform1i(loc('density'), 5);
    tex(4, 'satelliteIR');
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    let lastIR;
    tex(3, 'patchDEM');
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    let sent;
    tex(1, 'met');
    gl.enable(gl.DEPTH_TEST);
    return (s) => {
      const ratio = s.soft ? (s.moving ? 0.38 : 0.94) : Math.min(1.65, devicePixelRatio);
      const w = Math.round(s.w * ratio),
        h = Math.round(s.h * ratio);
      if (surface.width !== w || surface.height !== h) {
        surface.width = w;
        surface.height = h;
      }
      if (ir && ir !== lastIR) {
        gl.activeTexture(gl.TEXTURE4);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ir.img);
        gl.activeTexture(gl.TEXTURE1);
        lastIR = ir;
      }
      const observed = ir && ir.slot === requested;
      gl.uniform1f(loc('irWeight'), observed ? 0.27 * clamp(1.15 - s.k / 15, 0.18, 1) : 0);
      if (detailGrid && detailGrid !== sent) {
        gl.activeTexture(gl.TEXTURE3);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 512, 512, 0, gl.RGBA, gl.UNSIGNED_BYTE, detailGrid.buf);
        gl.activeTexture(gl.TEXTURE1);
        sent = detailGrid;
      }
      gl.uniform3f(loc('patchBox'), sent?.left || 0, sent?.top || 0, sent?.span || 0);
      gl.uniform1f(loc('zoomScale'), sent ? clamp(s.k / 3, 1, 8) : 1);
      gl.viewport(0, 0, w, h);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, M, 0, gl.RGBA, gl.UNSIGNED_BYTE, field);
      gl.uniform2f(loc('res'), s.w, s.h);
      gl.uniform3f(loc('cam'), s.x, s.y, s.k);
      gl.uniform1f(loc('tilt'), s.cos);
      gl.uniform1f(loc('lift'), Math.min(65, (s.k * gain) / 4.644) * s.sin);
      gl.uniform1f(loc('phase'), reduced.matches ? 0 : (when / 600000) % 1);
      gl.uniform1f(loc('cover'), clouds);
      gl.uniform1f(loc('lighting'), +light);
      gl.uniform3fv(loc('layers'), mask);
      if (s.soft && s.moving)
        gl.drawElements(gl.TRIANGLES, indices.length - fullCount, gl.UNSIGNED_INT, fullCount * 4);
      else gl.drawElements(gl.TRIANGLES, fullCount, gl.UNSIGNED_INT, 0);
    };
  }
  const N = 144,
    M = 96;
  const dark = document.createElement('canvas'),
    lit = document.createElement('canvas');
  dark.width = N;
  dark.height = M;
  const dx = dark.getContext('2d'),
    img = dx.createImageData(N, M);
  let lastLight;
  function lights(x, bmp) {
    if (!bmp) return;
    if (lastLight !== bmp) {
      lit.width = bmp.width;
      lit.height = bmp.height;
      const l = lit.getContext('2d');
      l.drawImage(bmp, 0, 0);
      l.globalCompositeOperation = 'destination-in';
      l.drawImage(dark, -40, -40, 1920, 1280);
      lastLight = bmp;
    }
    x.save();
    x.globalCompositeOperation = 'lighter';
    x.globalAlpha = 0.72;
    x.drawImage(lit, 0, 0, 1600, 1000);
    x.restore();
  }

  function buildGrid() {
    grid = [];
    field = new Uint8Array(N * M * 4);
    for (let j = 0; j < M; j++)
      for (let i = 0; i < N; i++) {
        const x = ((i + 0.5) * 1536) / N - 32,
          y = ((j + 0.5) * 1024) / M - 32,
          [lon, lat] = unproj(x, y);
        const a = (lon + 30) / 5,
          b = (lat - 30) / 5,
          m = Math.floor(a),
          n = Math.floor(b),
          f = a - m,
          g = b - n;
        const t = proj(lon + 0.02, lat),
          angle = Math.atan2(t[1] - y, t[0] - x);
        grid.push({
          lon,
          lat,
          co: Math.cos(angle),
          si: Math.sin(angle),
          ix: m + 20 * n,
          valid: a >= 0 && a < 19 && b >= 0 && b < 9,
          w: [(1 - f) * (1 - g), f * (1 - g), (1 - f) * g, f * g],
          u: 0,
          v: 0,
        });
      }
  }
  function updateField(time) {
    const key = Math.floor(time / 60000);
    if (stamp === key) return;
    stamp = key;
    if (!grid) buildGrid();
    const day = new Date(time),
      t = ((2 * Math.PI) / 365) * ((time - Date.UTC(day.getUTCFullYear(), 0, 1)) / 86400000 - 0.5),
      dec =
        0.006918 -
        0.399912 * Math.cos(t) +
        0.070257 * Math.sin(t) -
        0.006758 * Math.cos(2 * t) +
        0.000907 * Math.sin(2 * t) -
        0.002697 * Math.cos(3 * t) +
        0.00148 * Math.sin(3 * t),
      eq =
        229.18 *
        (0.000075 +
          0.001868 * Math.cos(t) -
          0.032077 * Math.sin(t) -
          0.014615 * Math.cos(2 * t) -
          0.040849 * Math.sin(2 * t)),
      utc = (time % 86400000) / 60000;
    const idx = weather ? (time - weather.start) / HOUR : -1,
      lo = Math.floor(idx),
      f = idx - lo;
    const levelName = ['10m', '850hPa', '500hPa'][level];
    const data =
      weather && lo >= 0 && lo + 1 < weather.times.length
        ? weather.grid.map((r) => {
            const vec = (i) => {
              const speed = r['wind_speed_' + levelName][i],
                d = r['wind_direction_' + levelName][i];
              return [
                speed == null || d == null ? NaN : -speed * Math.sin(d * rad),
                speed == null || d == null ? NaN : speed * Math.cos(d * rad),
                ...['low', 'mid', 'high'].map((l) => r['cloud_cover_' + l][i] ?? NaN),
              ];
            };
            const b = vec(lo + 1);
            return vec(lo).map((v, i) => v * (1 - f) + b[i] * f);
          })
        : null;
    for (let i = 0; i < grid.length; i++) {
      const p = grid[i];
      p.u = p.v = 0;
      p.ok = false;
      field[i * 4 + 3] = Math.round(
        127.5 *
          (1 +
            Math.sin(p.lat * rad) * Math.sin(dec) +
            Math.cos(p.lat * rad) * Math.cos(dec) * Math.cos(((utc + eq) / 4 + p.lon - 180) * rad)),
      );
      img.data[i * 4 + 3] = light ? Math.round(255 - 211 * clamp((field[i * 4 + 3] - 110) / 43)) : 170;
      field[i * 4] = field[i * 4 + 1] = field[i * 4 + 2] = 0;
      if (!data || !p.valid) continue;
      const a = data[p.ix],
        b = data[p.ix + 1],
        c = data[p.ix + 20],
        d = data[p.ix + 21],
        w = p.w;
      const mix = (k) => a[k] * w[0] + b[k] * w[1] + c[k] * w[2] + d[k] * w[3];
      const u = mix(0),
        v = mix(1);
      if (Number.isFinite(u + v)) {
        p.u = u * p.co - v * p.si;
        p.v = u * p.si + v * p.co;
        p.ok = true;
      }
      for (let j = 0; j < 3; j++) field[i * 4 + j] = Math.round(mix(2 + j) * 2.55);
    }
    dx.putImageData(img, 0, 0);
    lastLight = null;
    el('levelLabel').textContent = data
      ? wind
        ? el('altitude').children[level].textContent
        : 'Wind off'
      : loading
        ? 'Syncing'
        : 'No grid';
    el('weatherStamp').textContent = data
      ? (weather?.source==='NOAA GFS'?'NOAA GFS · Interpolated · ':'Model · ') + day.toISOString().slice(5, 16).replace('T', ' ') + ' UTC'
      : loading
        ? 'Fetching weather grid…'
        : 'Weather model unavailable for this time';
  }
  function sample(x, y) {
    const u = ((x + 32) * N) / 1536 - 0.5,
      v = ((y + 32) * M) / 1024 - 0.5;
    if (u < 0 || v < 0 || u >= N - 1 || v >= M - 1 || !grid) return;
    const i = Math.floor(u),
      j = Math.floor(v),
      idx = i + N * j,
      a = grid[idx],
      b = grid[idx + 1],
      c = grid[idx + N],
      d = grid[idx + N + 1];
    if (!a.ok || !b.ok || !c.ok || !d.ok) return;
    const m = u - i,
      n = v - j,
      blend = (k) => ((1 - m) * a[k] + m * b[k]) * (1 - n) + ((1 - m) * c[k] + m * d[k]) * n;
    return { ok: true, u: blend('u'), v: blend('v'), si: a.si, co: a.co };
  }
  const particles = [],
    seen = new Map(),
    arrivals = new Map();
  let last = 0,
    playing = null,
    pointer = null;
  map.addEventListener('pointermove', (e) => {
    if (!active || menu.hidden || e.buttons) {
      pointer = null;
      return;
    }
    const b = map.getBoundingClientRect();
    pointer =
      e.target.tagName === 'CANVAS' || e.target === map ? [e.clientX - b.left, e.clientY - b.top] : null;
  });
  map.addEventListener('pointerleave', () => (pointer = null));
  const worldAt = (x, y, s) => [s.x + (x - s.w / 2) / s.k, s.y + (y - s.h / 2) / s.k / s.cos];
  function motion(s, t, dt) {
    const { w, h } = s;
    const count = Math.min(s.soft ? 1350 : 3300, Math.round((w * h) / 370));
    ctx.lineWidth = 1.1;
    for (let i = 0; i < count; i++) {
      let a = particles[i];
      if (!a || a.life <= 0 || a.x < 0 || a.x > w || a.y < 0 || a.y > h) {
        a = particles[i] = { x: Math.random() * w, y: Math.random() * h, life: Math.random() * 4 + 1 };
      }
      const p = sample(...worldAt(a.x, a.y, s));
      if (!p?.ok) {
        a.life = 0;
        continue;
      }
      const speed = Math.hypot(p.u, p.v),
        k = 1.12 / (1 + speed * 0.006);
      const u = p.u * k,
        v = p.v * k * s.cos;
      if (!reduced.matches) {
        a.x += u * dt;
        a.y += v * dt;
        a.life -= dt;
      }
      ctx.strokeStyle = 'rgba(155,221,246,' + (0.15 + 0.45 * clamp(speed / 100)) * clamp(a.life * 2) + ')';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      const p2 = sample(...worldAt(a.x - u * 0.34, a.y - v * 0.34, s));
      ctx.quadraticCurveTo(
        a.x - u * 0.18,
        a.y - v * 0.18,
        a.x - u * 0.18 - (p2?.u ?? p.u) * k * 0.16,
        a.y - v * 0.18 - (p2?.v ?? p.v) * k * 0.16 * s.cos,
      );
      ctx.stroke();
    }
    if (!menu.hidden && pointer) {
      const p = sample(...worldAt(...pointer, s));
      if (p?.ok) {
        const label =
          Math.round(Math.hypot(p.u, p.v)) +
          ' km/h · ' +
          Math.round((Math.atan2(-(p.u * p.co + p.v * p.si), p.v * p.co - p.u * p.si) / rad + 360) % 360) +
          '° from';
        const x = clamp(pointer[0] + 18, 8, w - 158),
          y = clamp(pointer[1] - 28, 8, h - 30);
        ctx.fillStyle = '#0c161ff5';
        ctx.fillRect(x, y, 150, 26);
        ctx.fillStyle = '#b8e3ff';
        ctx.font = '12px system-ui';
        ctx.fillText(label, x + 8, y + 17);
      }
    }
  }
  function ring(x, y, r, color, alpha, aspect = 1, width = 1.4) {
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * aspect, 0, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.globalAlpha = clamp(alpha);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  function tick(force = false) {
    if (!active || document.hidden || el('lab')?.open) return;
    const t = performance.now(),
      s = read();
    if (!force && (t - last < (s.soft ? 48 : 30) || (reduced.matches && !playing && !pointer))) return;
    const dt = clamp((t - last) / 1000, 0, 0.09);
    last = t;
    const ratio = Math.min(1.5, devicePixelRatio);
    if (fx.width !== Math.round(s.w * ratio) || fx.height !== Math.round(s.h * ratio)) {
      fx.width = Math.round(s.w * ratio);
      fx.height = Math.round(s.h * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, s.w, s.h);
    if (wind && weather && (!s.moving || s.gliding)) motion(s, t, dt);
    for (const r of s.pins) {
      if (!['heat', 'quake'].includes(r.kind)) continue;
      if (
        playing &&
        (!playing.quake || playing.sequence) &&
        Date.parse(r.when) > playing.begin + (playing.end - playing.begin) * playing.f
      )
        continue;
      const [x, y] = s.projected(r);
      if (x < 0 || x > s.w || y < 0 || y > s.h) continue;
      if (s.bin && (Date.parse(r.when) <= s.bin.start || Date.parse(r.when) > s.bin.end)) continue;
      const age = (when - Date.parse(r.when)) / 60000,
        pulse = !reduced.matches && events ? Math.sin(t * 0.0028 + r.x) : 0;
      if (r.kind === 'heat' && s.k > 2.2 && !playing) {
        const power = parseFloat(r.fields['Radiative power']);
        if (power > 0) {
          const radius = clamp(Math.sqrt(power) * Math.min(s.k, 12) * 0.76, 8, 35);
          const g = ctx.createRadialGradient(x, y, 3, x, y, radius);
          g.addColorStop(0, '#ff912973');
          g.addColorStop(0.5, '#ff70282b');
          g.addColorStop(1, '#ff7b1600');
          ctx.fillStyle = g;
          ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
        }
      }
      if (age >= 0 && age < 60) ring(x, y, age < 15 ? 8 + pulse * 1.6 : 7, r.color, age < 15 ? 0.72 : 0.35);
      const hit = arrivals.get(r.id);
      if (hit && events && !reduced.matches && !s.bin) {
        const u = (t - hit) / 2600;
        if (u < 1) ring(x, y, 7 + 24 * u, r.color, 1 - u);
        else arrivals.delete(r.id);
      }
    }
    if (s.pick?.point) {
      const [x, y] = s.projected(s.pick);
      if (['heat', 'civil'].includes(s.pick.kind) && wind) {
        const p = sample(s.pick.x, s.pick.y);
        if (p?.ok && Math.hypot(p.u, p.v) > 1) {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(Math.atan2(p.v * s.cos, p.u));
          ctx.strokeStyle = '#a5e5ff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(20, 0);
          ctx.lineTo(63, 0);
          ctx.lineTo(56, -5);
          ctx.moveTo(63, 0);
          ctx.lineTo(56, 5);
          ctx.stroke();
          ctx.restore();
          ctx.font = '12px system-ui';
          ctx.fillStyle = '#08121cec';
          ctx.fillRect(x - 65, y + 36, 130, 23);
          ctx.fillStyle = '#a5e5ff';
          ctx.fillText(
            el('altitude').children[level].textContent + ' · ' + Math.round(Math.hypot(p.u, p.v)) + ' km/h',
            x - 54,
            y + 52,
          );
        }
      }
      ring(x, y, 11, s.pick.color, 0.85);
      if (playing && playing.id === s.pick.id) replay(s, t, x, y);
    }
  }
  function draw(s) {
    const show = s.view === 'live' || s.view === 'thermal';
    // Archive pans reuse a prepared map. Leave the inactive weather controls
    // alone after the initial transition out of a live view.
    if (!show && !active && world.hidden && !surface.isConnected) return false;
    if (show && !surface.isConnected) {
      map.prepend(surface);
      el('cTop').after(fx);
    } else if (!show && surface.isConnected) {
      surface.remove();
      fx.remove();
    }
    if (world.hidden === show) world.hidden = fx.hidden = !show;
    const bottom = show ? el('externalTime').offsetHeight + 26 + 'px' : '';
    if (world.style.bottom !== bottom) world.style.bottom = bottom;
    const readout = el('readout');
    if (readout && readout.style.bottom !== bottom) readout.style.bottom = bottom;
    const hideSurface = !show || !gpu;
    if (surface.hidden !== hideSurface) surface.hidden = hideSurface;
    if (!show) {
      if (active) {
        requested = -1;
        irJob++;
        clearTimeout(irTimer);
        taskId++;
        target = '';
        clearTimeout(timer);
      }
      active = false;
      playing = null;
      open(false);
      return false;
    }
    if (!active) {
      lastFrame = '';
      active = true;
      if (!picture.src) picture.src = 'relief.png';
      if (!weather) fetchModel();
    }
    when = s.bin?.end || Date.now();
    updateField(when);
    satellite(when, s);
    const key = [s.w, s.h, s.x, s.y, s.k, s.cos, s.moving, stamp].join('/');
    if (gpu) localTerrain(s);
    if (gpu && key !== lastFrame) {
      gpu(s);
      lastFrame = key;
    }
    if (playing && !playing.button.isConnected) playing = null;
    if (selected !== s.pick?.id) {
      selected = s.pick?.id;
      playing = null;
    }
    tick(true);
    schedule();
    return !!gpu;
  }
  const knownSources = new Set();
  function track(items) {
    const first = !seen.size,
      t = performance.now();
    for (const r of items) {
      const sig = [r.when, r.status, r.fields?.Updated].join('|');
      if (!first && knownSources.has(r.key) && sig !== seen.get(r.id) && ['heat', 'quake'].includes(r.kind))
        arrivals.set(r.id, t);
      seen.set(r.id, sig);
    }
    for (const r of items) knownSources.add(r.key);
    if (seen.size > 9000) {
      seen.clear();
      arrivals.clear();
    }
  }
  setInterval(() => {
    if (active && !document.hidden) dirty();
  }, 60000);
  let pending = false;
  let lastVolume = 0;
  function animateVolume(t) {
    if (t - lastVolume < 125 || !gpu || !weather || !clouds || reduced.matches || el('lab')?.open) return;
    const s = read();
    if (!s.soft && !s.moving && !s.bin) {
      lastVolume = t;
      when = Date.now();
      gpu(s);
    }
  }
  function animate() {
    pending = false;
    if (!active || document.hidden) return;
    tick();
    animateVolume(performance.now());
    if (!reduced.matches || playing?.running) schedule();
  }
  function schedule() {
    if (!pending) {
      pending = true;
      requestAnimationFrame(animate);
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && active) {
      schedule();
      dirty();
    }
  });
  reduced.addEventListener('change', () => {
    schedule();
    dirty();
  });
  function replay(s, t, x, y) {
    const a = playing;
    if (a.running) a.f = clamp((t - a.start) / 8000);
    if ((a.sequence || !a.quake) && a.progress !== Math.round(a.f * 100)) {
      a.progress = Math.round(a.f * 100);
      const count = a.items.filter((i) => Date.parse(i.when) <= a.begin + (a.end - a.begin) * a.f).length;
      if (count !== a.count) {
        a.count = count;
        dirty();
      }
    }
    if (a.f >= 1 && a.running) {
      a.running = false;
      a.button.textContent = 'Replay';
    }
    a.range.value = Math.round(a.f * 1000);
    if (a.quake && !a.sequence) {
      const seconds = 45 * a.f;
      a.text.textContent =
        '+' +
        seconds.toFixed(1) +
        ' s · P ' +
        Math.round(seconds * 6) +
        ' km · S ' +
        Math.round(seconds * 3.5) +
        ' km travelled';
      const depth = a.depth;
      if (Number.isFinite(depth)) {
        for (const [v, col] of [
          [6, '#a8e8ff'],
          [3.5, '#c7abff'],
        ]) {
          const r = Math.sqrt(Math.max(0, (v * seconds) ** 2 - depth ** 2));
          if (r > 0)
            ring(x, y + s.lift(s.pick), (s.k * r) / 4.644, col, 0.88, s.cos, clamp(a.mag * 0.6, 1, 4));
        }
        const z = Math.min(s.h * 0.32, ((depth * s.k) / 4.644) * s.sin);
        if (z > 0) {
          const top = y + s.lift(s.pick);
          ctx.strokeStyle = '#d3ecff';
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(x, top);
          ctx.lineTo(x, top + z);
          ctx.stroke();
          ctx.setLineDash([]);
          ring(x, top + z, 5, '#bde6ff', 1);
        }
        a.line.setAttribute('r', Math.min(295, seconds * 6 * a.unit));
        a.sline.setAttribute('r', Math.min(295, seconds * 3.5 * a.unit));
      }
    } else {
      const at = a.begin + (a.end - a.begin) * a.f;
      if (!a.quake) {
        const bars = el('records').querySelectorAll('.powerBars i');
        if (a.lastIndex !== Math.floor(100 * a.f)) {
          bars.forEach((b, i) => (b.style.opacity = Date.parse(a.items[i].when) <= at ? 1 : 0.17));
          a.lastIndex = Math.floor(100 * a.f);
        }
      }
      let count = 0;
      for (const r of a.items) {
        if (Date.parse(r.when) > at) continue;
        count++;
        const [u, v] = s.projected(r),
          power = parseFloat(r.fields['Radiative power']);
        if (a.quake) {
          ring(u, v, 10, '#93d1ff', 0.88);
          continue;
        }
        const radius = clamp(Math.sqrt(power || 0) * 2 + 9, 9, 38);
        const g = ctx.createRadialGradient(u, v, 1, u, v, radius);
        g.addColorStop(0, '#ffb762aa');
        g.addColorStop(1, '#ff701000');
        ctx.fillStyle = g;
        ctx.fillRect(u - radius, v - radius, radius * 2, radius * 2);
        ring(u, v, 6, '#ffc177', 0.9);
      }
      a.text.textContent =
        new Date(at).toISOString().slice(5, 16).replace('T', ' ') +
        ' UTC · ' +
        count +
        ' of ' +
        a.items.length +
        (a.quake ? ' quakes' : ' detections');
    }
  }
  function detail(r, container, all) {
    if (!r.point || !['quake', 'heat'].includes(r.kind)) return;
    const quake = r.kind === 'quake',
      depth = parseFloat(r.fields.Depth),
      mag = +r.fields.Magnitude;
    const items = all
      .filter((h) => h.kind === r.kind && h.point && Math.hypot(h.x - r.x, h.y - r.y) * 4.644 <= 50)
      .sort((a, b) => Date.parse(a.when) - Date.parse(b.when));
    const block = document.createElement('section');
    block.className = 'earthStudy';
    const unit = 68 / Math.max(30, depth || 0),
      y = 18 + depth * unit;
    block.innerHTML = `<header><strong></strong><button class="btn">Play</button></header><div class="sectionView"></div><input type="range" min="0" max="1000" value="0" aria-label="Local replay time"><div class="studyTime"></div><small></small>`;
    const button = block.querySelector('button'),
      range = block.querySelector('input'),
      text = block.querySelector('.studyTime'),
      viz = block.querySelector('.sectionView');
    block.querySelector('strong').textContent = quake ? 'Seismic cross-section' : 'Heat history · 50 km';
    block.querySelector('small').textContent = quake
      ? 'Illustrative P and S waves at 6 and 3.5 km/s in uniform rock. Rings appear at surface arrival. Depth line on map capped for readability.'
      : 'Satellite samples only. Glow scales with radiative power. Nearby detections can be unrelated. No fire perimeter or smoke inferred.';
    if (quake && Number.isFinite(depth) && depth >= 0) {
      viz.innerHTML =
        `<svg viewBox="0 0 310 116" width="100%" aria-label="Depth below epicentre"><defs><linearGradient id="stone" x2="0" y2="1"><stop stop-color="#253f50"/><stop offset="1" stop-color="#101920"/></linearGradient></defs><rect y="18" width="310" height="98" fill="url(#stone)"/><path d="M0 18H310M155 18V` +
        y +
        `" stroke="#7193a5" stroke-dasharray="4 2"/><circle cx="155" cy="` +
        y +
        `" r="4" fill="#b5ecff"/><circle cx="155" cy="` +
        y +
        `" r="0" stroke="#a8e8ff" fill="none"/><circle cx="155" cy="` +
        y +
        `" r="0" stroke="#c7abff" fill="none"/><g fill="#e1eff8" font-size="12"><text x="8" y="13">Surface</text><text x="165" y="` +
        (y + 5) +
        `">` +
        depth +
        ` km</text><text x="8" y="107" fill="#a8e8ff">P wave</text><text x="70" y="107" fill="#c7abff">S wave</text></g></svg>`;
      text.textContent = 'Replay the first 45 seconds after origin';
    } else if (quake || items.length < 2 || items[0].when === items.at(-1).when) {
      button.hidden = range.hidden = true;
      text.textContent = quake
        ? 'No usable depth reported.'
        : items.length + ' detections · One acquisition time';
      if (quake) block.querySelector('small').textContent = 'Wave replay requires a reported depth.';
    } else {
      text.textContent = items.length + ' nearby samples · earliest to latest';
      const bars = document.createElement('div');
      bars.className = 'powerBars';
      const peak = Math.max(0, ...items.map((i) => parseFloat(i.status) || 0));
      const key = document.createElement('small');
      key.className = 'powerKey';
      key.textContent = 'Radiative power · ' + (peak ? 'peak ' + peak + ' MW' : 'unreported');
      viz.append(key, bars);
      for (const i of items) {
        const bar = document.createElement('i');
        bar.style.height = clamp((100 * (parseFloat(i.status) || 0)) / (peak || 1), 2, 100) + '%';
        bar.title = i.when + ' · ' + i.status;
        bar.onpointerenter = () => {
          key.textContent = i.when.slice(5, 16).replace('T', ' ') + ' UTC · ' + i.status;
        };
        bar.onpointerleave = () => {
          key.textContent = 'Radiative power · ' + (peak ? 'peak ' + peak + ' MW' : 'unreported');
        };
        bar.onclick = () => {
          range.value = (1000 * (Date.parse(i.when) - a.begin)) / (a.end - a.begin);
          range.oninput();
        };
        bars.append(bar);
      }
    }
    const a = {
      quake,
      depth,
      mag,
      unit,
      id: r.id,
      items,
      button,
      range,
      text,
      line: viz.querySelectorAll('circle')[1],
      sline: viz.querySelectorAll('circle')[2],
      f: 0,
      begin: Date.parse(items[0]?.when),
      end: Date.parse(items.at(-1)?.when),
    };
    function set(on) {
      playing = a;
      selected = r.id;
      a.running = on;
      a.start = performance.now() - a.f * 8000;
      button.textContent = on ? 'Pause' : 'Play';
      dirty();
    }
    button.onclick = () => {
      if (a.f === 1) a.f = 0;
      set(!a.running);
    };
    range.oninput = () => {
      a.f = range.value / 1000;
      set(false);
    };
    const town = near(r.x, r.y);
    if (town) {
      const d = Math.round(4.644 * Math.hypot(town.x - r.x, town.y - r.y));
      if (d <= 200) {
        const note = document.createElement('small');
        note.textContent = 'Nearest mapped city · ' + town.name + ' · ' + d + ' km';
        block.append(note);
      }
    }
    if (items.length > 1) {
      if (items[0].when !== items.at(-1).when && (!quake || (Number.isFinite(depth) && depth >= 0))) {
        const compare = document.createElement('button');
        compare.className = 'localHistory';
        compare.textContent = quake ? 'Replay nearby quakes →' : 'Fit all detections →';
        compare.onclick = () => {
          if (quake) {
            a.sequence = !a.sequence;
            viz.hidden = a.sequence;
            compare.textContent = a.sequence ? 'Return to wave model' : 'Replay nearby quakes →';
            block.querySelector('small').textContent = a.sequence
              ? 'Chronological reports within 50 km. A shared origin or aftershock relationship is unverified.'
              : 'Illustrative P and S waves at 6 and 3.5 km/s in uniform rock.';
            if (!a.sequence) {
              focus(r);
              return;
            }
          }
          fit(r);
          a.f = 0;
          set(true);
        };
        block.append(compare);
      }
      const peers = document.createElement('details'),
        head = document.createElement('summary');
      head.textContent = items.length - 1 + ' other ' + (quake ? 'quakes' : 'detections') + ' within 50 km';
      peers.append(head);
      for (const h of items.filter((h) => h.id !== r.id).slice(-40)) {
        const b = document.createElement('button');
        b.textContent =
          h.when.slice(5, 16).replace('T', ' ') + ' UTC   ·   ' + h.status + '   ·   ' + h.title;
        b.onclick = () => focus(h);
        peers.append(b);
      }
      block.append(peers);
    }
    container.querySelector('.assessment')?.after(block);
  }
  return {
    draw,
    rise,
    miniature(x, r, k) {
      const c = document.createElement('canvas');
      const width = Math.ceil(x.canvas.width / 2);
      c.width = width;
      c.height = 72;
      const g = c.getContext('2d'),
        out = g.createImageData(width, 72);
      for (let j = 0; j < 72; j++)
        for (let i = 0; i < width; i++) {
          const a = r.x + ((i - width / 2) * 2) / k,
            b = r.y + ((j - 36) * 2) / k,
            h = elevation(a, b);
          const shade =
            clamp((h - elevation(a - 0.8, b - 0.8)) / 600, -0.5, 0.65) * 65 + Math.min(50, h / 50);
          const base = (j * width + i) * 4;
          out.data[base] = 15 + shade;
          out.data[base + 1] = 30 + shade;
          out.data[base + 2] = 40 + shade;
          out.data[base + 3] = 255;
        }
      g.putImageData(out, 0, 0);
      x.save();
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.drawImage(c, 0, 0, x.canvas.width, 144);
      x.restore();
    },
    detail,
    track,
    lights,
    opacity: (r) => {
      if (!active || !['heat', 'quake'].includes(r.kind)) return 1;
      if (
        playing &&
        (!playing.quake || playing.sequence) &&
        playing.items.some((i) => i.id === r.id) &&
        Date.parse(r.when) > playing.begin + (playing.end - playing.begin) * playing.f
      )
        return 0.055;
      return 1 - 0.45 * clamp(((when - Date.parse(r.when)) / HOUR - 1) / 22);
    },
  };
};
