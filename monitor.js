{
  const $ = (s) => document.querySelector(s);
  if (location.hash === '#exercise') document.body.dataset.view = 'monitor';
  const esc = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const RM = matchMedia('(prefers-reduced-motion: reduce)');
  const LV = {
    y: { c: '#f2d11a', rgb: [242, 209, 26], name: 'Yellow', m: 'be aware' },
    o: { c: '#f08a00', rgb: [240, 138, 0], name: 'Orange', m: 'be prepared' },
    r: { c: '#e0262b', rgb: [224, 38, 43], name: 'Red', m: 'take action' },
  };
  const epoch = Date.UTC(2026, 11, 16, 19);
  let now0 = epoch;
  const fmtT = (ms) => {
    const d = new Date(ms);
    return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');
  };
  const fmtRel = (h) => {
    const m = Math.round(-h * 60);
    return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : Math.round(m / 60) + ' h ago';
  };
  const hAt = (h) => now0 + h * 3600e3;
  const dayLabel = (h) => {
    const d = new Date(hAt(h)),
      n = new Date(now0);
    return d.getUTCDate() === n.getUTCDate()
      ? ''
      : d.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' }) + ' ';
  };
  let rnd = ((s) => () => {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  })(20261216);
  const gauss = () => {
    let u = 0,
      v = 0;
    while (!u) u = rnd();
    while (!v) v = rnd();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  // projection (Lambert azimuthal equal-area, centred 52N 12E), same as the data
  let PJ;
  const la0 = (52 * Math.PI) / 180,
    lo0 = (12 * Math.PI) / 180,
    sl0 = Math.sin(la0),
    cl0 = Math.cos(la0);
  function proj(lon, lat) {
    const l = (lon * Math.PI) / 180 - lo0,
      p = (lat * Math.PI) / 180,
      k = Math.sqrt(2 / (1 + sl0 * Math.sin(p) + cl0 * Math.cos(p) * Math.cos(l)));
    const x = k * Math.cos(p) * Math.sin(l),
      y = -k * (cl0 * Math.sin(p) - sl0 * Math.cos(p) * Math.cos(l));
    return [(x - PJ.X0) * PJ.S, (y - PJ.Y0) * PJ.S];
  }
  function unproj(wx, wy) {
    const x = wx / PJ.S + PJ.X0,
      y = -(wy / PJ.S + PJ.Y0),
      r = Math.hypot(x, y);
    if (r < 1e-9) return [12, 52];
    const c = 2 * Math.asin(Math.min(1, r / 2));
    const lat = Math.asin(Math.cos(c) * sl0 + (y * Math.sin(c) * cl0) / r),
      lon = lo0 + Math.atan2(x * Math.sin(c), r * cl0 * Math.cos(c) - y * sl0 * Math.sin(c));
    return [(lon * 180) / Math.PI, (lat * 180) / Math.PI];
  }
  let KMU; // km per world unit
  const dec = (a) => {
    const o = new Float32Array(a.length);
    let x = 0,
      y = 0;
    for (let i = 0; i < a.length; i += 2) {
      x += a[i];
      y += a[i + 1];
      o[i] = x / 10;
      o[i + 1] = y / 10;
    }
    return o;
  };
  function cellPaths(c) {
    if (c.raw) {
      c.fill = pathOf(c.raw[0].map(dec), true);
      c.coast = pathOf(c.raw[1].map(dec), false);
      c.raw = null;
    }
    return c;
  }
  function pickLod(k) {
    return lods.find((l) => l.tol * k <= 0.75) || lods[lods.length - 1];
  }
  function cellsIn(k, x0, y0, x1, y1) {
    return pickLod(k)
      .cells.filter(
        (c) => c.i * CELL < x1 && (c.i + 1) * CELL > x0 && c.j * CELL < y1 && (c.j + 1) * CELL > y0,
      )
      .map(cellPaths);
  }
  const warningBounds = new WeakMap();
  function warningPath(rings,close) {
    const path = pathOf(rings,close);
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
    for(const ring of rings) for(let j=0;j<ring.length;j+=2){
      left=Math.min(left,ring[j]); right=Math.max(right,ring[j]);
      top=Math.min(top,ring[j+1]); bottom=Math.max(bottom,ring[j+1]);
    }
    warningBounds.set(path,{left,top,right,bottom});
    return path;
  }
  function inBounds(w,x0,y0,x1,y1,k) {
    const box=warningBounds.get(w.path), margin=Math.max(4,8/k);
    return !box || (box.right>=x0-margin && box.left<=x1+margin &&
      box.bottom>=y0-margin && box.top<=y1+margin);
  }
  function pathOf(rings, close) {
    const p = new Path2D();
    for (const r of rings) {
      p.moveTo(r[0], r[1]);
      for (let i = 2; i < r.length; i += 2) p.lineTo(r[i], r[i + 1]);
      if (close) p.closePath();
    }
    return p;
  }

  // state
  let home = null,
    origin = null;
  const S = {
    cam: { x: 700, y: 480, k: 1 },
    sel: null,
    hover: null,
    filter: null,
    t: 0,
    live: true,
    playing: false,
    layers: { names: true, lights: true, warn: true, obs: true, borders: true, grid: false },
    cases: [],
    watch: new Set(),
    boot: 0,
    bootT: 0,
  };
  let D,
    lods,
    CELL,
    coastAll,
    borders,
    grid,
    places = [],
    warnings = [],
    zones = [],
    obs = [],
    hotspots = [],
    lights,
    W = 0,
    H = 0,
    dpr = 1,
    kFit = 1;
  const hx = document.createElement('canvas').getContext('2d');
  const mapEl = $('#map'),
    cb = $('#cBase'),
    ct = $('#cTop'),
    cg = $('#cGl'),
    xb = cb.getContext('2d', { alpha: true, willReadFrequently: location.hash === '#exercise' }),
    xt = ct.getContext('2d', { willReadFrequently: location.hash === '#exercise' });
  let DPR = 1, surfaceRatio = 1,
    lastWheel = 0,
    settleT = 0,
    soft = false,
    litBmp = null,
    glKey = '',
    BD = true,
    gl,
    glP,
    glN = 0,
    rafOn = false,
    topDirty = true,
    lastTop = 0;
  const req = (overlay = true) => {
    if (overlay) topDirty = true;
    if (!rafOn && D) {
      rafOn = true;
      requestAnimationFrame(frame);
    }
  };
  const dirty = () => {
    BD = true;
    req(!!(S.sel || S.watch.size || S.hover));
  };

  // load
  function load() {
    $('#loading').innerHTML =
      '<div class="lc"><span id="lmsg">Loading map data</span><div class="pb" role="progressbar" aria-label="Loading map data" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div></div>';
    const pb = $('#loading [role=progressbar]');
    fetch('data.json')
      .then(async (r) => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const tot = +r.headers.get('content-length') || 0,
          rd = r.body.getReader();
        let got = 0,
          ch = [];
        for (;;) {
          const { done, value } = await rd.read();
          if (done) break;
          ch.push(value);
          got += value.length;
          const p = tot ? (got / tot) * 100 : Math.min(95, got / 12e3);
          pb.firstChild.style.width = p + '%';
          pb.setAttribute('aria-valuenow', Math.round(p));
          $('#lmsg').textContent = 'Loading map data, ' + Math.round(got / 1024) + ' KB';
        }
        const b = new Uint8Array(got);
        let o = 0;
        for (const c of ch) {
          b.set(c, o);
          o += c.length;
        }
        $('#lmsg').textContent = 'Preparing map';
        await idle();
        return JSON.parse(new TextDecoder().decode(b));
      })
      .then(init)
      .catch((e) => {
        console.warn(e);
        $('#loading').innerHTML =
          '<div class="lc"><span>Could not load the map data. Check your connection.</span><button class="btn" id="retry">Try again</button></div>';
        $('#retry').onclick = load;
      });
  }
  const idle = () => new Promise((r) => setTimeout(r, 0));
  load();

  async function init(d) {
    D = d;
    PJ = d.proj;
    KMU = 6371 / PJ.S;
    CELL = d.cell;
    lods = d.lods.map((l) => ({
      tol: l.tol,
      cells: Object.entries(l.cells).map(([k, v]) => {
        const [i, j] = k.split(',').map(Number);
        return { i, j, raw: v, fill: null, coast: null };
      }),
    }));
    coastAll = new Path2D();
    for (const c of lods[0].cells) coastAll.addPath(cellPaths(c).coast);
    borders = pathOf(d.borders.map(dec), false);
    const g = [];
    for (let lo = -30; lo <= 60; lo += 5) {
      const r = [];
      for (let la = 30; la <= 76; la += 0.5) r.push(...proj(lo, la));
      g.push(r);
    }
    for (let la = 30; la <= 75; la += 5) {
      const r = [];
      for (let lo = -35; lo <= 65; lo += 0.5) r.push(...proj(lo, la));
      g.push(r);
    }
    grid = pathOf(g, false);
    places = d.places.map((p) => ({
      x: p[0],
      y: p[1],
      pop: p[2],
      name: p[3],
      country: p[4],
      lon: p[5],
      lat: p[6],
    }));
    const rel = (s) => {
      const m = /(Thu )?(\d+):(\d+)/.exec(s);
      return +m[2] + (m[1] ? 24 : 0) - 19;
    };
    for (const r of d.regions) {
      if (r.name === 'Finnmark') continue;
      warnings.push({
        id: 'w-' + r.name,
        kind: 'region',
        name: r.name,
        country: r.country,
        level: r.level,
        hazard: r.hazard,
        from: rel(r.from),
        until: rel(r.until),
        path: warningPath(r.rings.map(dec), true),
        x: r.c[0],
        y: r.c[1],
      });
    }
    d.zones.forEach((z, i) => {
      const w = {
        id: 'z' + i,
        kind: 'zone',
        name: z.name,
        country: 'Norway',
        level: z.level,
        hazard: 'Gale',
        from: -12,
        until: 4,
        issued: z.issued,
        path: warningPath(z.segs.map(dec), false),
        x: z.label[0],
        y: z.label[1] + 18,
        sea: true,
      };
      warnings.push(w);
      zones.push(w);
    });
    warnings.sort((a, b) => (a.level === b.level ? 0 : a.level === 'o' ? -1 : 1));
    await idle();
    genObs();
    genHotspots();
    setup();
    await idle();
    genLights();
    await idle();
    // A direct Explore link covers the monitor. Avoid allocating its GPU
    // context and painting the light atlas until the monitor is visible.
    const deferLighting = /^#(terrain|connections|compare|consequences|imagery|sensors)$/.test(location.hash);
    if (!deferLighting) initGL();
    await idle();
    resize();
    fitView(false);
    await idle();
    buildUI();
    syncQueue();
    $('#loading').remove();
    S.bootT = performance.now();
    S.boot = RM.matches ? 1 : 0;
    dirty();
    bootUI();
    tick();
    scheduleLive();
    $('#app').dataset.ready = '1';
    runFeeds();
    restoring = true;
    workspace(
      {
        '#exercise': 'monitor',
        '#archive': 'fires',
        '#fires': 'thermal',
        '#thermal': 'thermal',
        '#cyber': 'cyber',
        '#weather': 'weather', '#extremes':'weather', '#forecast':'weather',
      }[location.hash.split('?')[0]] || 'live',
    );
    if (location.hash === '#weather?3d') setPitch(preferredPitch, false);
    const startTab = location.hash.slice(1);
    restoring = false;
    route(true);
    if(startTab==='forecast') VigiaForecast.open('replaceState');
    if(startTab==='extremes') VigiaExtremes.open('replaceState');
    if (['terrain', 'connections', 'compare', 'consequences', 'imagery', 'sensors'].includes(startTab)) lab.open(startTab);
    if (deferLighting) {
      const revealMonitor = () => {
        initGL();
        DPR = 0;
        resize();
        dirty();
      };
      if ($('#lab').open) $('#lab').addEventListener('close', revealMonitor, { once: true });
      else revealMonitor();
    }
    $('.brand').onclick = (e) => {
      e.preventDefault();
      workspace('live');
    };
    window.addEventListener('popstate', restoreRoute);
    setTimeout(warm, 2800);
  }
  function warm() {
    const todo = lods.flatMap((l) => l.cells.filter((c) => c.raw));
    const step = (dl) => {
      if ($('#lab')?.open || globeOn() || drag || inert || fly || S.playing || performance.now() - lastWheel < 250) {
        setTimeout(step, 250);
        return;
      }
      const t = performance.now();
      while (todo.length && performance.now() - t < 4) cellPaths(todo.shift());
      if (todo.length) (self.requestIdleCallback || setTimeout)(step);
    };
    step();
  }

  // observations (simulated)
  const TYPES = {
    road: 'Road closure',
    quake: 'Earthquake',
    air: 'Air quality',
    health: 'Health advisory',
    energy: 'Grid disturbance',
    avia: 'Airport disruption',
    freight: 'Port delay',
    marine: 'Marine notice',
    fire: 'Active fire',
    flood: 'High river level',
    env: 'Pollution report',
    civil: 'Civil alert',
    hum: 'Humanitarian update',
  };
  function nearest(x, y) {
    let b = null,
      bd = 1e9;
    for (const p of places) {
      if (p.pop < 40000) continue;
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < bd) {
        bd = d;
        b = p;
      }
    }
    return b;
  }
  function mkObs(type, lon, lat, h, extra = {}) {
    const [x, y] = proj(lon, lat),
      n = nearest(x, y);
    const o = {
      id: 'o' + obs.length + '-' + Math.round(rnd() * 1e6),
      type,
      x,
      y,
      lon,
      lat,
      h,
      place: n ? n.name : '',
      country: n ? n.country : '',
      ...extra,
    };
    o.title = extra.title || TYPES[type];
    return o;
  }
  function genObs() {
    const big = places.filter((p) => p.pop > 900000);
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const recent = () => -Math.min(23.9, Math.abs(gauss()) * 2.2);
    const any = () => -rnd() * 23.9;
    for (let i = 0; i < 212; i++)
      obs.push(
        mkObs('road', 4.45 + gauss() * 0.32, 51.9 + gauss() * 0.16, -Math.min(23.9, Math.abs(gauss()) * 2.4)),
      );
    for (let i = 0; i < 40; i++) {
      const p = pick(big);
      obs.push(mkObs('road', p.lon + gauss() * 0.15, p.lat + gauss() * 0.1, any()));
    }
    for (let i = 0; i < 64; i++)
      obs.push(
        mkObs('quake', 25.2 + gauss() * 0.55, 35.15 + gauss() * 0.28, any(), {
          mag: +(1.8 + Math.abs(gauss()) * 0.6).toFixed(1),
          depth: +(5 + rnd() * 20).toFixed(1),
        }),
      );
    const qz = [
      [13.5, 42.5],
      [15, 38.2],
      [27.5, 39],
      [29, 40.7],
      [26.5, 45.7],
      [-21.5, 64],
      [22, 38.3],
      [20.5, 39.6],
      [36, 37],
      [11, 44.3],
    ];
    for (let i = 0; i < 22; i++) {
      const q = pick(qz);
      obs.push(
        mkObs('quake', q[0] + gauss() * 0.4, q[1] + gauss() * 0.3, any(), {
          mag: +(1.9 + Math.abs(gauss()) * 0.7).toFixed(1),
          depth: +(3 + rnd() * 30).toFixed(1),
        }),
      );
    }
    obs.push(mkObs('quake', 19.94, 50.06, -11.32, { mag: 2.5, depth: 0, title: 'Earthquake', pinned: true }));
    const cityType = (t, n, title) => {
      for (let i = 0; i < n; i++) {
        const p = pick(big);
        obs.push(
          mkObs(t, p.lon + gauss() * 0.08, p.lat + gauss() * 0.05, any(), title ? { title: title() } : {}),
        );
      }
    };
    cityType('air', 24, () =>
      pick(['PM2.5 above limit', 'PM10 above limit', 'Ozone above threshold', 'NO₂ above limit']),
    );
    cityType('health', 30, () => pick(['Health advisory', 'Heat-health notice', 'Water advisory']));
    cityType('energy', 15);
    cityType('avia', 14, () => pick(['Airport disruption', 'Airspace restriction']));
    cityType('env', 12);
    cityType('civil', 2);
    cityType('hum', 5);
    const ports = [
      [4.3, 51.95],
      [9.95, 53.55],
      [4.4, 51.25],
      [-0.3, 39.45],
      [2.17, 41.35],
      [5.35, 43.3],
      [8.9, 44.4],
      [23.6, 37.94],
    ];
    for (let i = 0; i < 8; i++) {
      const p = pick(ports);
      obs.push(mkObs('freight', p[0], p[1], any()));
    }
    for (let i = 0; i < 3; i++) obs.push(mkObs('marine', 24 + rnd() * 6, 70.9 + rnd() * 0.3, -rnd() * 10));
    obs.push(mkObs('fire', -0.62, 39.2, -3.4, { title: 'Active fire detection' }));
    for (let i = 0; i < 7; i++)
      obs.push(mkObs('flood', -8.3 + gauss() * 0.4, 41.6 + gauss() * 0.4, recent()));
  }
  function genHotspots() {
    const W = (id) => warnings.filter((w) => id.includes(w.name));
    const P = (lon, lat) => proj(lon, lat);
    const q = obs.find((o) => o.pinned);
    hotspots = [
      {
        n: 1,
        hazard: 'Gale',
        place: 'Finnmark coast',
        kind: 'warn',
        level: 'o',
        ws: zones,
        lon: 25.6,
        lat: 70.75,
        zoom: 4,
        tz: 0.8,
      },
      {
        n: 2,
        hazard: 'Heavy rain',
        place: 'Northern Portugal',
        kind: 'warn',
        level: 'o',
        ws: W(['Porto', 'Braga', 'Viana do Castelo']),
        lon: -8.4,
        lat: 41.45,
        zoom: 6,
        tz: 1.3,
      },
      {
        n: 3,
        hazard: 'Wind',
        place: 'Provence, France',
        kind: 'warn',
        level: 'y',
        ws: W(['Bouches-du-Rhône', 'Var', 'Gard', 'Hérault']),
        lon: 5.1,
        lat: 43.55,
        zoom: 6,
        tz: 1.3,
      },
      {
        n: 4,
        hazard: 'Road closures',
        place: 'Rotterdam ring',
        kind: 'cluster',
        type: 'road',
        lon: 4.45,
        lat: 51.9,
        zoom: 10,
        r: 60,
        tz: 3,
      },
      {
        n: 5,
        hazard: 'M2.5 earthquake',
        place: 'Southern Poland',
        kind: 'obs',
        o: q,
        lon: 19.94,
        lat: 50.06,
        zoom: 6,
        tz: 2,
      },
      {
        n: 6,
        hazard: 'Seismic swarm',
        place: 'Crete',
        kind: 'cluster',
        type: 'quake',
        lon: 25.2,
        lat: 35.15,
        zoom: 6,
        r: 90,
        tz: 1.6,
      },
    ];
    hotspots.forEach((h) => {
      [h.x, h.y] = P(h.lon, h.lat);
      h.id = 'h' + h.n;
      h.title = h.hazard + ', ' + h.place;
      if (h.ws) h.until = Math.min(...h.ws.map((w) => w.until));
    });
  }
  function clusterObs(h, t = S.t) {
    const R = (h.r || 60) / KMU;
    return obs.filter(
      (o) => o.type === h.type && o.h <= t && o.h > t - 24 && Math.hypot(o.x - h.x, o.y - h.y) < R,
    );
  }
  function hsWhen(h) {
    if (h.kind === 'warn') {
      const end = Math.min(...h.ws.filter(wActive).map((w) => w.until));
      return Number.isFinite(end) ? 'until ' + dayLabel(end) + fmtT(hAt(end)) : 'Inactive';
    }
    if (h.kind === 'obs') return fmtT(hAt(h.o.h)) + ' UTC';
    const n = clusterObs(h).length;
    return n + (h.type === 'road' ? ' in area' : ' events, 24 h');
  }

  // lights: scatter points by population, brightest cities switch on first
  function genLights() {
    const sorted = [...places].sort((a, b) => b.pop - a.pop);
    const arr = [];
    sorted.forEach((p, i) => {
      const pop = Math.max(p.pop, 8000),
        lp = Math.log10(pop),
        sp = 0.3 + (lp - 3.9) * 0.75,
        n = Math.min(420, Math.max(6, Math.round((pop / 20000) ** 0.68 * 9)));
      const rank = (i / sorted.length) * 0.85;
      for (let k = 0; k < n; k++) {
        const a = rnd() * 6.283,
          d = Math.abs(gauss() * sp) ** 1.1;
        arr.push(
          p.x + Math.cos(a) * d,
          p.y + Math.sin(a) * d,
          0.6 + rnd() * 0.9,
          0.35 + rnd() * 0.65,
          rank + rnd() * 0.12,
        );
      }
    });
    lights = new Float32Array(arr);
    glN = arr.length / 5;
  }
  let initialRenderer;
  function initGL() {
    gl =
      view === 'monitor'
        ? null
        : cg.getContext('webgl', { premultipliedAlpha: true, antialias: false, alpha: true });
    // Software WebGL (VMs, remote desktops, blocked drivers) copies every frame back to the CPU: draw lights in 2D there.
    const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info'),
      rn = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    if (gl && rn) initialRenderer = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(rn);
    if (!gl || initialRenderer) {
      gl = null;
      soft = true;
      cg.style.display = 'none';
      buildLitBmp();
      return;
    }
    buildLitBmp();
    const vs = `attribute vec2 p;attribute float s,b,r;uniform vec3 cam;uniform vec2 res;uniform float dpr,on,vis,ground;varying float a;
  void main(){vec2 q=(p-cam.xy)*cam.z*vec2(1.,ground)+res*.5;gl_Position=vec4(q/res*2.-1.,0.,1.);gl_Position.y*=-1.;gl_PointSize=clamp(s*pow(cam.z,.45)*1.1,1.,4.5)*dpr;a=b*smoothstep(r,r+.1,on)*vis*clamp(.16+cam.z*.09,.16,.75);}`;
    const fs = `precision mediump float;varying float a;void main(){float d=length(gl_PointCoord-.5)*2.;float f=a*max(0.,1.-d*d);gl_FragColor=vec4(vec3(.86,.91,.97)*f,f);}`;
    const sh = (t, s) => {
      const o = gl.createShader(t);
      gl.shaderSource(o, s);
      gl.compileShader(o);
      return o;
    };
    glP = gl.createProgram();
    gl.attachShader(glP, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(glP, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(glP);
    gl.useProgram(glP);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, lights, gl.STATIC_DRAW);
    [
      ['p', 2, 0],
      ['s', 1, 8],
      ['b', 1, 12],
      ['r', 1, 16],
    ].forEach(([n, sz, off]) => {
      const l = gl.getAttribLocation(glP, n);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, sz, gl.FLOAT, false, 20, off);
    });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
  }

  // view
  function resize() {
    const r = mapEl.getBoundingClientRect(),
      ow = W,
      oh = H;
    if (!r.width || !r.height) return;
    if (ow === r.width && oh === r.height && cb.width && DPR === Math.min(2, devicePixelRatio)) return;
    W = r.width;
    H = r.height;
    DPR = Math.min(2, devicePixelRatio || 1);
    // Bound the cost of copying large map surfaces on software display drivers.
    // Small screens and accelerated renderers keep their native pixel density.
    surfaceRatio = soft ? Math.min(DPR,Math.max(1,Math.sqrt(1100000/(W*H)))) : DPR;
    // A fractional increase under 20% costs two backing-store reallocations
    // per flight. Keep a stable CSS pixel scale on large software canvases.
    if (soft && surfaceRatio < 1.2) surfaceRatio = 1;
    dpr = surfaceRatio;
    for (const c of [cb, ct, cg]) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    glKey = '';
    kFit = Math.min(W / 800, H / (880 + 110));
    if (!ow) S.cam.k = kFit;
    else if (!S.sel && !fly && Math.abs(S.cam.x - 715) < 1) S.cam.k = kFit;
    if (ow && (ow !== W || oh !== H) && view === 'fires' && !selection) fitPortugal();
    if (ow && D && $('#app').dataset.ready && cinemaView()) {
      drawBase();
      drawTop(performance.now());
    }
    dirty();
  }
  new ResizeObserver(() => {
    if (D) resize();
  }).observe(mapEl);
  function fitView(anim = true) {
    const tgt = { x: 715, y: 470, k: kFit };
    anim ? flyTo(tgt) : Object.assign(S.cam, tgt);
    dirty();
  }
  // Orthographic camera. X stays east-west. Ground Y foreshortens with pitch,
  // while a positive data value projects vertically above the ground.
  let pitch = 0,
    cosPitch = 1,
    sinPitch = 0,
    pitchMotion = null,
    preferredPitch = 42,
    peek = null,
    binFocus = null,
    cyHour = null;
  function setPitch(degrees, animate = true) {
    const control = $('#tilt');
    control.setAttribute('aria-pressed', String(degrees > 0));
    $('#pitchBox').hidden = !degrees;
    wxMode.hidden = view!=='weather'||!degrees;
    if(wxMode.hidden)wxRelief.hidden=true;
    mapEl.classList.toggle('weatherField',!wxMode.hidden);
    if(view==='weather' && $('#wxCaption')){
      $('#wxCaption').textContent=(degrees?'Estimated surface':'Weather points')+' · '+metrics[metric].units;
      $('#wxTicks').innerHTML=(degrees && metric==='temperature'?['≤ −10','0','10','20','≥ 30']:metrics[metric].ticks).map(t=>'<small>'+t+'</small>').join('');
    }
    $('#pitch').value = degrees || preferredPitch;
    $('#pitchVal').textContent = Math.round(degrees || preferredPitch) + '°';
    $('#heightKey').textContent =
      {
        live: 'Height · heat MW / quake recency',
        thermal: 'Height · heat power, 0–60+ MW',
        weather: metrics[metric].label+' · '+metrics[metric].units+' · Tilt',
        fires: 'Height · alerts in last 24 h',
      }[view] || '';
    pitchMotion = animate && !RM.matches ? { at: performance.now(), from: pitch, to: degrees } : null;
    if (!pitchMotion) applyPitch(degrees);
    dirty();
  }
  function applyPitch(degrees) {
    pitch = degrees;
    cosPitch = Math.cos((pitch * Math.PI) / 180);
    sinPitch = Math.sin((pitch * Math.PI) / 180);
    BD = true;
  }
  $('#tilt').onclick = () =>
    setPitch($('#tilt').getAttribute('aria-pressed') === 'true' ? 0 : preferredPitch);
  $('#pitch').oninput = (e) => {
    preferredPitch = +e.target.value;
    setPitch(preferredPitch, false);
  };
  function lift(r) {
    if (!pitch) return 0;
    let ratio = 0;
    if (view === 'weather') {
      if(wxDetail || !wxDevice || !wxMesh?.indices.length)return 0;
      const [lo, hi] = metrics[metric].range;
      ratio = (parseFloat(r.status) - lo) / (hi - lo);
    } else if (view === 'thermal' && r.kind === 'heat') ratio = parseFloat(r.fields['Radiative power']) / 60;
    else if (view === 'fires') ratio = 1 - (clockAt() - Date.parse(r.when)) / (24 * hour);
    else if (view === 'live' && r.kind === 'heat')
      ratio = Math.sqrt(Math.max(0, parseFloat(r.fields['Radiative power'])) / 60);
    else if (view === 'live' && r.kind === 'quake')
      ratio = 1 - (Date.now() - Date.parse(r.when)) / (liveSpan * hour);
    return Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) * (view==='weather'?wxAmplitude():sinPitch * Math.min(H * 0.14, 115)) : 0;
  }
  function projected(r) {
    const [x, y] = w2s(r.x, r.y);
    return [x, y - lift(r) - earth.rise(r, { k: S.cam.k, sin: sinPitch })];
  }
  function linkRow(el, r) {
    if (!r.point) return;
    const hover = () => {
      peek = r;
      spatial(r);
      dirty();
    };
    const off = () => {
      if (peek === r) {
        spatial(null);
        peek = null;
        dirty();
      }
    };
    el.onpointerenter = hover;
    el.onpointerleave = off;
    el.onfocus = hover;
    el.onblur = off;
  }
  function slide(el, offset = 18) {
    if (!el || RM.matches) return;
    el.animate(
      [
        { opacity: 0.55, transform: 'translateX(' + offset + 'px)' },
        { opacity: 1, transform: 'translateX(0)' },
      ],
      { duration: 245, easing: 'cubic-bezier(.2,.8,.2,1)' },
    );
  }
  const w2s = (x, y) => [(x - S.cam.x) * S.cam.k + W / 2, (y - S.cam.y) * S.cam.k * cosPitch + H / 2];
  const s2w = (x, y) => [(x - W / 2) / S.cam.k + S.cam.x, (y - H / 2) / (S.cam.k * cosPitch) + S.cam.y];
  let fly = null;
  function flyTo(t, dur) {
    // smooth zoom (van Wijk & Nuij)
    fly = null;
    inert = null;
    if (RM.matches) {
      Object.assign(S.cam, t);
      dirty();
      return;
    }
    const rho = 1.35,
      c0 = { ...S.cam },
      w0 = W / c0.k,
      w1 = W / t.k,
      dx = t.x - c0.x,
      dy = t.y - c0.y,
      d2 = dx * dx + dy * dy,
      r2 = rho * rho;
    let f, Sd;
    if (d2 < 1e-6) {
      Sd = Math.log(w1 / w0) / rho;
      f = (s) => [c0.x, c0.y, w0 * Math.exp(rho * s * Sd)];
    } else {
      const d1 = Math.sqrt(d2),
        b0 = (w1 * w1 - w0 * w0 + r2 * r2 * d2) / (2 * w0 * r2 * d1),
        b1 = (w1 * w1 - w0 * w0 - r2 * r2 * d2) / (2 * w1 * r2 * d1),
        q0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0),
        q1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
      Sd = (q1 - q0) / rho;
      f = (s) => {
        const u = s * Sd,
          ch = Math.cosh(q0),
          v = (w0 / (r2 * d1)) * (ch * Math.tanh(rho * u + q0) - Math.sinh(q0));
        return [c0.x + v * dx, c0.y + v * dy, (w0 * ch) / Math.cosh(rho * u + q0)];
      };
    }
    fly = {
      f,
      width: W,
      initial: c0.k,
      t0: performance.now(),
      dur: dur || Math.min(1150, Math.max(450, Math.abs(Sd) * 410)),
      end: t,
    };
    dirty();
  }
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

  // pan / zoom
  mapEl.addEventListener('pointercancel', () => {
    drag = null;
    inert = null;
    mapEl.classList.remove('drag');
  });
  let drag = null,
    vel = [0, 0],
    inert = null;
  mapEl.addEventListener('pointerdown', (e) => {
    if (!D || e.target.closest('.float,#loading,button')) return;
    spatial(null);
    hideTip();
    mapEl.setPointerCapture(e.pointerId);
    vel = [0, 0];
    drag = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0, samples: [] };
    fly = null;
    inert = null;
    mapEl.classList.add('drag');
  });
  mapEl.addEventListener('pointermove', (e) => {
    if (drag) {
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y,
        now = performance.now(),
        dt = Math.max(1, now - drag.t);
      S.cam.x -= dx / S.cam.k;
      S.cam.y -= dy / (S.cam.k * cosPitch);
      // Retain direct pointer tracking. Estimate release velocity over recent
      // samples so a coalesced final event cannot launch a spurious long pan.
      const samples = drag.samples;
      samples.push({ x: drag.x, y: drag.y, t: drag.t });
      while (samples.length > 1 && now - samples[1].t >= 48) samples.shift();
      const first = samples[0], windowMs = Math.max(8, now - first.t);
      vel = dt > 100 ? [0,0] : [(e.clientX-first.x)/windowMs, (e.clientY-first.y)/windowMs];
      drag.x = e.clientX;
      drag.y = e.clientY;
      drag.t = now;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      dirty();
      return;
    }
    const r = mapEl.getBoundingClientRect(),
      mx = e.clientX - r.left,
      my = e.clientY - r.top;
    if (!D) return;
    const [wx, wy] = s2w(mx, my),
      ll = unproj(wx, wy);
    $('#coord').textContent =
      Math.abs(ll[1]).toFixed(2) +
      '° ' +
      (ll[1] >= 0 ? 'N' : 'S') +
      ', ' +
      Math.abs(ll[0]).toFixed(2) +
      '° ' +
      (ll[0] >= 0 ? 'E' : 'W');
    if (view !== 'monitor') {
      if (tour || fly || e.target.closest('.float')) {
        if (!peek) spatial(null);
        hideTip();
        return;
      }
      const r = recordHit(mx, my);
      if (cinemaView()) {
        spatial(r);
        hideTip();
        mapEl.style.cursor = r ? 'pointer' : '';
        return;
      }
      mapEl.style.cursor = r ? 'pointer' : '';
      if (r) {
        tip.innerHTML = '<b>' + esc(r.title) + '</b><span>' + esc(r.status) + (view==='weather' ? ' · '+esc(r.subtitle.startsWith('Model')?'Model estimate':'Observation') : '') + '</span>';
        tip.style.left = Math.min(W - tip.offsetWidth - 6, mx + 12) + 'px';
        tip.style.top = my + 12 + 'px';
        tip.classList.add('on');
      } else hideTip();
      return;
    }
    const h = hit(mx, my, wx, wy);
    if ((h && h.id) !== (S.hover && S.hover.id)) {
      S.hover = h;
      mapEl.style.cursor = h ? 'pointer' : '';
      req();
    }
    h ? showTip(h, mx, my) : hideTip();
  });
  mapEl.addEventListener('pointerup', (e) => {
    mapEl.classList.remove('drag');
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    dirty();
    if (moved < 4) {
      const r = mapEl.getBoundingClientRect(),
        mx = e.clientX - r.left,
        my = e.clientY - r.top,
        [wx, wy] = s2w(mx, my),
        h = view === 'monitor' ? hit(mx, my, wx, wy) : recordHit(mx, my);
      if (h) view === 'monitor' ? select(h, true) : focusRecord(h, true);
      return;
    }
    if (!RM.matches && Math.hypot(...vel) > 0.15) {
      const f = Math.min(16, 54 / Math.hypot(...vel));
      inert = { vx: vel[0] * f, vy: vel[1] * f };
      dirty();
    }
  });
  mapEl.addEventListener('pointercancel', () => {
    if (!drag) return;
    drag = null;
    mapEl.classList.remove('drag');
    dirty();
  });
  mapEl.addEventListener('pointerleave', () => {
    spatial(null);
    hideTip();
  });
  mapEl.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      spatial(null);
      fly = null;
      inert = null;
      lastWheel = performance.now();
      clearTimeout(zoomAt.timer);
      zoomAt.timer = setTimeout(dirty, 200);
      const r = mapEl.getBoundingClientRect(),
        mx = e.clientX - r.left,
        my = e.clientY - r.top;
      zoomAt(mx, my, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)));
    },
    { passive: false },
  );
  function zoomAt(mx, my, f) {
    const [wx, wy] = s2w(mx, my),
      k = Math.max(kFit * 0.7, Math.min(kFit * 60, S.cam.k * f));
    S.cam.k = k;
    S.cam.x = wx - (mx - W / 2) / k;
    S.cam.y = wy - (my - H / 2) / (k * cosPitch);
    dirty();
  }
  const zoomBtn = (f) =>
    flyTo({ x: S.cam.x, y: S.cam.y, k: Math.max(kFit * 0.7, Math.min(kFit * 60, S.cam.k * f)) }, 420);
  $('#zin').onclick = () => (globeOn() ? VigiaGlobe.zoom(2) : zoomBtn(2));
  $('#zout').onclick = () => (globeOn() ? VigiaGlobe.zoom(0.5) : zoomBtn(0.5));
  $('#zfit').onclick = () => (globeOn() ? VigiaGlobe.home() : view === 'fires' ? fitPortugal() : fitView());

  // hit testing
  function visObs() {
    return S.layers.obs ? obs.filter((o) => o.h <= S.t && o.h > S.t - 24) : [];
  }
  function hit(mx, my, wx, wy) {
    let best = null,
      bd = 81;
    for (const o of S.filter && S.filter !== 'obs' ? [] : visObs()) {
      const [sx, sy] = w2s(o.x, o.y),
        d = (sx - mx) ** 2 + (sy - my) ** 2;
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    if (best) return { kind: 'obs', id: best.id, o: best, title: best.title };
    if (!S.layers.warn || S.filter === 'obs') return null;
    for (const w of warnings) {
      if (!wActive(w) || (S.filter && S.filter !== w.level)) continue;
      if (
        w.kind === 'region'
          ? hx.isPointInPath(w.path, wx, wy)
          : ((hx.lineWidth = Math.max(4.2, 12 / S.cam.k)), hx.isPointInStroke(w.path, wx, wy))
      )
        return { kind: 'warn', id: w.id, w, title: w.hazard + ', ' + w.name };
    }
    return null;
  }
  const wActive = (w) => w.from <= S.t && w.until > S.t;
  const tip = $('#tip');
  function showTip(h, x, y) {
    let a, b;
    if (h.kind === 'obs') {
      const o = h.o;
      a = o.title + (o.mag ? ' M' + o.mag : '');
      b = (o.place ? 'Near ' + o.place + ', ' : '') + fmtRel(Math.min(0, o.h - S.t));
    } else {
      const w = h.w;
      a = w.hazard + ', ' + w.name + (w.sea ? ' (sea)' : '');
      b =
        LV[w.level].name +
        ', ' +
        LV[w.level].m +
        '. Until ' +
        dayLabel(w.until) +
        fmtT(hAt(w.until)) +
        ' UTC';
    }
    tip.innerHTML = '<b>' + esc(a) + '</b><span>' + esc(b) + '</span>';
    const tw = tip.offsetWidth;
    tip.style.left = Math.min(W - tw - 8, x + 14) + 'px';
    tip.style.top = y + 14 + 'px';
    tip.classList.add('on');
  }
  function hideTip() {
    tip.classList.remove('on');
  }

  // render
  let watchPulse = null;
  let lastT = performance.now(),
    ripples = [],
    selAnim = 0;
  function frame(now) {
    if ((mapEl.dataset.globe === 'on' && !tour && globeOn()) || $('#lab')?.open) { rafOn = false; return; }
    if (wxEase) {
      const t = RM.matches || view !== 'weather' ? 1 : bound((now - wxEase.at) / 400, 0, 1);
      wxGain = wxEase.start + (wxTarget - wxEase.start) * ease(t);
      BD = true;
      if (t === 1) wxEase = null;
    }
    if (pitchMotion) {
      const u = Math.max(0, Math.min(1, (now - pitchMotion.at) / 550));
      applyPitch(pitchMotion.from + (pitchMotion.to - pitchMotion.from) * ease(u));
      if (u === 1 || RM.matches) {
        applyPitch(pitchMotion.to);
        pitchMotion = null;
      }
    }
    if (watchPulse) {
      topDirty = true;
      if (RM.matches || now - watchPulse.at >= 640 || view !== 'monitor') watchPulse = null;
    }
    const dt = Math.min(64, now - lastT);
    lastT = now;
    if (S.boot < 1) {
      topDirty = true;
      S.boot = Math.min(1, (now - S.bootT) / 850);
      dirty();
    }
    observeFrame(now);
    if (fly && !tour?.paused) cameraFrame(now);
    if (inert) {
      S.cam.x -= inert.vx / S.cam.k;
      S.cam.y -= inert.vy / (S.cam.k * cosPitch);
      inert.vx *= 0.92;
      inert.vy *= 0.92;
      dirty();
      if (Math.hypot(inert.vx, inert.vy) < 0.1) inert = null;
    }
    if (S.playing) {
      S.t = Math.min(0, S.t + (dt / 1000) * 2);
      setTimeUI();
      if (S.t >= 0) {
        S.playing = false;
        S.live = true;
        playIcon();
        setTimeUI();
      }
    }

    const moving = !!(fly || inert || drag || now - lastWheel < 160);
    if (soft && surfaceRatio > 1) {
      if (moving && dpr !== 1 && !(view === 'monitor' && (drag || inert) && !fly && S.boot === 1 && W * H < 3000000)) setRes(1);
      else if (!moving && dpr !== surfaceRatio) {
        if (!settleT) settleT = now;
        if (now - settleT > 140) {
          settleT = 0;
          setRes(surfaceRatio);
        }
      } else settleT = 0;
    }
    // Stagger the two uploads on return to a still frame. A CSS-sized
    // overlay stays aligned with the map until the sharper one is ready.
    const refineOverlay=soft && !moving && dpr===surfaceRatio && ct.width!==Math.round(W*dpr);
    if(refineOverlay && !BD){
      ct.width=Math.round(W*dpr);
      ct.height=Math.round(H*dpr);
      topDirty=true;
    }
    const busy =
      S.boot < 1 ||
      (fly && !tour?.paused) ||
      (tour && !tour.paused) ||
      inert ||
      S.playing ||
      // Pointer moves wake the renderer directly. Resting a finger on
      // the map should not keep the whole frame loop running.
      now - selAnim < 850 ||
      (soft && (dpr !== surfaceRatio || refineOverlay));
    // A flight repaints every frame. On a software renderer composite its
    // reticle with the map so the driver uploads only one full-size surface.
    // The final camera tick always paints a clean base and a separate overlay.
    const mergeReticle = BD && !useFlightBuffer() && soft && view === 'monitor' && fly && S.sel &&
      !drag && !inert && !S.playing && S.boot === 1;
    if (BD) {
      BD = false;
      drawBase();
      if (cinemaView()) topDirty = true;
      const ck =
        pitch +
        ',' +
        S.cam.x +
        ',' +
        S.cam.y +
        ',' +
        S.cam.k +
        ',' +
        S.boot +
        ',' +
        S.layers.lights +
        ',' +
        W +
        ',' +
        H;
      if (ck !== glKey) {
        glKey = ck;
        drawGL();
        for (const r of ripples) placeRip(r);
      }
      updScale();
    }
    if (topDirty || S.boot < 1 || (S.sel && now - selAnim < 850)) {
      if (mergeReticle) {
        if (!overlayEmpty) {
          xt.setTransform(1,0,0,1,0,0);
          xt.clearRect(0,0,ct.width,ct.height);
          overlayEmpty = true;
        }
        xb.save();
        xb.setTransform(dpr,0,0,dpr,0,0);
        xb.globalAlpha=1;
        xb.setLineDash([]);
        xb.textBaseline = 'alphabetic';
        paintReticle(xb, dpr, S.cam.k, now);
        xb.restore();
      } else drawTop(now);
      lastTop = now;
      topDirty = false;
    }
    if (busy || BD || pitchMotion || wxEase || watchPulse) requestAnimationFrame(frame);
    else rafOn = false;
  }
  const environmentState = () => ({
    w: W,
    h: H,
    ...S.cam,
    // Keep the vector overview visible while the globe warms up. Starting
    // the flat terrain renderer here would compete for a second GL context.
    view: globeView() && mapMode==='globe' && globeState!=='failed' && !tour ? 'globe' : view,
    cos: cosPitch,
    sin: sinPitch,
    soft,
    gliding: !!tour && !fly && !tour.paused,
    moving: !!(fly || drag || inert || pitchMotion || performance.now() - lastWheel < 160),
    projected,
    lift,
    pick: tour ? tour.current : selection,
    pins,
    bin: ghostBin || binFocus,
  });
  const earth = window.vigiaEarth({
    map: mapEl,
    read: environmentState,
    proj,
    unproj,
    dirty,
    reduced: RM,
    focus: focusRecord,
    near: nearest,
    fit: (r) => flyTo({ x: r.x, y: r.y, k: (Math.min(W, H * 0.66) * 4.644) / 125 }, 550),
  });
  // Continuous camera choreography. Travel and dolly share the map's own render loop.
  let tour = null,
    reportPitch = null,
    lifted = null,
    liftStart = 0,
    hoverPeers = new Set();
  const cinemaView = () => view === 'live' || view === 'thermal';
  const smooth = (t) => t * t * t * (10 + t * (-15 + 6 * t));
  const bound = (n, a, b) => Math.max(a, Math.min(n, b));
  const kindName = {
    quake: 'Earthquake',
    heat: 'Heat detection',
    civil: 'Fire report',
    road: 'Road notice',
    warning: 'Weather warning',
  };
  const glyph = {
    watch: '<circle cx="12" cy="12" r="8"/><path d="M10 8l6 4-6 4Z" fill="currentColor"/>',
    prev: '<path d="M6 5v14M18 5L8 12l10 7Z"/>',
    next: '<path d="M18 5v14M6 5l10 7-10 7Z"/>',
    play: '<path d="M7 4l12 8-12 8z" fill="currentColor"/>',
    pause: '<path stroke-width="4" d="M8 5v14M16 5v14"/>',
    expand: '<path d="M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6"/>',
    close: '<path d="M6 6l12 12M6 18L18 6"/>',
  };
  const icon = (n) =>
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
    glyph[n] +
    '</svg>';
  $('#world').insertAdjacentHTML(
    'beforeend',
    '<button id="observe" aria-label="Observe" title="Start autonomous observation" disabled>' +
      icon('watch') +
      'Observe</button>',
  );
  mapEl.insertAdjacentHTML(
    'beforeend',
    `<section class="float" id="director" hidden aria-label="Autonomous observation">
    <div class="obsTop"><strong>Vigia</strong><span>Observation</span><small id="obsTime"></small><button id="obsSpeed" title="Change scene duration">12 s</button><button id="obsFull" aria-label="Toggle full screen"></button><button id="obsExit">Exit</button></div>
    <div class="obsStory"><div id="obsIndex"></div><div id="obsContent" aria-live="polite"></div><div class="obsNav"><button id="obsPrev" aria-label="Previous scene"></button><button id="obsPlay" aria-label="Pause observation"></button><button id="obsNext" aria-label="Next scene"></button><button id="obsOpen">Open report</button></div></div>
    <div id="obsQueue"></div><div class="obsProgress"><i></i></div></section><div id="focusPreview" hidden></div>`,
  );
  const director = $('#director');
  for (const [id, n] of Object.entries({
    obsFull: 'expand',
    obsPrev: 'prev',
    obsPlay: 'pause',
    obsNext: 'next',
  }))
    $('#' + id).innerHTML = icon(n);
  function cameraShot(target, degrees, ms) {
    const from = pitch;
    flyTo(target, ms);
    setPitch(degrees, false);
    if (!fly) return;
    const goal = pitch;
    applyPitch(from);
    fly.path = {
      from,
      goal,
      elapsed: 0,
      last: 0,
      arc: Math.min(14, Math.hypot(target.x - S.cam.x, target.y - S.cam.y) / 25),
    };
  }
  function focusFlight(r) {
    reportPitch ??= pitch;
    const scale = bound(Math.min(W, H * 1.35) / 88, 4, 13);
    const k = Math.max(scale, Math.min(S.cam.k, 18));
    cameraShot(
      { x: r.x, y: r.y, k },
      pitch || 30,
      bound(790 + Math.hypot(S.cam.x - r.x, S.cam.y - r.y) * 0.65, 830, 1480),
    );
  }
  function returnFlight(ms) {
    if (archiveHome) {
      if (reportPitch !== null && cinemaView()) cameraShot(archiveHome, reportPitch, 950);
      else flyTo(archiveHome, ms);
    }
    reportPitch = null;
  }
  function cameraFrame(now) {
    const path = fly.path;
    let u = bound((now - fly.t0) / fly.dur, 0, 1);
    if (path) {
      path.elapsed += path.last ? bound(now - path.last, 0, 100) : 0;
      path.last = now;
      u = RM.matches ? 1 : Math.min(1, path.elapsed / fly.dur);
      const dip = Math.sin(Math.PI * u) ** 2;
      applyPitch(bound(path.from + (path.goal - path.from) * smooth(u) - path.arc * dip, 0, 60));
    }
    const [x, y, w] = fly.f(path?.elapsed != null ? u * u * (3 - 2 * u) : ease(u));
    S.cam.x = x;
    S.cam.y = y;
    S.cam.k = fly.width / w;
    if (path) S.cam.k = Math.max(Math.min(fly.initial, fly.end.k, kFit * 0.76), S.cam.k);
    if (u >= 1) {
      Object.assign(S.cam, fly.end);
      if (path) applyPitch(path.goal);
      fly = null;
    }
    dirty();
  }
  function chooseScenes() {
    const candidates = pins.filter((r) => r.point && kindName[r.kind] && Number.isFinite(Date.parse(r.when)));
    const score = (r) => {
      const age = Math.max(0, (Date.now() - Date.parse(r.when)) / hour);
      const strength =
        r.kind === 'quake'
          ? +r.fields.Magnitude / 5
          : r.kind === 'heat'
            ? Math.log1p(parseFloat(r.status) || 0) / 6
            : 1;
      return 0.55 * Math.exp(-age / 9) + 0.45 * bound(strength || 0, 0, 1.3);
    };
    const list = [],
      pool = candidates.map((r) => ({ r, score: score(r) }));
    while (list.length < 6 && pool.length) {
      let best = -Infinity,
        winner;
      for (const row of pool) {
        const km = list.length ? Math.min(...list.map((r) => distance(r, row.r))) : 2000;
        if (km < 65) continue;
        const value =
          row.score + 0.27 * Math.min(1, km / 1300) + (list.some((r) => r.kind === row.r.kind) ? 0 : 0.38);
        if (value > best) {
          best = value;
          winner = row.r;
        }
      }
      if (!winner) break;
      list.push(winner);
    }
    return list;
  }
  function sceneText(animate = true) {
    if (!tour) return;
    const r = tour.current,
      rows = tour.rows;
    const box = $('#obsContent'),
      next = rows[tour.index % rows.length];
    const local = r ? pins.filter((p) => p.id !== r.id && distance(p, r) <= 50) : [];
    const place = r && nearest(r.x, r.y);
    $('#obsIndex').textContent =
      String(tour.index + 1).padStart(2, '0') +
      ' / ' +
      String(rows.length + 1).padStart(2, '0') +
      '   ·   ' +
      (r ? kindName[r.kind] : 'European overview');
    director.style.setProperty('--signal', r?.color || '#8bcaff');
    box.innerHTML = r
      ? '<h2>' +
        esc(r.title) +
        '</h2><p><strong>' +
        esc(r.status) +
        '</strong>   ' +
        esc(r.subtitle) +
        '</p><p>' +
        esc(r.source) +
        ' · ' +
        esc(dateText(r.when)) +
        '</p><p>' +
        local.length +
        ' other mapped reports within 50 km' +
        (place && distance(place, r) < 180
          ? ' · ' + Math.round(distance(place, r)) + ' km from ' + esc(place.name)
          : '') +
        '</p>'
      : '<h2>Europe</h2><p>' +
        pins.length +
        ' mapped reports · ' +
        rows.length +
        ' selected locations</p><p>Ranked by recency, intensity and geographic spread</p>';
    $('#obsTime').textContent = $('#mode').textContent + ' · ' + fmtT(Date.now()) + ' UTC';
    $('#obsOpen').hidden = !r;
    $('#obsQueue').innerHTML =
      '<small>UP NEXT</small><b>' +
      esc(tour.index === rows.length ? 'Europe' : next.title) +
      '</b><span>' +
      esc(tour.index === rows.length ? 'Regional overview' : kindName[next.kind] + ' · ' + next.status) +
      '</span>';
    if (animate && !RM.matches)
      box.animate(
        [
          { opacity: 0.25, transform: 'translateY(12px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 540, easing: 'cubic-bezier(.2,.8,.2,1)' },
      );
  }
  function scene(index) {
    if (!tour) return;
    if (index > tour.rows.length) {
      tour.rows = chooseScenes();
      index = 0;
    }
    if (!tour.rows.length) {
      stopObservation();
      return;
    }
    if (index < 0) index = tour.rows.length;
    const r = tour.rows[index - 1],
      sign = index % 2 ? 1 : -1;
    tour.index = index;
    tour.current = r;
    tour.elapsed = 0;
    tour.hold = 0;
    tour.last = 0;
    const k = bound(Math.min(W, H * 1.4) / (r?.kind === 'heat' ? 155 : 200), 2.6, 10);
    const goal = r
      ? { x: r.x - (sign * W * 0.083) / k, y: r.y + (H * 0.045) / k, k }
      : { x: 715, y: 470, k: kFit * 1.08 };
    tour.goal = goal;
    tour.angle = r ? 32 + (index % 3) * 7 : 12;
    cameraShot(goal, tour.angle, index === 0 && tour.first ? 1350 : 2900);
    tour.first = false;
    sceneText();
    dirty();
  }
  function observeFrame(now) {
    if (!tour || tour.paused) return;
    const timeLabel = $('#mode').textContent + ' · ' + fmtT(Date.now()) + ' UTC';
    if ($('#obsTime').textContent !== timeLabel) $('#obsTime').textContent = timeLabel;
    const dt = tour.last ? bound(now - tour.last, 0, 90) : 0;
    tour.last = now;
    if (!fly) tour.elapsed += dt;
    const u = Math.min(1, tour.elapsed / tour.duration);
    $('#director .obsProgress i').style.transform = 'scaleX(' + u + ')';
    if (u >= 1) {
      scene(tour.index + 1);
      return;
    }
    if (!fly && !RM.matches && !soft) {
      tour.hold += dt;
      const a = smooth(Math.min(1, tour.hold / tour.duration));
      const goal = tour.goal;
      S.cam.k = goal.k * (1 + a * 0.16);
      S.cam.x = goal.x + ((tour.index % 2 ? 1 : -1) * a * W * 0.036) / goal.k;
      applyPitch(tour.angle + a * 4.5);
    }
  }
  function pauseObservation(p) {
    if (!tour) return;
    tour.paused = p;
    tour.last = 0;
    if (fly?.path) fly.path.last = 0;
    $('#obsPlay').innerHTML = icon(p ? 'play' : 'pause');
    $('#obsPlay').setAttribute('aria-label', p ? 'Resume observation' : 'Pause observation');
    dirty();
  }
  function startObservation() {
    if (tour) return;
    const rows = chooseScenes();
    if (!rows.length) return;
    pauseSweep();
    hideTip();
    peek = null;
    spatial(null);
    ghostBin = null;
    tour = { rows, home: { ...S.cam }, pitch, first: true, duration: 12000 };
    $('#worldMenu').hidden = true;
    $('#worldBtn').setAttribute('aria-expanded', 'false');
    $('#obsSpeed').textContent = '12 s';
    syncGlobe();
    document.body.classList.add('observing');
    director.hidden = false;
    $('#panel').inert = true;
    $('#app').firstElementChild.inert = true;
    resize();
    scene(0);
    pauseObservation(false);
    $('#obsPlay').focus({ preventScroll: true });
  }
  function stopObservation(keep = false) {
    if (!tour) return;
    const old = tour;
    tour = null;
    fly = null;
    pitchMotion = null;
    inert = null;
    if (document.fullscreenElement === mapEl) document.exitFullscreen().catch(() => {});
    syncGlobe();
    document.body.classList.remove('observing');
    director.hidden = true;
    $('#panel').inert = false;
    $('#app').firstElementChild.inert = false;
    resize();
    if (globeOn()) VigiaGlobe.show(true);
    else if (!keep) cameraShot(old.home, old.pitch, 1100);
    else setPitch(pitch, false);
    $('#observe').focus({ preventScroll: true });
    dirty();
  }
  $('#observe').onclick = startObservation;
  $('#obsExit').onclick = () => stopObservation();
  $('#obsPlay').onclick = () => pauseObservation(!tour.paused);
  function stepScene(delta) {
    scene(tour.index + delta);
    pauseObservation(false);
  }
  $('#obsNext').onclick = () => stepScene(1);
  $('#obsPrev').onclick = () => stepScene(-1);
  $('#obsSpeed').onclick = (e) => {
    const d = tour.duration === 12000 ? 18000 : tour.duration === 18000 ? 8000 : 12000;
    tour.hold *= d / tour.duration;
    tour.elapsed *= d / tour.duration;
    tour.duration = d;
    e.currentTarget.textContent = d / 1000 + ' s';
  };
  $('#obsOpen').onclick = () => {
    const r = tour.current,
      home = tour.home,
      angle = tour.pitch;
    stopObservation(true);
    if (!r) return;
    archiveHome = home;
    reportPitch = angle;
    focusRecord(r);
  };
  $('#obsFull').hidden = !document.fullscreenEnabled;
  $('#obsFull').onclick = () => {
    (document.fullscreenElement ? document.exitFullscreen() : mapEl.requestFullscreen()).catch(() =>
      toast('Full screen unavailable'),
    );
  };
  document.addEventListener(
    'keydown',
    (e) => {
      if (!tour) return;
      if (e.key === 'Escape') {
        stopObservation();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        stepScene(e.key === 'ArrowRight' ? 1 : -1);
      } else if (e.key === ' ') {
        pauseObservation(!tour.paused);
      } else if (e.key === 'Tab' || e.key === 'Enter') return;
      else {
        stopObservation(true);
        return;
      }
      e.stopImmediatePropagation();
      e.preventDefault();
    },
    true,
  );
  document.addEventListener('visibilitychange', () => {
    if (tour && document.hidden) pauseObservation(true);
  });
  for (const type of ['pointerdown', 'wheel'])
    mapEl.addEventListener(
      type,
      (e) => {
        if (tour && !director.contains(e.target)) {
          stopObservation(true);
          if (type === 'pointerdown') {
            e.stopImmediatePropagation();
            e.preventDefault();
          }
        }
      },
      { capture: true, passive: type === 'wheel' },
    );
  function spatial(r) {
    if (!cinemaView() || tour) r = null;
    if (lifted === r) return;
    const label = $('#focusPreview');
    label.hidden = true;
    document.querySelectorAll('.linkedReport').forEach((el) => el.classList.remove('linkedReport'));
    lifted = r;
    hoverPeers.clear();
    liftStart = performance.now();
    topDirty = true;
    if (r?.point) {
      const neighbors = pins.filter((t) => t !== r && t.point && distance(t, r) <= 50);
      hoverPeers = new Set(neighbors.map((t) => t.id));
      for (const row of document.querySelectorAll('#results [data-report]'))
        if (hoverPeers.has(row.dataset.report) || r.id === row.dataset.report)
          row.classList.add('linkedReport');
      label.style.setProperty('--signal', r.color);
      label.innerHTML =
        '<b>' +
        esc(r.title) +
        '</b><span>' +
        esc(r.status) +
        ' · ' +
        esc(fmtT(Date.parse(r.when))) +
        ' UTC</span><small>' +
        neighbors.length +
        ' other reports within 50 km</small>';
    }
    dirty();
  }
  function focusOverlay(x, now) {
    const r = tour?.current || lifted;
    const label = $('#focusPreview');
    if (!r || !r.point || !cinemaView()) {
      label.hidden = true;
      return;
    }
    const [a, b] = projected(r);
    const u = RM.matches || tour ? 1 : bound((now - liftStart) / 230, 0, 1);
    const dy = (tour ? 0 : 11) * (1 - (1 - u) ** 3);
    const radius = (50 / KMU) * S.cam.k;
    x.save();
    x.strokeStyle = r.color;
    x.fillStyle = r.color;
    x.lineWidth = 1.5;
    x.globalAlpha = 0.16;
    x.beginPath();
    x.ellipse(a, b + lift(r), radius, radius * cosPitch, 0, 0, Math.PI * 2);
    x.stroke();
    x.globalAlpha = 0.75;
    x.beginPath();
    x.moveTo(a, b);
    x.lineTo(a, b - dy);
    x.stroke();
    x.globalAlpha = 1;
    x.beginPath();
    x.arc(a, b - dy, 5, 0, Math.PI * 2);
    x.fill();
    brackets(x, a, b - dy, tour ? 46 : 30, r.color, 1.8);
    x.restore();
    if (!tour) {
      label.hidden = a < 0 || b < 0 || a > W || b > H;
      if (!label.hidden) {
        label.style.left = bound(a + 226 < W ? a + 22 : a - 226, 6, Math.max(6, W - 211)) + 'px';
        label.style.top = bound(b - 53, 6, Math.max(6, H - 103)) + 'px';
      }
    }
    if (u < 1) requestAnimationFrame(() => req(true));
  }

  // Reuse a large buffer for long drags. A wheel step only needs space for
  // a bounded crop, so avoid repainting the full drag margin while scaling.
  // Leave room for the inertial tail before a second full ground raster.
  const panMargin = 384;
  // A single backing store survives successive translations, including the
  // switch from a high-density still to a native-resolution flight.
  const panBuffer = document.createElement('canvas');
  let panLayer = null, panWarmup, panSurface, replayGround;
  function preparePan(k, scaling = false) {
    const pad = scaling ? Math.min(196, Math.ceil(Math.max(W, H) * .19)) : panMargin;
    const key = [
      W,
      H,
      pitch,
      S.t,
      obs.length,
      S.filter,
      S.sel?.id,
      !!litBmp,
      S.layers.lights,
      S.layers.warn,
      S.layers.grid,
      S.layers.obs,
      S.layers.names,
      S.layers.borders,
    ].join('/');
    const dx = panLayer ? (panLayer.x - S.cam.x) * k : 0;
    const dy = panLayer ? (panLayer.y - S.cam.y) * k * cosPitch : 0;
    if (scaling && panLayer?.key === key) {
      // Reproject a complete frame for small, consecutive wheel steps only.
      // Bound the resampling and refuse a crop touching the overscan edge.
      const ratio = panLayer.k/k;
      const left = panLayer.pad + W*(1-ratio)/2 - dx*ratio;
      const top = panLayer.pad + H*(1-ratio)/2 - dy*ratio;
      if (ratio>=.66 && ratio<=1.38 && left>=0 && top>=0 &&
          left+W*ratio<=W+panLayer.pad*2 && top+H*ratio<=H+panLayer.pad*2) {
        return;
      }
    }
    if (panLayer?.key !== key || panLayer.k!==k || panLayer.pad!==pad || Math.max(Math.abs(dx), Math.abs(dy)) >= pad) {
      const layer = panBuffer;
      // During rapid zoom the driver must copy a whole replacement texture.
      // Bound the temporary texture on software displays and resolve the
      // exact camera at full quality when the gesture ends.
      const width = W + 2 * pad, height = H + 2 * pad;
      const budget = scaling ? 665000 : 1050000;
      const density = Math.max(scaling ? .54 : .65, Math.min(1, Math.sqrt(budget / (width * height))));
      const pixels = Math.ceil(width * density), lines = Math.ceil(height * density);
      if (layer.width !== pixels) layer.width = pixels;
      if (layer.height !== lines) layer.height = lines;
      // Only a new raster changes the surface dimensions. A pan should
      // update a single compositor transform without touching layout.
      layer.style.width = (pixels / density) + 'px';
      layer.style.height = (lines / density) + 'px';
      const layerContext = layer.getContext('2d', { willReadFrequently: true, alpha: false });
      layerContext.globalAlpha = 1;
      layerContext.globalCompositeOperation = 'source-over';
      layerContext.setLineDash([]);
      paintGround(layerContext, k, 1, false, pad, density);
      drawObs(layerContext, k, 1, pad, density);
      panLayer = { canvas: layer, key, k, pad, density, x: S.cam.x, y: S.cam.y };
      // Resolve label collisions on the prepared surface before the first drag.
      if (S.layers.names) drawNames(layerContext, k, 1, pad, panLayer);
    }
  }
  // On high-density CPU displays reuse the overscanned texture for short
  // stretches of a flight. The overlay still follows the exact camera.
  // Never reuse a pitched, changing or partially revealed background.
  function useFlightBuffer() {
    return soft && DPR>1 && dpr===1 && view==='monitor' && fly && S.sel &&
      !pitch && !pitchMotion && !drag && !inert && !S.playing && S.boot===1 && W*H<3000000;
  }
  function drawBase() {
    const physical = earth.draw(environmentState());

    const x = xb,
      k = S.cam.k,
      b = ease(S.boot);
    // On CPU rasterizers reuse an overscanned background during translation.
    // Symbols, hit targets and labels still follow the camera each frame.
    clearTimeout(panWarmup);
    const translating = drag || inert;
    const wheelFrame = view==='monitor' && !translating && !fly && !pitchMotion &&
      !S.playing && soft && b===1 && dpr===1 && W*H<3000000 && performance.now()-lastWheel<160;
    const flightFrame = useFlightBuffer();
    const composite = flightFrame || wheelFrame || (translating && view === 'monitor' && soft && b === 1 && W * H < 3000000);
    const justSettled = !composite && !!panSurface;
    if (justSettled) {
      if (view === "monitor" && dpr > 1) { setRes(1); BD = false; }
      panSurface.remove();
      panSurface = null;
    }
    const playingStill = (S.playing || hd || S.t < 0) && view === 'monitor' && !translating && !fly &&
      !pitchMotion && !S.sel && b === 1 && soft && dpr === 1 && W * H < 3000000;
    const cacheGround = playingStill || (!justSettled && view==='monitor' && soft && dpr===1 && b===1 &&
      !translating && !fly && !pitchMotion && !S.sel && W*H<3000000 && performance.now()-lastWheel>200);
    if (!cacheGround) replayGround = null;
    const previousGround=replayGround;
    const readyForPan = !playingStill && !S.sel && !fly && !pitchMotion && !S.playing && performance.now() - lastWheel > 200;
    if (composite) {
      preparePan(k, wheelFrame || flightFrame);
      const pad = panLayer.pad;
      // Transform a complete overscanned frame between rasterizations.
      // Project the buffer origin with the same scale as the hit targets.
      const layer = panLayer.canvas;
      if (layer !== panSurface) {
        layer.style.pointerEvents = 'none';
        layer.style.willChange = 'transform';
        layer.style.transformOrigin = '0 0';
        layer.setAttribute('aria-hidden', 'true');
        cb.after(layer);
        panSurface = layer;
      }
      const scale = k / panLayer.k;
      const left = W/2 + (panLayer.x - S.cam.x)*k - (W/2 + pad)*scale;
      const top = H/2 + (panLayer.y - S.cam.y)*k*cosPitch - (H/2 + pad)*scale;
      layer.style.transform = 'translate3d(' + left + 'px,' + top + 'px,0) scale(' + scale + ')';
      return;
    } else {
      // Keep the overscan texture for the next pointer gesture. preparePan
      // validates the content, scale and remaining margin before reusing it.
      if (view !== 'monitor') panLayer = null;
      if (cacheGround) {
        // Observations change on each replay tick. Coastlines and warning
        // polygons only need rasterizing when the visible geometry changes.
        const key = [W, H, k, S.cam.x, S.cam.y, pitch, S.filter, !!litBmp,
          JSON.stringify(S.layers), ...warnings.filter(wActive).map(w => w.id)].join('/');
        if (replayGround?.key !== key) {
          const image = replayGround?.image || document.createElement('canvas');
          image.width = cb.width;
          image.height = cb.height;
          const ground = image.getContext('2d', { willReadFrequently: true });
          paintGround(ground, k, 1, false, 0);
          // The camera is stationary during playback. Resolve place labels
          // only when the geography changes and keep new reports above them.
          if (S.layers.names) drawNames(ground, k, 1);
          replayGround = {key, image};
        }
        x.setTransform(1,0,0,1,0,0);
        x.drawImage(replayGround.image,0,0);
      } else paintGround(x, k, b, physical, 0);
      // Prepare a separate bounded drag texture. Always draw the settled view at full resolution.
      if (!justSettled && view === "monitor" && soft && b === 1 && readyForPan && W * H < 3000000 && (!previousGround || previousGround!==replayGround))
        panWarmup = setTimeout(() => {
          if (view === 'monitor' && !document.hidden && !drag && !inert && !fly && S.cam.k === k)
            preparePan(k);
        }, 400);
    }
    cg.style.visibility = physical || (view==='weather' && pitch) ? 'hidden' : '';
    if (view === 'monitor') drawObs(x, k, b);
    const showField = view === 'weather' && pitch > 0;
    if (wxLayer.hidden === showField) wxLayer.hidden = !showField;
    if (showField && !wxLayer.isConnected) ct.before(wxLayer);
    if (!showField && wxLayer.isConnected) wxLayer.remove();
    if (!wxLayer.hidden) {
      if(wxText.width!==cb.width||wxText.height!==cb.height){wxText.width=cb.width;wxText.height=cb.height}
      const overlay=wxText.getContext('2d');
      overlay.clearRect(0,0,W*dpr,H*dpr);
      drawWeatherField(overlay);
      drawRecords(overlay);
    }
    else if (S.layers.names && !cacheGround) drawNames(x, k, b);
    if (view !== 'monitor' && wxLayer.hidden) drawRecords(x);
  }
  function paintGround(x, k, b, physical, pad, ratio = pad ? 1 : dpr) {
    x.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (physical) x.clearRect(0, 0, W, H);
    else {
      x.fillStyle = view==='weather' && pitch ? '#08131e' : '#050607';
      x.fillRect(0, 0, W + 2 * pad, H + 2 * pad);
    }
    x.setTransform(
      ratio * k,
      0,
      0,
      ratio * k * cosPitch,
      ratio * (pad + W / 2 - S.cam.x * k),
      ratio * (pad + H / 2 - S.cam.y * k * cosPitch),
    );
    if (S.layers.grid) {
      x.strokeStyle = 'rgba(255,255,255,.06)';
      x.lineWidth = 1 / k;
      x.stroke(grid);
    }
    const v0 = s2w(-pad, -pad), v1 = s2w(W + pad, H + pad);
    const visible = w => wActive(w) && inBounds(w,v0[0],v0[1],v1[0],v1[1],k);
    if (view === 'monitor' && S.layers.warn)
      for (const w of zones) {
        if (!visible(w)) continue;
        const L = LV[w.level],
          sel = S.sel && (S.sel.w === w || (S.sel.ws || []).includes(w)),
          dim = S.filter && S.filter !== w.level;
        x.globalAlpha = (dim ? 0.12 : sel ? 0.55 : 0.36) * b;
        x.strokeStyle = L.c;
        x.lineJoin = 'round';
        x.lineCap = 'round';
        x.lineWidth = Math.max(4.2, 9 / k);
        x.stroke(w.path);
      }
    const cs = cellsIn(pad ? k * ratio : k, v0[0], v0[1], v1[0], v1[1]);
    x.globalAlpha = b;
    x.fillStyle = physical ? '#42637745' : view==='weather' && pitch ? '#1b3042' : '#14191e';
    if (physical) {
      const land = new Path2D();
      for (const c of cs) land.addPath(c.fill);
      x.fill(land);
    } else for (const c of cs) x.fill(c.fill);
    if (view === 'monitor' && S.layers.warn)
      for (const w of warnings) {
        if (w.kind !== 'region' || !visible(w)) continue;
        const L = LV[w.level],
          dim = S.filter && S.filter !== w.level,
          sel = S.sel && (S.sel.w === w || (S.sel.ws || []).includes(w));
        x.globalAlpha = b * (dim ? 0.25 : 1);
        x.fillStyle = `rgba(${L.rgb},${sel ? 0.38 : 0.22})`;
        x.fill(w.path);
        x.strokeStyle = `rgba(${L.rgb},.95)`;
        x.lineWidth = (sel ? 1.6 : 1) / k;
        x.stroke(w.path);
      }
    x.globalAlpha = 1;
    if (S.layers.borders) {
      x.strokeStyle = 'rgba(160,170,180,.16)';
      x.lineWidth = 0.8 / k;
      x.stroke(borders);
    }
    x.strokeStyle = 'rgba(180,190,200,' + 0.32 * b + ')';
    x.lineWidth = 0.7 / k;
    for (const c of cs) x.stroke(c.coast);
    if (physical && S.layers.lights) earth.lights(x, litBmp);
    else if (soft && S.layers.lights && !(view==='weather' && pitch)) drawSoftLights(x, k, b, v0, v1, ratio);
  }
  function drawObs(x, k, b, pad = 0, scale = dpr, observations = obs) {
    if (!S.layers.obs) return;
    x.setTransform(scale, 0, 0, scale, pad * scale, pad * scale);
    const dim = S.filter && S.filter !== 'obs',
      big = k > kFit * 4 ? 3.2 : 2.6,
      qs = Math.min(1.6, Math.pow(k / kFit, 0.25)),
      A = [new Path2D(), new Path2D(), new Path2D()],
      Q = [new Path2D(), new Path2D(), new Path2D()];
    for (const o of observations) {
      if (o.h > S.t || o.h <= S.t - 24) continue;
      const sx = (o.x - S.cam.x) * k + W / 2,
        sy = (o.y - S.cam.y) * k + H / 2;
      if (sx < -20 - pad || sy < -20 - pad || sx > W + 20 + pad || sy > H + 20 + pad) continue;
      if (b < 1 && b * 3100 - ((o.h + 24) / 24) * 900 < 0) continue;
      const age = S.t - o.h,
        bi = age < 1 ? 0 : age < 8 ? 1 : 2;
      if (o.type === 'quake') {
        const r = 2 + o.mag * 1.6 * qs;
        Q[bi].moveTo(sx + r, sy);
        Q[bi].arc(sx, sy, r, 0, 6.2832);
      } else {
        A[bi].moveTo(sx + big, sy);
        A[bi].arc(sx, sy, big, 0, 6.2832);
      }
    }
    const al = [1, 0.78, 0.49];
    x.strokeStyle = '#050607';
    x.lineWidth = 1.5;
    for (let i = 0; i < 3; i++) {
      x.globalAlpha = al[i] * (dim ? 0.3 : 1);
      x.stroke(A[i]);
      x.fillStyle = '#ececec';
      x.fill(A[i]);
      x.strokeStyle = '#ececec';
      x.lineWidth = 1.2;
      x.stroke(Q[i]);
      x.strokeStyle = '#050607';
      x.lineWidth = 1.5;
    }
    x.globalAlpha = 1;
  }
  async function buildLitBmp() {
    const s = 1.25,
      c = document.createElement('canvas');
    c.width = 1600 * s;
    c.height = 1000 * s;
    const x = c.getContext('2d');
    x.globalCompositeOperation = 'lighter';
    x.fillStyle = 'rgb(219,232,247)';
    for (let i = 0; i < lights.length; i += 5) {
      x.globalAlpha = lights[i + 3] * 0.42;
      const z = Math.max(1, lights[i + 2] * 1.15);
      x.fillRect(lights[i] * s - z / 2, lights[i + 1] * s - z / 2, z, z);
      if (i % 50000 === 0) await idle();
    }
    litBmp = c;
    dirty();
  }
  function drawSoftLights(x, k, b, v0, v1, ratio) {
    const lb = Math.max(0, Math.min(1, (S.boot - 0.25) / 0.6));
    if (!lb) return;
    x.save();
    x.globalCompositeOperation = 'lighter';
    if (k <= 2.8 || fly || drag || inert || performance.now() - lastWheel < 180) {
      if (litBmp) {
        x.globalAlpha = lb * Math.min(1, 0.6 + k * 0.2);
        x.drawImage(litBmp, 0, 0, 1600, 1000);
      }
      x.restore();
      return;
    }
    x.setTransform(ratio, 0, 0, ratio, 0, 0);
    const vis = [];
    for (let i = 0; i < lights.length; i += 5) {
      const lx = lights[i],
        ly = lights[i + 1];
      if (lx > v0[0] && lx < v1[0] && ly > v0[1] && ly < v1[1]) vis.push(i);
    }
    const st = Math.max(1, Math.ceil(vis.length / 9000)),
      fa = Math.min(0.42, 0.12 + k * 0.05) * lb * Math.min(2, st ** 0.5),
      B = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
    for (let n = 0; n < vis.length; n += st) {
      const i = vis[n],
        z = Math.max(0.6, Math.min(1.6, lights[i + 2] * Math.pow(k, 0.3) * 0.7)),
        px = (lights[i] - S.cam.x) * k + W / 2,
        py = (lights[i + 1] - S.cam.y) * k * cosPitch + H / 2;
      B[Math.min(3, Math.floor(lights[i + 3] * 4))].moveTo(px + z, py);
      B[Math.min(3, Math.floor(lights[i + 3] * 4))].arc(px, py, z, 0, 6.2832);
    }
    x.fillStyle = 'rgb(219,232,247)';
    B.forEach((p, j) => {
      x.globalAlpha = Math.min(1, ((fa * (j + 1)) / 4) * 1.6);
      x.fill(p);
    });
    x.restore();
  }
  function drawGL() {
    if (!gl) return;
    gl.viewport(0, 0, cg.width, cg.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!S.layers.lights) return;
    gl.uniform3f(gl.getUniformLocation(glP, 'cam'), S.cam.x, S.cam.y, S.cam.k);
    gl.uniform2f(gl.getUniformLocation(glP, 'res'), W, H);
    gl.uniform1f(gl.getUniformLocation(glP, 'dpr'), dpr);
    gl.uniform1f(gl.getUniformLocation(glP, 'on'), Math.max(0, (S.boot - 0.25) / 0.75) * 1.15);
    gl.uniform1f(gl.getUniformLocation(glP, 'vis'), 1);
    gl.uniform1f(gl.getUniformLocation(glP, 'ground'), cosPitch);
    gl.drawArrays(gl.POINTS, 0, glN);
  }
  function brackets(x, cx, cy, s, col, lw = 1.5) {
    const l = Math.max(6, s * 0.32);
    x.strokeStyle = col;
    x.lineWidth = lw;
    x.beginPath();
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      const px = cx + (sx * s) / 2,
        py = cy + (sy * s) / 2;
      x.moveTo(px, py - sy * l);
      x.lineTo(px, py);
      x.lineTo(px - sx * l, py);
    }
    x.stroke();
  }
  let overlayEmpty = true;
  function drawTop(now) {
    // An empty overlay already shows the base. Re-clearing it forces a full
    // transparent texture upload on some CPU compositors.
    const empty = view === 'monitor'
      ? (S.boot === 1 || RM.matches) && !S.sel && !S.watch.size && S.hover?.kind !== 'obs'
      : !((tour?.current || lifted)?.point && cinemaView());
    if (empty && view !== 'monitor') $('#focusPreview').hidden = true;
    if (empty && overlayEmpty) return;
    overlayEmpty = empty;
    const dpr = ct.width / W,
      x = xt,
      k = S.cam.k;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, W, H);
    if (view !== 'monitor') {
      focusOverlay(x, now);
      return;
    }
    const b = S.boot;
    // boot: coastline draws on
    if (b < 1 && !RM.matches) {
      x.save();
      x.setTransform(dpr * k, 0, 0, dpr * k, dpr * (W / 2 - S.cam.x * k), dpr * (H / 2 - S.cam.y * k));
      x.strokeStyle = 'rgba(220,230,240,' + 0.9 * (1 - b) + ')';
      x.lineWidth = 1.1 / k;
      x.setLineDash([2400, 2400]);
      x.lineDashOffset = 2400 * (1 - ease(Math.min(1, b * 1.6)));
      x.stroke(coastAll);
      x.restore();
    }
    paintReticle(x, dpr, k, now);
  }
  function paintReticle(x, dpr, k, now) {
    // selected region: marching outline
    if (S.sel && S.layers.warn && active(S.sel)) {
      const ws = S.sel.w ? [S.sel.w] : S.sel.ws || [];
      x.save();
      x.setTransform(dpr * k, 0, 0, dpr * k, dpr * (W / 2 - S.cam.x * k), dpr * (H / 2 - S.cam.y * k));
      x.setLineDash([4 / k, 4 / k]);
      x.lineDashOffset = 0;
      x.strokeStyle = 'rgba(255,255,255,.85)';
      x.lineWidth = 1.2 / k;
      for (const w of ws) if (w.kind === 'region' && wActive(w)) x.stroke(w.path);
      x.restore();
    }
    // watched areas
    for (const id of S.watch) {
      const t = findAny(id);
      if (!t) continue;
      const [sx, sy] = w2s(t.x, t.y),
        r = (150 / KMU) * k;
      x.setLineDash([6, 5]);
      x.lineDashOffset = 0;
      x.strokeStyle = 'rgba(77,163,255,.9)';
      x.lineWidth = 1.3;
      x.beginPath();
      x.arc(sx, sy, r, 0, 7);
      x.stroke();
      x.setLineDash([]);
      x.fillStyle = 'rgba(77,163,255,.06)';
      x.fill();
      if (watchPulse?.id === id) {
        const p = Math.min(1, Math.max(0, (now - watchPulse.at) / 640));
        x.beginPath();
        x.arc(sx, sy, r * (1 - (1 - p) ** 3), 0, Math.PI * 2);
        x.strokeStyle = 'rgba(125,215,255,' + (1 - p) + ')';
        x.lineWidth = 2;
        x.stroke();
      }
    }
    // hover
    if (S.hover && S.hover.kind === 'obs') {
      const [sx, sy] = w2s(S.hover.o.x, S.hover.o.y);
      x.strokeStyle = '#fff';
      x.lineWidth = 1.5;
      x.beginPath();
      x.arc(sx, sy, 8, 0, 7);
      x.stroke();
    }
    // selection reticle
    if (S.sel && active(S.sel)) {
      const t = S.sel,
        [sx, sy] = w2s(t.x, t.y),
        p = RM.matches ? 1 : Math.min(1, (now - selAnim) / 520),
        e = 1 - (1 - p) ** 3,
        s = 34 + (1 - e) * 90,
        col = t.level ? LV[t.level].c : '#ececec';
      x.globalAlpha = e;
      brackets(x, sx, sy, s, col, 1.6);
      if (t.isQuake) {
        [100, 250, 500].forEach((km, i) => {
          const q = RM.matches ? 1 : Math.min(1, Math.max(0, (now - selAnim - 150 * i) / 700)),
            r = (km / KMU) * k * (1 - (1 - q) ** 3);
          if (!q) return;
          x.globalAlpha = q * 0.85;
          x.setLineDash([3, 4]);
          x.strokeStyle = col;
          x.lineWidth = 1;
          x.beginPath();
          x.arc(sx, sy, r, 0, 7);
          x.stroke();
          x.setLineDash([]);
          x.fillStyle = col;
          x.font = '11px -apple-system,Segoe UI,sans-serif';
          x.fillText(km + ' km', sx + r * 0.707 + 4, sy - r * 0.707 - 4);
        });
      }
      x.globalAlpha = e;
      const lab = t.title;
      x.font = '600 13px -apple-system,Segoe UI,sans-serif';
      const tw = x.measureText(lab).width;
      const lx = Math.min(W - tw - 25, sx + s / 2 + 10),
        ly = sy - 13;
      x.fillStyle = 'rgba(22,23,24,.94)';
      rr(x, lx, ly, tw + 16, 26, 6);
      x.fill();
      x.strokeStyle = 'rgba(255,255,255,.12)';
      x.lineWidth = 1;
      x.stroke();
      x.fillStyle = '#ececec';
      x.fillText(lab, lx + 8, ly + 17);
      x.globalAlpha = 1;
    }
  }
  // software rendering at 2x: draw at 1x while moving, full res once still
  function setRes(d) {
    // Keep an empty, already sharp overlay across a pan or flight. Resizing
    // it twice allocates and uploads two full transparent images, even
    // when the moving reticle is drawn entirely on the base.
    dpr = d;
    const width=Math.round(W*d),height=Math.round(H*d);
    for(const canvas of d===1 && !overlayEmpty ? [cb,ct] : [cb]){
      if(canvas.width!==width)canvas.width=width;
      if(canvas.height!==height)canvas.height=height;
    }
    if(d===1)topDirty = true;
    BD = true;
  }
  function placeRip(r) {
    const [sx, sy] = w2s(r.x, r.y);
    r.el.style.transform = `translate(${sx}px,${sy}px)`;
  }
  function rr(x, a, b, w, h, r) {
    x.beginPath();
    x.moveTo(a + r, b);
    x.arcTo(a + w, b, a + w, b + h, r);
    x.arcTo(a + w, b + h, a, b + h, r);
    x.arcTo(a, b + h, a, b, r);
    x.arcTo(a, b, a + w, b, r);
    x.closePath();
  }
  let scaleZoom;
  function updScale() {
    if (scaleZoom === S.cam.k) return;
    scaleZoom = S.cam.k;
    const kmPx = KMU / S.cam.k,
      target = kmPx * 110,
      nice = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((n) => n >= target * 0.6) || 1000,
      px = nice / kmPx;
    const s = $('#scale');
    s.firstElementChild.style.width = px + 'px';
    setTextIfChanged(s.lastElementChild, nice + ' km');
  }

  // tiles: each is a small live map; the static map is cached per tile
  function tileStatic(h, w, hh, visibleWarnings) {
    const sig = [w,hh,DPR,...visibleWarnings.map(w=>w.id)].join('/');
    if (h.st && h.st.sig === sig) return h.st.c;
    const dpr = DPR,
      c = (h.st && h.st.c) || document.createElement('canvas');
    c.width = w * dpr;
    c.height = hh * dpr;
    const x = c.getContext('2d', {willReadFrequently:true}),
      k = 2.9 * h.tz * (w / 205);
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.fillStyle = view==='weather' && pitch ? '#08131e' : '#050607';
    x.fillRect(0, 0, w, hh);
    x.setTransform(dpr * k, 0, 0, dpr * k, dpr * (w / 2 - h.x * k), dpr * (hh * 0.42 - h.y * k));
    const x0 = h.x - w / 2 / k,
      y0 = h.y - (hh * 0.42) / k,
      x1 = x0 + w / k,
      y1 = y0 + hh / k,
      cs = cellsIn(k, x0, y0, x1, y1);
    for (const z of visibleWarnings) {
      if (!z.sea) continue;
      x.globalAlpha = 0.36;
      x.strokeStyle = LV[z.level].c;
      x.lineJoin = x.lineCap = 'round';
      x.lineWidth = Math.max(4.2, 9 / k);
      x.stroke(z.path);
    }
    x.globalAlpha = 1;
    x.fillStyle = '#14191e';
    for (const cc of cs) x.fill(cc.fill);
    for (const w2 of visibleWarnings) {
      if (w2.kind !== 'region') continue;
      const L = LV[w2.level];
      x.fillStyle = `rgba(${L.rgb},.24)`;
      x.fill(w2.path);
      x.strokeStyle = `rgba(${L.rgb},.95)`;
      x.lineWidth = 1 / k;
      x.stroke(w2.path);
    }
    x.strokeStyle = 'rgba(180,190,200,.3)';
    x.lineWidth = 0.7 / k;
    for (const cc of cs) x.stroke(cc.coast);
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.fillStyle = 'rgb(222,232,246)';
    for (let i = 0; i < lights.length; i += 5) {
      const lx = lights[i],
        ly = lights[i + 1];
      if (lx < x0 || lx > x1 || ly < y0 || ly > y1) continue;
      x.globalAlpha = lights[i + 3] * 0.8;
      const s = Math.min(2.4, lights[i + 2] * Math.pow(k, 0.3));
      x.fillRect((lx - h.x) * k + w / 2, (ly - h.y) * k + hh * 0.42, s, s);
    }
    x.globalAlpha = 1;
    h.st = { sig, c };
    return c;
  }
  function drawTile(c, h) {
    const w = c.clientWidth,
      hh = c.clientHeight;
    if (!w) return;
    const dpr = DPR;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(hh * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(hh * dpr);
      c.previewKey=null;
    }
    const k=2.9*h.tz*(w/205);
    // Repaint a preview only when its own observation set or terrain changes.
    const nearby=obs.filter(o=>inWindow(o) && Math.abs(o.x-h.x)<=w/2/k && Math.abs(o.y-h.y)<=hh/k);
    const visibleWarnings=warnings.filter(warn=>wActive(warn) &&
      inBounds(warn,h.x-w*.5/k,h.y-hh*.42/k,h.x+w*.5/k,h.y+hh*.58/k,k));
    const signature=[h.id,w,hh,dpr,visibleWarnings.map(v=>v.id).join(),nearby.map(o=>o.id).join()].join('/');
    if(c.previewKey===signature)return;
    const x=c.getContext('2d',{willReadFrequently:true}),st=tileStatic(h,w,hh,visibleWarnings);
    c.previewKey=signature;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.drawImage(st, 0, 0);
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const P = new Path2D(), Q = new Path2D();
    for (const o of nearby) {
      const sx = (o.x - h.x) * k + w / 2,
        sy = (o.y - h.y) * k + hh * 0.42;
      if (o.type === 'quake') {
        const r = 1.2 + o.mag * 0.6;
        Q.moveTo(sx + r, sy);
        Q.arc(sx, sy, r, 0, 6.2832);
      } else {
        P.moveTo(sx + 2, sy);
        P.arc(sx, sy, 2, 0, 6.2832);
      }
    }
    x.fillStyle = '#ececec';
    x.fill(P);
    x.strokeStyle = '#ececec';
    x.lineWidth = 1;
    x.stroke(Q);
    brackets(x, w / 2, hh * 0.42, 26, h.level ? LV[h.level].c : '#ececec', 1.5);
    c.parentElement.classList.remove('pending');
  }
  // UI
  const tilesEl = $('#grid'),
    groupsEl = $('#groups');
  function buildUI() {
    // levels card
    $('#levels').innerHTML = [
      ['r', 'Red'],
      ['o', 'Orange'],
      ['y', 'Yellow'],
      ['obs', 'Observed'],
    ]
      .map(
        ([k, n]) =>
          `<button data-f="${k}" aria-pressed="false"><span class="lb"><span class="sw" style="background:${k === 'obs' ? '#ececec' : LV[k].c};${k === 'obs' ? 'border-radius:50%' : ''}"></span>${n}</span><span class="n" data-n="${k}">0</span><span class="u">${k === 'obs' ? 'in 24 h' : 'areas'}</span></button>`,
      )
      .join('');
    $('#levels').onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const f = b.dataset.f;
      S.filter = S.filter === f ? null : f;
      document
        .querySelectorAll('#levels button')
        .forEach((x) => x.setAttribute('aria-pressed', x.dataset.f === S.filter));
      if (S.sel) select(null);
      dirty();
      renderGroups();
      drawTiles();
      $('#ov').scrollTop = 0;
    };
    // tiles
    tilesEl.innerHTML = hotspots
      .map(
        (h) =>
          `<button class="tile pending" data-h="${h.id}" aria-label="${esc(h.title)}"><canvas></canvas><span class="tt"><i>${h.n}</i>${esc(h.hazard)}</span><span class="tb"><b>${esc(h.place)}</b><span data-when>${esc(hsWhen(h))}</span></span></button>`,
      )
      .join('');
    tilesEl.onclick = (e) => {
      const t = e.target.closest('.tile');
      if (t)
        select(
          hotspots.find((h) => h.id === t.dataset.h),
          true,
        );
    };
    renderGroups();
    drawTiles();
    // layers
    const LY = [
      ['names', 'Place names'],
      ['lights', 'Night lights'],
      ['warn', 'Warning areas'],
      ['obs', 'Observations'],
      ['borders', 'Borders'],
      ['grid', 'Graticule'],
    ];
    $('#layers').innerHTML = LY.map(
      ([k, n]) =>
        `<button class="tg" role="menuitemcheckbox" data-l="${k}" aria-checked="${S.layers[k]}"><span>${n}</span><span class="sw2"></span></button>`,
    ).join('');
    const exploreHere = document.createElement('button');
    exploreHere.id = 'terrainHere';
    exploreHere.textContent = 'Explore terrain here ↗';
    exploreHere.className = 'link';
    exploreHere.setAttribute('role', 'menuitem');
    exploreHere.onclick = () => {
      $('#layers').classList.remove('open');
      $('#layBtn').setAttribute('aria-expanded', 'false');
      lab.open('terrain', false, true);
    };
    $('#layers').append(exploreHere);
    $('#layers').onclick = (e) => {
      const b = e.target.closest('.tg');
      if (!b) return;
      const k = b.dataset.l;
      S.layers[k] = !S.layers[k];
      b.setAttribute('aria-checked', S.layers[k]);
      dirty();
    };
    $('#layBtn').onclick = () => {
      const o = $('#layers').classList.toggle('open');
      $('#layBtn').setAttribute('aria-expanded', o);
    };
    // timeline
    $('#hist .ticks').innerHTML = [-24, -18, -12, -6, 0]
      .map((h) => `<span>${h ? fmtT(hAt(h)) : 'Now'}</span>`)
      .join('');
    buildHist();
    setTimeUI();
  }
  function buildHist() {
    const bins = new Array(48).fill(0);
    for (const o of obs) {
      const i = Math.min(47, Math.floor((o.h + 24) * 2));
      if (i >= 0 && i < 48) bins[i]++;
    }
    const m = Math.max(...bins);
    const bars = $('#hist .bars');
    if (bars.children.length !== bins.length) bars.innerHTML = '<i></i>'.repeat(bins.length);
    bins.forEach((v, i) => {
      const height = Math.max(4, (v / (m || 1)) * 100).toFixed(3) + '%';
      const bar = bars.children[i];
      if (bar.dataset.height !== height) {
        bar.style.height = height;
        bar.dataset.height = height;
      }
    });
  }
  function renderGroups() {
    const act = warnings.filter(wActive),
      cur = S.sel && S.sel.w;
    const g = ['r', 'o', 'y']
      .filter((k) => !S.filter || S.filter === k)
      .map((l) => ({ l, rows: act.filter((w) => w.level === l) }))
      .filter((x) => x.rows.length);
    const sig = act.map((w) => w.id).join() + S.filter;
    if (groupsEl.dataset.sig !== sig) {
      groupsEl.dataset.sig = sig;
      groupsEl.innerHTML =
        g
          .map(({ l, rows }) => {
            const open = !groupsEl.dataset['shut' + l];
            return `<button class="gh" data-g="${l}" aria-expanded="${open}"><span class="sw" style="background:${LV[l].c}"></span><b>${LV[l].name}</b><span class="m">${LV[l].m}</span><span class="c">${rows.length}</span><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#9a9a9a" stroke-width="2" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button><div class="rows${open ? '' : ' shut'}"><div>${rows.map((w) => `<button class="row${S.filter && S.filter !== 'obs' && S.filter !== l ? ' dim' : ''}" data-w="${w.id}" aria-current="${cur === w}"><span class="p"><span>${esc(w.name)}${w.sea ? ' (sea)' : ''}, ${esc(w.country)}</span><small>${esc(w.hazard)}</small></span><span class="u">until ${dayLabel(w.until)}${fmtT(hAt(w.until))}</span></button>`).join('')}</div></div>`;
          })
          .join('') ||
        (S.filter === 'obs'
          ? '<div class="foot">Showing reports only. Choose a point or search for a report.</div>'
          : '<div class="foot">No matching warnings at this time.</div>');
    }
    const nO = act.filter((w) => w.level === 'o').length,
      nY = act.filter((w) => w.level === 'y').length,
      nR = act.filter((w) => w.level === 'r').length,
      nObs = obs.filter((o) => o.h <= S.t && o.h > S.t - 24).length;
    countTo('r', nR);
    countTo('o', nO);
    countTo('y', nY);
    countTo('obs', nObs);
    syncQueue();
  }
  groupsEl.onclick = (e) => {
    const h = e.target.closest('.gh');
    if (h) {
      const l = h.dataset.g,
        k = 'shut' + l;
      groupsEl.dataset[k] ? delete groupsEl.dataset[k] : (groupsEl.dataset[k] = '1');
      const open = !groupsEl.dataset[k];
      h.setAttribute('aria-expanded', open);
      h.nextElementSibling.classList.toggle('shut', !open);
      return;
    }
    const r = e.target.closest('.row');
    if (r) {
      const w = warnings.find((x) => x.id === r.dataset.w);
      select({ kind: 'warn', w, id: w.id }, true);
    }
  };
  function countTo(k, v) {
    const el = document.querySelector('[data-n="' + k + '"]');
    if (el) setTextIfChanged(el, v.toLocaleString('en-GB'));
  }
  let tq = []; // draw one tile per frame so no single task gets long
  function drawTiles() {
    const fresh = !tq.length;
    tq = [...document.querySelectorAll('.tile:not([hidden])')];
    if (fresh && tq.length) {
      // Keep miniature uploads out of the arrival frame.
      if (ripples.length && !S.playing) requestAnimationFrame(() => requestAnimationFrame(tileStep));
      else requestAnimationFrame(tileStep);
    }
  }
  function tileStep() {
    const t = tq.shift();
    if (!t) return;
    const h = hotspots.find((x) => x.id === t.dataset.h);
    if (h && !t.hidden) {
      drawTile(t.querySelector('canvas'), h);
      setTextIfChanged(t.querySelector('[data-when]'),hsWhen(h));
    }
    if (tq.length) requestAnimationFrame(tileStep);
  }
  function bootUI() {
    const ts = [...document.querySelectorAll('.tile')];
    if (RM.matches) {
      tilesEl.classList.remove('boot');
      return;
    }
    ts.forEach((t, i) => {
      t.style.transitionDelay = 120 + i * 40 + 'ms';
    });
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        tilesEl.classList.remove('boot');
        setTimeout(() => ts.forEach((t) => (t.style.transitionDelay = '')), 2000);
      }),
    );
    groupsEl.classList.add('stag');
    setTimeout(() => groupsEl.classList.remove('stag'), 1200);
  }

  // selection and detail
  function findAny(id) {
    return (
      hotspots.find((h) => h.id === id) || warnings.find((w) => w.id === id) || obs.find((o) => o.id === id)
    );
  }
  function normSel(t) {
    if (t.n) return { ...t, ref: t, id: t.id, isQuake: t.kind === 'obs' || t.type === 'quake' };
    if (t.kind === 'warn') {
      const w = t.w;
      return {
        kind: 'warn',
        id: w.id,
        w,
        x: w.x,
        y: w.y,
        level: w.level,
        title: w.hazard + ', ' + w.name,
        zoom: w.kind === 'zone' ? 6 : 9,
      };
    }
    const o = t.o;
    return {
      kind: 'obs',
      id: o.id,
      o,
      x: o.x,
      y: o.y,
      title: o.title + (o.mag ? ' M' + o.mag : '') + (o.place ? ', ' + o.place : ''),
      isQuake: o.type === 'quake',
      zoom: 9,
    };
  }
  function select(t, shouldFly) {
    if (!t) {
      fly = null;
      S.sel = null;
      topDirty = true;
      dirty();
      showOverview();
      $('#dt').inert = true;
      $('#ov').inert = false;
      if (home) {
        flyTo(home, 540);
        home = null;
      }
      if (origin?.isConnected && !origin.hidden) origin.focus({ preventScroll: true });
      else mapEl.focus();
      origin = null;
      return;
    }
    if (S.filter && (t.level || t.w?.level || 'obs') !== S.filter) {
      S.filter = null;
      document.querySelectorAll('[data-f]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      renderGroups();
      drawTiles();
    }
    if (!S.sel) {
      home = { ...S.cam };
      origin = document.activeElement;
    }
    hideTip();
    S.hover = null;
    $('#ov').inert = true;
    $('#dt').inert = false;
    const s = normSel(t);
    S.sel = s;
    topDirty = true;
    selAnim = performance.now();
    dirty();
    document
      .querySelectorAll('.tile')
      .forEach((el) => el.setAttribute('aria-current', el.dataset.h === s.id));
    if (shouldFly) flyTo({ x: s.x, y: s.y, k: kFit * (s.zoom || 6) });
    showDetail(s);
    // Avoid a synchronous layout of the new panel during the pointer event.
    requestAnimationFrame(() => {
      if (S.sel === s) $('#back')?.focus({ preventScroll: true });
    });
  }
  function showOverview() {
    $('#ov').classList.remove('away');
    $('#dt').classList.remove('in');
    document.querySelectorAll('.tile').forEach((el) => el.setAttribute('aria-current', false));
  }
  function bearing(dx, dy) {
    const a = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
    return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(a / 45) % 8];
  }
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) * KMU;
  const pos = (lon, lat) =>
    Math.abs(lat).toFixed(2) +
    '° ' +
    (lat < 0 ? 'S' : 'N') +
    ' · ' +
    Math.abs(lon).toFixed(2) +
    '° ' +
    (lon < 0 ? 'W' : 'E');
  function evidence(s) {
    const ws = (s.ws || (s.w ? [s.w] : [])).filter(wActive);
    const nearby = obs
      .filter((o) => inWindow(o) && o !== s.o && distance(o, s) <= 250)
      .sort((a, b) => b.h - a.h);
    const rows = s.kind === 'cluster' ? clusterObs(s).sort((a, b) => b.h - a.h) : nearby;
    const type = s.o?.type || s.type,
      source = ws.length ? 'Weather warnings' : TYPES[type] || 'Weather warnings';
    const level = ws.length
      ? ws.slice().sort((a, b) => 'roy'.indexOf(a.level) - 'roy'.indexOf(b.level))[0].level
      : null;
    const at = s.o?.h ?? (ws.length ? Math.min(...ws.map((w) => w.from)) : rows[0]?.h);
    const until = ws.length ? Math.min(...ws.map((w) => w.until)) : null;
    const coords = pos(...unproj(s.x, s.y));
    const summary = ws.length
      ? ws.map((w) => w.name).join(' · ')
      : s.o
        ? coords
        : rows.length + ' reports within ' + s.r + ' km';
    return { ws, nearby, rows, source, level, at, until, coords, summary };
  }
  function showDetail(s, update = false) {
    const box = $('#dtin'),
      old = update ? $('#dt').scrollTop : 0,
      focus = box.contains(document.activeElement) ? document.activeElement.id : '';
    const { ws, nearby, rows, source, level, at, until, coords, summary } = evidence(s);
    const valid = active(s),
      lv = LV[level],
      watch = S.watch.has(s.id),
      added = S.cases.includes(s.id);
    const isPT = s.id === 'h2';
    const floods = nearby.filter((o) => o.type === 'flood');
    const list = isPT ? [...floods, ...rows.filter((o) => o.type !== 'flood')] : rows;
    let h = '<button id="back" class="back">Needs attention</button>';
    h +=
      '<div class="titleblock"><div class="lvl">' +
      (valid
        ? lv
          ? '<i class="sw" style="background:' + lv.c + '"></i>' + lv.name + ' · ' + lv.m
          : s.o
            ? 'Observation'
            : 'Report cluster'
        : 'Outside this time window') +
      ' <small>SIMULATED</small></div><h1>' +
      esc(s.title) +
      '</h1><div class="sub">' +
      esc(valid ? summary : stamp(S.t)) +
      '</div></div>';
    if (!valid) {
      h +=
        '<p>No matching evidence at the selected time. Return to the latest scenario state to inspect this event.</p><button class="btn pri" id="latest">Go to latest</button>';
    } else {
      if (ws.length) {
        const pc = Math.min(100, Math.max(0, ((S.t - at) / (until - at)) * 100));
        h +=
          '<div class="vb"><div class="pair"><b>In force</b><span>' +
          Math.ceil((until - S.t) * 60) +
          ' min to next expiry</span></div><div class="bar"><div class="fill" style="width:' +
          pc +
          '%;background:' +
          lv.c +
          '"></div><div class="now" style="left:' +
          pc +
          '%"></div></div><div class="lab"><span>' +
          fmtT(hAt(at)) +
          '</span><span>' +
          fmtT(hAt(S.t)) +
          ' UTC</span><span>' +
          dayLabel(until) +
          fmtT(hAt(until)) +
          '</span></div></div>';
      }
      const stat = isPT
        ? floods.length + ' high river reports within 250 km'
        : nearby.length + ' other reports within 250 km';
      h +=
        '<div class="assessment"><b>' +
        stat +
        '</b><p>' +
        (isPT
          ? 'River levels and rainfall overlap in time. Flood extent and road access remain unverified.'
          : s.type === 'quake' || s.o?.type === 'quake'
            ? 'Magnitude estimates are preliminary. No damage assessment is available.'
            : 'Nearby reports provide context. A shared cause has not been established.') +
        '</p></div>';
      h +=
        '<div class="acts"><button class="btn pri" id="addCase">' +
        (added ? 'Open case' : 'Add to case') +
        '</button><button class="btn" id="watchBtn" aria-pressed="' +
        watch +
        '">' +
        (watch ? 'Watching · 150 km' : 'Watch area') +
        '</button></div>';
      const fields = [
        ['Channel', source],
        ['Location', coords],
        [ws.length ? 'First valid' : s.o ? 'Observed' : 'Latest', stamp(at)],
      ];
      if (s.o?.mag) fields.push(['Magnitude', 'M' + s.o.mag], ['Depth', s.o.depth + ' km']);
      if (s.type === 'quake') fields.push(['Largest', 'M' + Math.max(...rows.map((o) => o.mag))]);
      h +=
        '<dl class="kv">' +
        fields.map(([k, v]) => '<dt>' + k + '</dt><dd>' + esc(v) + '</dd>').join('') +
        '</dl>';
      h +=
        '<div class="pair"><button class="link" id="provenance">View source details</button><button class="link" id="earlier">Review 6 h earlier</button></div>';
      h +=
        '<div><div class="sec">Nearby reports · last 24 h</div><canvas id="spark" role="img" aria-label="' +
        nearby.length +
        ' nearby reports over the last 24 hours"></canvas></div>';
      h +=
        '<div><div class="pair"><b>' +
        (isPT ? 'River reports first' : s.kind === 'cluster' ? 'Cluster evidence' : 'Recent reports') +
        '</b><small>' +
        list.length +
        ' records</small></div><div class="records">' +
        list
          .slice(0, 60)
          .map(
            (o) =>
              '<button class="near" id="row-' +
              o.id +
              '" data-o="' +
              o.id +
              '"><small>' +
              fmtT(hAt(o.h)) +
              '</small><span>' +
              esc(o.title) +
              (o.mag ? ' M' + o.mag : '') +
              '<small>' +
              esc(o.place || o.country) +
              '</small></span><small>' +
              Math.round(distance(s, o)) +
              ' km ' +
              bearing(o.x - s.x, o.y - s.y) +
              '</small></button>',
          )
          .join('') +
        (!list.length
          ? '<p>No reports in this window.</p>'
          : list.length > 60
            ? '<small>Showing the latest 60 records</small>'
            : '') +
        '</div></div>';
    }
    box.innerHTML = h;
    $('#ov').classList.add('away');
    $('#dt').classList.add('in');
    $('#back').onclick = () => select(null);
    if (valid) {
      $('#watchBtn').onclick = () => {
        toggleWatch(s.id);
        showDetail(s, true);
      };
      $('#addCase').onclick = () => (added ? openDesk('cases') : capture(s));
      $('#earlier').onclick = () => goTime(S.t - 6);
      $('#provenance').onclick = () => openDesk('sources');
      box.querySelectorAll('[data-o]').forEach((b) => (b.onclick = () => openRecord(b.dataset.o)));
      requestAnimationFrame(() => {
        if (S.sel === s) drawSpark(nearby);
      });
    } else $('#latest').onclick = () => goTime(0);
    if (update) $('#dt').scrollTop = old;
    else requestAnimationFrame(() => {
      if (S.sel === s) $('#dt').scrollTop = 0;
    });
    if (focus) (document.getElementById(focus) || $('#back')).focus({ preventScroll: true });
  }
  function openRecord(id) {
    const t = findAny(id);
    if (!t) return;
    select(t.n ? t : t.path ? { kind: 'warn', w: t, id } : { kind: 'obs', o: t, id }, true);
  }
  function drawSpark(list) {
    const c = $('#spark');
    if (!c) return;
    const w = c.clientWidth,
      h = 56;
    c.width = w * dpr;
    c.height = h * dpr;
    const x = c.getContext('2d');
    x.scale(dpr, dpr);
    const bins = new Array(24).fill(0);
    for (const o of list) {
      const i = Math.min(23, Math.floor(o.h - S.t + 24));
      if (i >= 0 && i < 24) bins[i]++;
    }
    const m = Math.max(1, ...bins),
      bw = w / 24;
    const t0 = performance.now();
    const st = (t) => {
      const p = 1;
      x.clearRect(0, 0, w, h);
      bins.forEach((v, i) => {
        const e = 1 - (1 - Math.min(1, Math.max(0, p * 1.6 - (i / 24) * 0.6))) ** 3,
          bh = Math.max(1, (v / m) * (h - 14)) * e;
        x.fillStyle = i >= 22 ? '#ececec' : '#5a5d62';
        x.fillRect(i * bw + 1, h - 12 - bh, bw - 2, bh);
      });
      x.fillStyle = '#9a9a9a';
      x.font = '11px -apple-system,Segoe UI,sans-serif';
      x.fillText('−24 h', 0, h - 1);
      const nt = fmtT(hAt(S.t));
      x.fillText(nt, w - x.measureText(nt).width, h - 1);
      if (p < 1) requestAnimationFrame(st);
    };
    requestAnimationFrame(st);
  }
  function updCases() {
    const b = $('#caseBadge');
    b.textContent = S.cases.length;
    b.classList.toggle('on', S.cases.length > 0);
    b.classList.remove('bump');
    void b.offsetWidth;
    b.classList.add('bump');
  }
  function toast(msg, undo) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = '<span>' + esc(msg) + '</span>' + (undo ? '<button>Undo</button>' : '');
    if (undo)
      t.querySelector('button').onclick = () => {
        undo();
        kill();
      };
    $('#toasts').prepend(t);
    const kill = () => {
      t.classList.add('out');
      setTimeout(() => t.remove(), 300);
    };
    setTimeout(kill, undo ? 5000 : 3600);
    while ($('#toasts').children.length > 3) $('#toasts').lastElementChild.remove();
  }

  // time
  const inWindow = (o) => o.h <= S.t + 1e-9 && o.h > S.t - 24;
  function active(s) {
    if (s.ws) return s.ws.some(wActive);
    if (s.w) return wActive(s.w);
    if (s.o) return inWindow(s.o);
    return clusterObs(s).length > 0;
  }
  const stamp = (h) => new Date(hAt(h)).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  function setTextIfChanged(element,value) {
    if(element.textContent!==value)element.textContent=value;
  }
  function tick() {
    setTextIfChanged($('#clock'),fmtT(hAt(S.t))+' UTC');
    setTextIfChanged($('#mode'),S.t < 0 ? 'Sim · Replay' : 'Simulation');
    setTextIfChanged($('#livebtn'),S.t < 0 ? 'Go to latest' : 'Latest');
  }
  function syncQueue() {
    const items = hotspots.filter((h) => active(h) && (!S.filter || (h.level || 'obs') === S.filter));
    setTextIfChanged($('#ovsum'), items.length +
      ' hotspots · ' +
      warnings.filter((w) => wActive(w) && (!S.filter || S.filter === w.level)).length +
      ' areas');
    for (const el of tilesEl.querySelectorAll('[data-h]')) {
      const h = hotspots.find((t) => t.id === el.dataset.h);
      const hidden = !items.includes(h);
      if (el.hidden !== hidden) el.hidden = hidden;
      const v = hsWhen(h),
        label = el.querySelector('[data-when]');
      if (label.textContent !== v) label.textContent = v;
    }
    const pt = hotspots[1],
      lead = $('#lead');
    const floods = obs.filter((o) => o.type === 'flood' && inWindow(o));
    const message = items.includes(pt)
      ? '<button id="focusPT"><span class="over">NORTHERN PORTUGAL</span><strong>Heavy rain · ' +
        pt.ws.filter(wActive).length +
        ' warning areas</strong><small>' +
        floods.length +
        ' river reports in the last 24 h</small><span class="arr">›</span></button>'
      : '';
    if (lead.dataset.v !== message) {
      lead.dataset.v = message;
      lead.innerHTML = message;
      if (message) $('#focusPT').onclick = () => select(pt, true);
    }
  }
  const timelineFormat = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  });
  function setTimeUI(repaint = true) {
    const pct = (S.t + 24) / 24;
    const key = Math.floor(S.t * 5);
    if (S.playing && key === setTimeUI.k) return;
    $('#head').style.left = pct * 100 + '%';
    setTextIfChanged($('#tlabel'),S.t === 0 ? 'Last 24 hours' : 'Replay');
    $('#tsub').textContent = ' · ' + timelineFormat.format(hAt(S.t)) + ' UTC';
    $('#livebtn').classList.toggle('on', S.t === 0 && !S.playing);
    $('#hist').setAttribute('aria-valuenow', S.t.toFixed(2));
    $('#hist').setAttribute('aria-valuetext', stamp(S.t));
    tick();
    if (key !== setTimeUI.k || !S.playing) {
      setTimeUI.k = key;
      // A time tick can move the playhead without changing any map pixels.
      // Include marker age bands as well as additions, removals and alert boundaries.
      if(S.playing && view==='monitor' && !S.sel && !S.watch.size && !S.hover){
        const marks=[];
        for(let i=0;i<obs.length;i++){
          const age=S.t-obs[i].h;
          if(age>=0 && age<24) marks.push(i*3+(age<1?0:age<8?1:2));
        }
        const scene=warnings.filter(wActive).map(w=>w.id).join()+':'+marks.join();
        if(repaint && setTimeUI.scene!==scene) dirty();
        setTimeUI.scene=scene;
      }else{
        setTimeUI.scene=null;
        if(repaint){topDirty=true;dirty()}
      }
      $('#hist')
        .querySelectorAll('i')
        .forEach((b, i) => {
          const past = i / 2 - 24 <= S.t;
          if (b.classList.contains('in') !== past) b.classList.toggle('in', past);
        });
      refreshTime();
    }
  }
  function refreshTime() {
    if (view !== 'monitor') return;
    renderGroups();
    if (S.sel) showDetail(S.sel, true);
    const sig =
      warnings
        .filter(wActive)
        .map((w) => w.id)
        .join() +
      ':' +
      obs.filter(inWindow).length;
    if (refreshTime.sig !== sig) {
      refreshTime.sig = sig;
      if (!tq.length || (!S.playing && !hd)) drawTiles();
    }
  }
  function goTime(t) {
    S.playing = false;
    S.t = Math.max(-24, Math.min(0, t));
    S.live = S.t === 0;
    playIcon();
    hideTip();
    S.hover = null;
    setTimeUI();
  }
  function advance(seconds) {
    const hours = seconds / 3600;
    now0 += seconds * 1000;
    for (const o of obs) o.h -= hours;
    for (const w of warnings) {
      w.from -= hours;
      w.until -= hours;
    }
    for (const h of hotspots) if (h.ws) h.until = Math.min(...h.ws.map((w) => w.until));
  }
  function scheduleLive() {
    setInterval(() => {
      if (
        view !== 'monitor' ||
        document.hidden ||
        S.t !== 0 ||
        S.playing ||
        desk.open ||
        pal.classList.contains('open') ||
        hd ||
        book.stream.length >= 450
      )
        return;
      // Off-screen arrivals update the list and miniature maps without uploading
      // two full-resolution unchanged canvases to the compositor.
      const before = warnings.filter(wActive).map(w=>w.id).join();
      const visible = object => {
        const [x,y]=w2s(object.x,object.y);
        return x>=-30&&y>=-30&&x<=W+30&&y<=H+30;
      };
      const changing = obs.some(v=>inWindow(v)&&visible(v)&&
        [-1,-8,-24].some(edge=>v.h>edge && v.h<=edge+8/3600));
      advance(8);
      const i = book.stream.length;
      const [type, lon, lat] = [
        ['flood', -8.51, 41.53],
        ['road', 4.42, 51.92],
        ['quake', 25.21, 35.14],
        ['marine', 25.6, 70.91],
        ['road', -8.6, 41.19],
        ['air', 2.31, 48.87],
      ][i % 6];
      const o = mkObs(
        type,
        lon + 0.09 * Math.sin(i * 37),
        lat + 0.06 * Math.cos(i * 13),
        0,
        type === 'quake' ? { mag: 2.1, depth: 8 } : {},
      );
      o.id = 'stream-' + i;
      obs.push(o);
      book.stream.push({ ...o, at: now0 });
      save();
      const match = [...S.watch].map(findAny).find((w) => w && distance(w, o) <= 150);
      if (match) {
        book.alerts.unshift({ id: o.id, title: o.title, at: stamp(0), area: match.title || match.name });
        book.alerts.length = Math.min(30, book.alerts.length);
        save();
        updateBadge();
      }
      if (!RM.matches && visible(o)) {
        const el = document.createElement('span');
        el.className = 'rip';
        el.innerHTML = '<i></i><i></i>';
        mapEl.insertBefore(el, $('#levels'));
        const rp = { x: o.x, y: o.y, el };
        ripples.push(rp);
        placeRip(rp);
        setTimeout(() => {
          el.remove();
          ripples = ripples.filter((r) => r !== rp);
        }, 2600);
      }
      $('#hist .ticks').querySelectorAll('span').forEach((el, j) => {
        const h = -24 + 6*j;
        setTextIfChanged(el, h ? fmtT(hAt(h)) : 'Now');
      });
      buildHist();
      // A single new observation normally affects only a few pixels. Preserve
      // the settled base and do a full paint for expiries or camera changes.
      const repaint = changing || before!==warnings.filter(wActive).map(w=>w.id).join() ||
        !!(drag || inert || fly || S.sel || panSurface || S.boot<1);
      if (!repaint && visible(o)) {
        xb.save();
        drawObs(xb,S.cam.k,1,0,dpr,[o]);
        xb.restore();
      }
      setTimeUI(repaint);
      toast((match ? 'Watch · ' : '') + 'New: ' + o.title + (o.place ? ' near ' + o.place : ''));
      if (i === 449) toast('Scenario complete · Replay the last 24 hours');
    }, 8000);
  }
  let labelPlaces = [];
  // Reuse glyph outlines while dragging. Keep collision checks in screen space.
  const panLabels = new Map();
  function drawNames(x, k, b, margin = 0, origin = S.cam) {
    x.save();
    const scale = margin ? origin.density : dpr;
    x.setTransform(scale, 0, 0, scale, margin * scale, margin * scale);
    x.textBaseline = 'middle';
    x.lineJoin = 'round';
    x.lineWidth = 3.5;
    x.strokeStyle = '#0b0e11';
    const zoom = k / kFit,
      small = W < 540;
    const boxes = [
      [0, 0, small ? 320 : 485, small ? 85 : 106],
      [W - 65, 0, 68, 210],
    ];
    if (S.sel) {
      const [cx, cy] = w2s(S.sel.x, S.sel.y);
      boxes.push([cx - 30, cy - 26, 260, 52]);
    }
    x.font = '500 ' + (small ? 10 : 12) + 'px Arial';
    x.fillStyle = '#bdc9d2';
    x.globalAlpha = b * 0.86;
    const threshold = zoom < 1.6 ? 1900000 : zoom < 3 ? 350000 : zoom < 6 ? 65000 : 0;
    for (const p of labelPlaces) {
      if (p.pop < threshold && !p.major) break;
      const [a, y] = w2s(p.x + S.cam.x - origin.x, p.y + S.cam.y - origin.y);
      if (a < 4-margin || a > W - 25+margin || y < 14-margin || y > H - 115+margin) continue;
      const cached = view === 'monitor' && scale <= 1 && soft;
      const key = small + '/' + p.name;
      let sprite = cached && panLabels.get(key);
      const w = sprite ? sprite.w : x.measureText(p.name).width + 14;
      if (
        a + w > W - 4 + margin ||
        boxes.some(([l, t, r, h]) => a < l + r && a + w > l && y < t + h + 11 && y > t - 11)
      )
        continue;
      boxes.push([a - 10, y - 13, w + 18, 26]);
      if (cached) {
        if (!sprite) {
          const image = document.createElement('canvas');
          image.width = Math.ceil(w);
          image.height = 24;
          const ctx = image.getContext('2d');
          for (const prop of ['font', 'textBaseline', 'lineJoin', 'lineWidth', 'strokeStyle', 'fillStyle'])
            ctx[prop] = x[prop];
          ctx.strokeText(p.name, 6, 12);
          ctx.fillText(p.name, 6, 12);
          if (panLabels.size >= 300) panLabels.delete(panLabels.keys().next().value);
          sprite = { image, w };
          panLabels.set(key, sprite);
        }
        x.drawImage(sprite.image, Math.round(a), Math.round(y)-12);
      } else {
        x.strokeText(p.name, a + 6, y);
        x.fillText(p.name, a + 6, y);
      }
      x.fillRect(a - 1, y - 1, 2.4, 2.4);
      if (boxes.length > (margin ? 90 : small ? 12 : 30)) break;
    }
    x.restore();
  }
  const hist = $('#hist');
  let hd = false;
  const scrub = (e) => {
    const r = scrub.bounds || hist.getBoundingClientRect();
    S.t = Math.max(-24, Math.min(0, ((e.clientX - r.left) / r.width) * 24 - 24));
    if (S.t > -0.15) S.t = 0;
    S.live = S.t === 0;
    S.playing = false;
    playIcon();
    // Update the model on every move, but only paint the latest pointer position.
    if (!scrub.frame) scrub.frame = requestAnimationFrame(() => {
      scrub.frame = 0;
      setTimeUI();
    });
  };
  hist.addEventListener('pointerdown', (e) => {
    hd = true;
    scrub.bounds = hist.getBoundingClientRect();
    if (e.isTrusted) hist.setPointerCapture(e.pointerId);
    scrub(e);
  });
  hist.addEventListener('pointermove', (e) => hd && scrub(e));
  function finishScrub() {
    if (!hd) return;
    hd = false;
    scrub.bounds = null;
    if (scrub.frame) {
      cancelAnimationFrame(scrub.frame);
      scrub.frame = 0;
      setTimeUI();
    }
    requestAnimationFrame(drawTiles);
  }
  hist.addEventListener('pointerup', finishScrub);
  hist.addEventListener('pointercancel', finishScrub);
  hist.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      S.playing = false;
      playIcon();
      S.t = Math.max(-24, Math.min(0, S.t + (e.key === 'ArrowLeft' ? -0.5 : 0.5)));
      S.live = S.t === 0;
      setTimeUI();
    }
  });
  function playIcon() {
    if (playIcon.state === S.playing && $('#play svg')) return;
    playIcon.state = S.playing;
    $('#play').innerHTML = S.playing
      ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>'
      : '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4l13 8-13 8z"/></svg>';
    $('#play').setAttribute('aria-label', S.playing ? 'Pause' : 'Play the last 24 hours');
  }
  function togglePlay() {
    if (S.playing) {
      S.playing = false;
    } else {
      if (S.t > -0.5) S.t = -24;
      S.playing = true;
      S.live = false;
    }
    playIcon();
    setTimeUI();
  }
  $('#play').onclick = togglePlay;
  $('#livebtn').onclick = () => {
    S.t = 0;
    S.playing = false;
    S.live = true;
    playIcon();
    setTimeUI();
  };

  // command palette
  const pal = $('#pal'),
    palin = $('#palin'),
    palres = $('#palres');
  let palItems = [],
    palI = 0;
  function openPal() {
    if (S.playing) togglePlay();
    $('#app').inert = true;
    pal.classList.add('open');
    palin.value = '';
    renderPal();
    palin.focus({ preventScroll: true });
  }
  function closePal() {
    $('#app').inert = false;
    pal.classList.remove('open');
    mapEl.focus({ preventScroll: true });
  }
  function renderPal() {
    const q = fold(palin.value.trim());
    const m = (s) => !q || fold(s).includes(q);
    const H = hotspots
      .filter((h) => active(h) && m(h.title))
      .map((h) => ({
        g: 'Hotspots',
        t: h.title,
        s: hsWhen(h),
        c: h.level ? LV[h.level].c : '#ececec',
        go: () => select(h, true),
      }));
    const Wn = warnings
      .filter((w) => wActive(w) && m(w.name + ' ' + w.hazard + ' ' + w.country))
      .map((w) => ({
        g: 'Warnings',
        t: w.hazard + ', ' + w.name + (w.sea ? ' (sea)' : ''),
        s: LV[w.level].name + ', until ' + fmtT(hAt(w.until)),
        c: LV[w.level].c,
        go: () => select({ kind: 'warn', w, id: w.id }, true),
      }));
    const O = q
      ? obs
          .filter((o) => o.h <= S.t && o.h > S.t - 24 && m(o.title + ' ' + o.place + ' ' + o.country))
          .sort((a, b) => b.h - a.h)
          .slice(0, 6)
          .map((o) => ({
            g: 'Observations',
            t: o.title + (o.mag ? ' M' + o.mag : ''),
            s: (o.place || '') + ', ' + fmtRel(o.h - S.t),
            c: '#ececec',
            go: () => select({ kind: 'obs', o, id: o.id }, true),
          }))
      : [];
    const P =
      q.length > 1
        ? places
            .filter((p) => p.pop > 150000 && p.search.includes(q))
            .sort((a, b) => b.pop - a.pop)
            .slice(0, 5)
            .map((p) => ({
              g: 'Places',
              t: p.name,
              s: p.country,
              c: null,
              go: () => {
                if (S.sel) select(null);
                flyTo({ x: p.x, y: p.y, k: kFit * 10 });
              },
            }))
        : [];
    palItems = [...H, ...Wn.slice(0, 8), ...O, ...P];
    palI = 0;
    let g = '';
    palres.innerHTML =
      palItems
        .map((it, i) => {
          const hd = it.g !== g ? ((g = it.g), `<div class="ph2">${it.g}</div>`) : '';
          return (
            hd +
            `<button class="pr" role="option" data-i="${i}" aria-selected="${i === palI}">${it.c ? `<span class="sw" style="background:${it.c}"></span>` : '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#9a9a9a" stroke-width="2"><circle cx="12" cy="10" r="3"/><path d="M12 21s-7-6-7-11a7 7 0 0114 0c0 5-7 11-7 11z"/></svg>'}<span class="p"><span>${esc(it.t)}</span><small>${esc(it.s)}</small></span><span class="k">↵</span></button>`
          );
        })
        .join('') || '<div class="ph2">No matches</div>';
  }
  function palMove(d) {
    palI = (palI + d + palItems.length) % palItems.length;
    palres.querySelectorAll('.pr').forEach((b) => b.setAttribute('aria-selected', +b.dataset.i === palI));
    palres.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }
  palin.addEventListener('input', renderPal);
  palin.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      palMove(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      palMove(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      const it = palItems[palI];
      if (it) {
        closePal();
        it.go();
      }
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      closePal();
    }
  });
  palres.onclick = (e) => {
    const b = e.target.closest('.pr');
    if (b) {
      closePal();
      palItems[+b.dataset.i].go();
    }
  };
  pal.onclick = (e) => {
    if (e.target === pal) closePal();
  };
  $('#openK').onclick = openPal;
  const desk = $('#desk'),
    storeKey = 'vigia.scenario.v2';
  const newCase = (name) => ({ name, notes: '', items: [] });
  let book = { cases: [newCase('Investigation 01')], index: 0, watch: [], alerts: [], stream: [] },
    durable = true;
  const current = () => book.cases[book.index];
  function save() {
    try {
      localStorage.setItem(storeKey, JSON.stringify(book));
    } catch {
      if (durable) toast('Storage unavailable · Export your case before closing');
      durable = false;
    }
  }
  function setup() {
    try {
      const prior = JSON.parse(localStorage.getItem(storeKey));
      if (prior?.cases?.[prior.index] && Array.isArray(prior.stream)) book = prior;
    } catch {
      durable = false;
    }
    S.watch = new Set(book.watch);
    advance(book.stream.length * 8);
    for (const o of book.stream) obs.push({ ...o, h: (o.at - now0) / 3600000 });
    for (const p of places) p.search = fold(p.name);
    const majors = new Set(
      'Lisbon|Porto|Paris|London|Oslo|Berlin|Warsaw|Madrid|Rome|Athens|Helsinki|Stockholm|Kyiv|Kiev|Bucharest|Dublin|Amsterdam|Vienna|Moscow|Istanbul|Reykjavík|Copenhagen|Lisboa'.split(
        '|',
      ),
    );
    labelPlaces = places
      .map((p) => ({ ...p, major: majors.has(p.name) }))
      .sort((a, b) => Number(b.major) - Number(a.major) || b.pop - a.pop);
    updateBadge();
    for (const v of ['live', 'cyber', 'thermal', 'weather'])
      $('#' + v).onclick = () => workspace(v);
    $('#operations').onclick = () => window.VigiaOps.open();
    window.operationContext = () => ({selection, current: current(), cyber:cyberKeys.flatMap(k=>feedStatus(k)==='Received'?feedState[k].rows:[])});
    $('#sources').onclick = () => cyberController?.ready ? cyberController.go('Sources') : openDesk('sources');
    $('#watches').onclick = () => openDesk('watches');
    $('#more').onclick = () => openDesk('menu');
    desk.addEventListener('close', () => {
      route(true);
      if (S.sel) showDetail(S.sel, true);
      if (selection) renderRecord();
    });
    desk.onclick = (e) => {
      if (e.target === desk && e.clientX < desk.getBoundingClientRect().left) desk.close();
    };
  }
  function updateBadge() {
    const previous = S.cases.length;
    S.cases = current().items.map((i) => i.id);
    updCases();
    if (S.cases.length > previous && !RM.matches)
      $('#caseBadge').animate(
        [
          { transform: 'scale(1)' },
          { transform: 'scale(1.38)', background: '#38a8ae' },
          { transform: 'scale(1)' },
        ],
        { duration: 420 },
      );
    $('#watches').textContent = 'Watches' + (S.watch.size ? ' · ' + S.watch.size : '');
  }
  function toggleWatch(id) {
    const on = !S.watch.has(id);
    if (on) {
      S.watch.add(id);
      if (!RM.matches) watchPulse = { id, at: performance.now() };
    } else S.watch.delete(id);
    book.watch = [...S.watch];
    save();
    updateBadge();
    topDirty = true;
    dirty();
    toast(on ? 'Watching within 150 km · Simulation only' : 'Watch removed');
  }
  function capture(s) {
    const c = current(),
      a = evidence(s);
    const item = {
      id: s.id,
      title: s.title,
      time: stamp(S.t),
      at: hAt(S.t),
      source: a.source,
      summary: a.summary,
      position: a.coords,
      level: LV[a.level]?.name || 'Observation',
      first: stamp(a.at),
      until: a.until !== null ? stamp(a.until) : null,
      related: a.nearby.slice(0, 5).map((o) => stamp(o.h) + ' · ' + o.title + ' · ' + o.place + ' · ' + o.id),
    };
    c.items.push(item);
    save();
    updateBadge();
    showDetail(s, true);
    toast('Added to ' + c.name, () => {
      c.items = c.items.filter((x) => x !== item);
      save();
      updateBadge();
      if (S.sel) showDetail(S.sel, true);
      if (desk.open) openDesk('cases');
    });
  }
  function report() {
    const c = current();
    return [
      'VIGIA   /   EVIDENCE BRIEF',
      c.name,
      'Generated ' + new Date().toISOString(),
      '',
      'Analyst notes',
      c.notes || 'No assessment recorded.',
      '',
      ...c.items.flatMap((i, n) => [
        n + 1 + '. ' + i.title + '   [' + i.id + ']',
        (i.view === 'fires' ? 'HISTORICAL' : liveViews.includes(i.view) ? 'SOURCE SNAPSHOT' : 'SIMULATED') +
          ' · ' +
          i.level +
          ' · ' +
          i.source,
        i.summary,
        i.position,
        'Record time ' + i.time,
        'Evidence time ' + i.first,
        ...(i.until ? ['Next expiry ' + i.until] : []),
        i.view ? 'Source details' : 'Nearby records',
        ...i.related,
        ...(c.links || [])
          .filter((v) => v.id === i.id)
          .map((v) => 'Analyst annotation · ' + v.type + ' · ' + v.label),
        '',
      ]),
      'Limitations',
      'Exercise items are synthetic. Other records are timestamped snapshots. Proximity does not establish a causal link. No independent verification.',
    ].join('\n');
  }
  function renderBrief() {
    const c = current();
    const records = c.items
      .map((item, index) => {
        const kind =
          item.view === 'fires'
            ? 'Historical alert'
            : liveViews.includes(item.view)
              ? 'Source snapshot'
              : 'Simulation';
        const details = item.related
          .concat(
            (c.links || [])
              .filter((v) => v.id === item.id)
              .map((v) => 'Analyst annotation · ' + v.type + ' · ' + v.label),
          )
          .filter(Boolean)
          .map((row) => {
            const line = esc(row);
            return (
              '<li>' +
              (/^https:\/\/(api\.ptdata\.org|api\.ipma\.pt)\//.test(row)
                ? '<a href="' + line + '" target="_blank" rel="noopener">' + line + '</a>'
                : line) +
              '</li>'
            );
          })
          .join('');
        return (
          '<section><div class="brief-meta"><span>' +
          String(index + 1).padStart(2, '0') +
          ' &nbsp; ' +
          kind +
          '</span><span>' +
          esc(item.time) +
          '</span></div><h3>' +
          esc(item.title) +
          '</h3><p>' +
          esc(item.summary) +
          '</p><dl>' +
          [
            ['Source', item.source],
            ['Status', item.level],
            ['Reference', item.id],
            ...(item.view === 'cyber' ? [] : [['Position', item.position]]),
            [item.id.startsWith('intel:') ? 'Source date' : item.view === 'cyber' ? 'Publication time' : 'Evidence time', item.first],
            ...(item.until ? [['Next expiry', item.until]] : []),
          ]
            .map(([label, value]) => '<dt>' + label + '</dt><dd>' + esc(value) + '</dd>')
            .join('') +
          '</dl>' +
          (details
            ? '<h4>' + (item.view ? 'Source details' : 'Nearby reports') + '</h4><ul>' + details + '</ul>'
            : '') +
          '</section>'
        );
      })
      .join('');
    return (
      '<article class="brief"><div class="brief-meta"><span>VIGIA &nbsp; / &nbsp; CASE BRIEF</span><span>' +
      dateText(Date.now()) +
      '</span></div><h1>' +
      esc(c.name) +
      '</h1><p>' +
      c.items.length +
      ' saved records · All times UTC</p><h4>Analyst notes</h4><p class="memo">' +
      esc(c.notes || 'No assessment recorded.') +
      '</p>' +
      records +
      '<footer>Exercise reports are synthetic. Saved reports reflect their source and retrieval time. A publication date can differ from an incident date. Proximity alone does not establish a shared cause. No independent verification.</footer></article>'
    );
  }
  function printBrief() {
    const copy = $('.brief').cloneNode(true);
    copy.id = 'printCopy';
    document.body.append(copy);
    document.body.classList.add('printing');
    try {
      window.print();
    } finally {
      copy.remove();
      document.body.classList.remove('printing');
    }
  }
  function exportBrief() {
    const u = URL.createObjectURL(new Blob([report()], { type: 'text/plain;charset=utf-8' })),
      a = document.createElement('a');
    a.href = u;
    a.download = 'Vigia-' + current().name.replace(/[^\w-]/g, '-') + '.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 2000);
  }
  const lab = createAnalysis({
    esc,
    proj,
    unproj,
    cellsIn,
    getBorders: () => borders,
    route,
    exitAnalysis() {
      const depth = history.state?.labSteps;
      if (!depth) return false;
      history.go(-depth);
      return true;
    },
    home: () => workspace('live'),
    cases: () => openDesk('cases'),
    collect(items, note) {
      for (const r of items) {
        if (!current().items.some((i) => i.id === r.id))
          saveEvidence(
            r,
            cyberKeys.includes(r.key)
              ? 'cyber'
              : ['station', 'warning'].includes(r.kind)
                ? 'weather'
                : 'live',
          );
        const i = current().items.find((i) => i.id === r.id);
        if (note && !(i.related ??= []).includes(note)) i.related.push(note);
      }
      save();
      updateBadge();
      if (selection) renderRecord();
    },
    feedNames: () => feedNames,
    getView: () => view,
    getCamera: () => ({ ...S.cam }),
    selected: () => (isCurrent() ? selection : null),
    caseData: current,
    save,
    sources: () =>
      Object.keys(feedUrls).map((key) => ({
        key,
        status: feedStatus(key),
        rows: feedStatus(key) === 'Received' ? feedState[key].rows : [],
      })),
    time: (t) => dateText(t),
    refresh: refreshFeeds,
    stop: () => {
      pauseSweep();
      stopArchive();
      if (S.playing) togglePlay();
      if (desk.open) desk.close();
    },
    show(r) {
      const mode = cyberKeys.includes(r.key)
        ? 'cyber'
        : ['station', 'warning'].includes(r.kind)
          ? 'weather'
          : 'live';
      liveSpan = 24;
      cyberSpan = 24;
      workspace(mode);
      if (!currentRows().some((v) => v.id === r.id)) {
        toast('Report outside the current feed');
        return;
      }
      if (mode === 'cyber') {
        selection = r;
        cyberOpen = true;
        route(!!history.state?.report);
        paintFeeds();
      } else focusRecord(r);
    },
  });
  $('#analyze').onclick = () => lab.open(view === 'cyber' ? 'connections' : 'terrain');
  // Navigation sheet: one list of places, each with what it is for and its live state.
  function navMenu() {
    const I = {
      live: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18',
      coverage: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM12 7v5M9.5 9.5h5',
      weather: 'M7 18h10a4 4 0 0 0 .6-8A6 6 0 0 0 6 11.2 3.4 3.4 0 0 0 7 18z',
      thermal: 'M12 22c-6.5 0-9.5-7.5-4.7-13.2 0 2.8 1.9 3.8 1.9 3.8s4.7-4.7 2.8-9.6C22.3 11.5 21.4 22 12 22z',
      cyber: 'M12 3l7 3v6c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6z',
      analyze: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
      operations: 'M4 5h16v14H4zM4 9h16M10 9v10',
      sources: 'M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
      watches: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
      cases: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    };
    const keys = Object.keys(feedUrls),
      live = keys.filter((k) => feedStatus(k) === 'Received').length,
      state = $('#mode').textContent || 'Connecting',
      tone = { Current: 'ok', Partial: 'warn', Offline: 'bad', Starting: 'warn' }[state] || 'idle',
      saved = current().items.length;
    const row = (id, title, desc, meta, attr) =>
      '<button class="navRow" ' + attr + (view === id ? ' aria-current="page"' : '') + ' data-text="' + esc((title + ' ' + desc).toLowerCase()) + '">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + I[id] + '"/></svg>' +
      '<span><b>' + esc(title) + '</b><small>' + esc(desc) + '</small></span>' +
      '<em>' + (view === id ? 'Current' : meta ? esc(meta) : '') + '</em></button>';
    const group = (label, rows) => '<section class="navGroup" aria-label="' + label + '"><h3>' + label + '</h3>' + rows.join('') + '</section>';
    return (
      '<button class="navStatus" data-page="sources" data-tone="' + tone + '"><i aria-hidden="true"></i><span><b>' + esc(state) + '</b> · ' + live + ' of ' + keys.length +
      ' sources live</span><small>' + esc($('#clock').textContent || 'Not checked') + '</small></button>' +
      '<label class="navFind"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg><input id="navFind" type="search" placeholder="Go to…" aria-label="Filter places" autocomplete="off" enterkeyhint="go"></label>' +
      group('Views', [
        row('live', 'Monitor', 'Quakes, heat, warnings and fires', '', 'data-page="live"'),
        row('coverage', 'Care coverage', 'Who a choice of sites leaves in reach', '', 'data-launch="openCoverage"'),
        row('weather', 'Weather', 'Observations, warm nights and extremes', '', 'data-page="weather"'),
      ]) +
      group('Analysis', [
        row('thermal', 'Fire & heat', 'Satellite heat and Portuguese fire reports', '', 'data-page="thermal"'),
        row('cyber', 'Cyber', 'Advisories, reports and measured activity', '', 'data-page="cyber"'),
        row('analyze', 'Explore', 'Terrain, connections and time comparison', '', 'data-launch="analyze"'),
        row('operations', 'Operations', 'Shared cases, drills and access decisions', '', 'data-launch="operations"'),
      ]) +
      group('Workspace', [
        row('sources', 'Sources', 'Feed health, check times and provider links', live + '/' + keys.length, 'data-page="sources"'),
        ...(view === 'monitor' ? [row('watches', 'Area watches', 'Alerts within 150 km of a saved report', '', 'data-page="watches"')] : []),
        row('cases', 'Cases', 'Saved evidence and the case brief', saved ? saved + ' saved' : '', 'data-page="cases"'),
      ]) +
      '<p class="navFoot">Public feeds only · Not for emergency dispatch</p>'
    );
  }
  function openDesk(page) {
    pauseSweep();
    if (['live', 'cyber', 'thermal', 'monitor', 'fires', 'weather'].includes(page)) {
      desk.close();
      workspace(page);
      return;
    }
    if (S.playing) togglePlay();
    stopArchive();

    const titles = {
      live: 'Current reports',
      thermal: 'Fire & heat',
      cyber: 'Cyber',
      monitor: 'Exercise · Simulation',
      fires: 'Fire replay · ICNF',
      weather: 'European weather',
      menu: 'Menu',
      cases: 'Cases',
      watches: 'Area watches',
      sources: 'Sources',
      preview: 'Situation report',
      core: 'Portugal · Event records',
    };
    const c = current();
    let h =
      '<div class="pair"><h2 id="deskTitle">' +
      titles[page] +
      '</h2><button class="close" aria-label="Close">×</button></div>';
    if (page === 'menu') h += navMenu();
    if (page === 'cases') {
      h += '<button class="link toOps" onclick="window.VigiaOps.open({attach:true})">Review case in Operations ↗</button>';
      h += '<button class="link" id="caseGraph">Explore case connections ↗</button>';
      h +=
        '<div class="pair"><select id="choose" aria-label="Active case">' +
        book.cases
          .map(
            (k, i) =>
              '<option value="' +
              i +
              '" ' +
              (i === book.index ? 'selected' : '') +
              '>' +
              esc(k.name) +
              '</option>',
          )
          .join('') +
        '</select><button id="create" class="btn">New case</button></div><label>Case title<input id="name" maxlength="80" value="' +
        esc(c.name) +
        '"></label><label>Analyst notes<textarea id="notes" rows="4" placeholder="What changed? What remains uncertain?">' +
        esc(c.notes) +
        '</textarea></label><div class="pair"><b>Saved evidence · ' +
        c.items.length +
        '</b><small>' +
        (durable ? 'Saved on this device' : 'In memory only') +
        '</small></div>';
      h +=
        c.items
          .map(
            (i, n) =>
              '<div class="entry"><button data-item="' +
              n +
              '"><b>' +
              esc(i.title) +
              '</b><small>' +
              esc(i.time) +
              (i.view === 'fires'
                ? ' · ICNF · '
                : liveViews.includes(i.view)
                  ? ' · Source snapshot · '
                  : ' · Simulation · ') +
              esc(i.level) +
              '</small></button><button class="link" data-remove="' +
              n +
              '">Remove</button></div>',
          )
          .join('') ||
        '<p>Select an incident on the map and use Add to case to save a timestamped record.</p>';
      h +=
        '<div class="acts"><button class="btn" data-page="preview">Review brief</button><button class="btn pri" id="export">Export report ↓</button></div>';
    }
    if (page === 'preview')
      h +=
        '<div class="acts"><button class="btn" data-page="cases">Return to cases</button><button class="btn" id="export">Text ↓</button><button class="btn pri" id="printBtn">Print / PDF</button></div>' +
        renderBrief();
    if (page === 'watches') {
      h +=
        '<p>Alerts appear here for new simulated reports within 150 km while this monitor is open at the latest time. No background notifications.</p>';
      h +=
        [...S.watch]
          .map((id) => {
            const t = findAny(id);
            return t
              ? '<div class="entry"><button data-open="' +
                  esc(id) +
                  '">' +
                  esc(t.title || t.name) +
                  '<small>150 km radius</small></button><button class="link" data-stop="' +
                  esc(id) +
                  '">Remove</button></div>'
              : '';
          })
          .join('') || '<p>Use Watch area on an incident to start monitoring.</p>';
      h +=
        '<b>Recent matches</b>' +
        (book.alerts
          .map(
            (i) =>
              '<button class="entry" data-open="' +
              i.id +
              '"><span>' +
              esc(i.title) +
              ' · ' +
              esc(i.area) +
              '<small>' +
              i.at +
              '</small></span></button>',
          )
          .join('') || '<p>No matching reports yet.</p>');
    }
    if (page === 'sources') {
      h +=
        '<p>Current reports refresh every two minutes while visible. Earthquakes and heat detections cover the last 24 hours or the selected shorter window. Satellite heat is not confirmation of a fire. Cyber uses matching headlines from the latest publisher feeds within 24 hours. Reports may overlap. MeteoAlarm and IPMA warnings are listed by area. Weather combines airport and IPMA observations with Open-Meteo or MET Norway city estimates. Observations expire after three hours. See Cyber for CISA catalogue dates.</p><div class="pair sourceTools"><button class="link" id="gapsOnly" aria-pressed="false">Show gaps only</button><button class="link" id="recheck">Refresh feeds</button></div><div id="sourceRows">' +
        productReport() +
        '</div><button class="btn" data-page="core">Inspect VIGIA v10 records</button><div class="over">Separate training views</div><div class="acts"><button class="btn" data-page="monitor">Simulation</button><button class="btn" data-page="fires">2024 archive</button></div><p>Training data stays outside the current feeds. Basemap from Natural Earth. Night lights are illustrative.</p>';
    }
    if (page === 'sources' && ['127.0.0.1','localhost','[::1]'].includes(location.hostname))
      h +=
        '<div class="acts"><a class="btn" href="Vigia.html" download>Portable app ↓</a><a class="btn" href="Vigia.zip" download>Source package ↓</a></div>';
    if (page === 'core')
      h +=
        '<p>Read-only snapshots from the Portugal wildfire API. These records stay separate from the simulated map.</p><div class="acts"><button id="connect" class="btn">Read local API</button><label class="btn" for="file">Import snapshot</label></div><input hidden type="file" id="file" accept=".json,application/json"><div id="coreBody" aria-live="polite">Choose a VIGIA v10 events JSON file or connect to a local service.</div><button class="link" data-page="sources">Back to sources</button>';
    desk.innerHTML = '<div class="sheet">' + h + '</div>';
    if (page === 'menu') {
      const find = $('#navFind'), rows = [...desk.querySelectorAll('.navRow')];
      find.oninput = () => {
        const q = fold(find.value.trim());
        rows.forEach((r) => (r.hidden = !!q && !fold(r.dataset.text).includes(q)));
        desk.querySelectorAll('.navGroup').forEach((g) => (g.hidden = ![...g.querySelectorAll('.navRow')].some((r) => !r.hidden)));
      };
      find.onkeydown = (e) => {
        if (e.key === 'Enter') rows.find((r) => !r.hidden)?.click();
      };
      if (matchMedia('(hover:hover) and (pointer:fine)').matches) setTimeout(() => find.focus({ preventScroll: true }), 60);
    }
    desk.querySelectorAll('[data-launch]').forEach((item) => {
      item.onclick = () => {
        desk.close();
        document.getElementById(item.dataset.launch).click();
      };
    });
    if ($('#caseGraph')) $('#caseGraph').onclick = () => lab.open('connections', true);
    const fromMenu = desk.open && desk.dataset.page === 'menu';
    desk.dataset.page = page;
    if (!desk.open) desk.showModal();
    // A transient menu is not a navigation destination.
    route(fromMenu);
    slide(desk.firstElementChild, 28);
    if (page === 'sources') {
      $('#gapsOnly').onclick = (e) => {
        const gaps = $('#sourceRows').classList.toggle('onlyGaps');
        e.target.setAttribute('aria-pressed', String(gaps));
        e.target.textContent = gaps ? 'Show all feeds' : 'Show gaps only';
        slide($('#sourceRows'), -10);
      };
      $('#recheck').hidden = !isCurrent();
      $('#recheck').disabled = checking;
      $('#recheck').onclick = refreshFeeds;
    }
    desk.scrollTop = 0;
    desk.querySelector('.close').onclick = () => desk.close();
    desk.querySelectorAll('[data-page]').forEach((b) => (b.onclick = () => openDesk(b.dataset.page)));
    desk.querySelectorAll('[data-open]').forEach(
      (b) =>
        (b.onclick = () => {
          desk.close();
          if (view !== 'monitor') workspace('monitor');
          goTime(0);
          openRecord(b.dataset.open);
        }),
    );
    desk.querySelectorAll('[data-stop]').forEach(
      (b) =>
        (b.onclick = () => {
          toggleWatch(b.dataset.stop);
          openDesk('watches');
        }),
    );
    if ($('#printBtn')) $('#printBtn').onclick = printBrief;
    if ($('#export')) $('#export').onclick = exportBrief;
    if (page === 'cases') {
      $('#choose').onchange = (e) => {
        book.index = +e.target.value;
        save();
        updateBadge();
        openDesk(page);
      };
      $('#create').onclick = () => {
        book.index =
          book.cases.push(newCase('Investigation ' + String(book.cases.length + 1).padStart(2, '0'))) - 1;
        save();
        updateBadge();
        openDesk(page);
        $('#name').select();
      };
      $('#name').oninput = (e) => {
        c.name = e.target.value.trim() || 'Untitled case';
        $('#choose').selectedOptions[0].textContent = c.name;
        save();
      };
      $('#notes').oninput = (e) => {
        c.notes = e.target.value;
        save();
      };
      desk.querySelectorAll('[data-item]').forEach(
        (b) =>
          (b.onclick = () => {
            const i = c.items[b.dataset.item];
            if (i.view === 'cyber' && i.id.startsWith('intel:')) {
              desk.close();
              if (view !== 'cyber') workspace('cyber');
              cyberController?.go('Cases', i.id.slice(6));
              return;
            }
            if (liveViews.includes(i.view)) {
              openDesk('preview');
              const section = desk.querySelectorAll('.brief section')[+b.dataset.item];
              if (section) {
                section.tabIndex = -1;
                section.focus({ preventScroll: true });
                section.scrollIntoView({ block: 'start', behavior: RM.matches ? 'instant' : 'smooth' });
                section.classList.add('picked');
              }
              return;
            }
            desk.close();
            if (i.view) {
              if (i.view === 'fires') fireHour = (i.at - archiveStart) / hour;
              workspace(i.view);
              const r = records().find((r) => r.id === i.id);
              if (r) focusRecord(r);
            } else {
              if (view !== 'monitor') workspace('monitor');
              goTime((i.at - now0) / 3600000);
              openRecord(i.id);
            }
          }),
      );
      desk.querySelectorAll('[data-remove]').forEach(
        (b) =>
          (b.onclick = () => {
            const n = +b.dataset.remove,
              item = c.items.splice(n, 1)[0];
            const removedLinks = (c.links || []).filter((link) => link.id === item.id);
            c.links = (c.links || []).filter((link) => link.id !== item.id);
            save();
            updateBadge();
            openDesk(page);
            const u = document.createElement('button');
            u.className = 'link';
            u.textContent = 'Undo removal';
            $('#choose').parentElement.after(u);
            u.onclick = () => {
              c.items.splice(n, 0, item);
              c.links.push(...removedLinks);
              save();
              updateBadge();
              openDesk(page);
            };
          }),
      );
    }
    if (page === 'core') wireCore();
  }
  function wireCore() {
    const out = $('#coreBody');
    async function read(file) {
      out.textContent = 'Reading snapshot…';
      try {
        if (file?.size > 15000000) throw Error('Use a summary file below 15 MB.');
        const r = file
          ? null
          : await fetch('/api/v10/events?projection=operator', {
              signal: AbortSignal.timeout(12000),
              cache: 'no-store',
            });
        if (r && !r.ok)
          throw Error('Service unavailable (' + r.status + '). Import a saved snapshot instead.');
        const data = file ? JSON.parse(await file.text()) : await r.json();
        if (!Array.isArray(data.events) || data.events.some((e) => !e || typeof e.id !== 'string'))
          throw Error('Expected a VIGIA events response with record IDs.');
        const field = (v) => esc(typeof v === 'string' || typeof v === 'number' ? v : 'Unknown');
        out.innerHTML =
          '<small>' +
          field(data.meta?.mode || 'Snapshot') +
          ' · ' +
          field(data.meta?.generatedAt) +
          '</small><p>' +
          data.events.length +
          ' records returned' +
          (data.eventInventory?.truncated ? ' · partial result' : '') +
          '</p>' +
          data.events
            .slice(0, 200)
            .map(
              (e) =>
                '<details><summary>' +
                field(e.locationLabel || e.label || e.municipality || e.id) +
                '</summary><dl class="kv">' +
                Object.entries({
                  Record: e.id,
                  'Last seen': e.lastSeenAt,
                  Status: e.status,
                  Evidence: e.evidenceState?.state || e.evidenceState,
                  Physical: e.physicalState?.state,
                  Reported: e.reportState?.state || e.reportState,
                  Unresolved: e.evidenceNeed?.reason || e.evidenceNeed?.kind,
                })
                  .map(([k, v]) => '<dt>' + k + '</dt><dd>' + field(v) + '</dd>')
                  .join('') +
                '</dl></details>',
            )
            .join('') +
          (data.events.length > 200 ? '<p>Showing first 200 records.</p>' : '');
      } catch (e) {
        out.textContent = 'Could not read records. ' + e.message;
      }
    }
    $('#connect').onclick = () => read();
    $('#file').onchange = (e) => {
      if (e.target.files[0]) read(e.target.files[0]);
    };
  }
  // The three workspaces have independent clocks and never share markers.
  let view = location.hash === '#exercise' ? 'monitor' : 'live',
    fireHour = 72,
    selection = null,
    playingId = 0;
  let pins = [],
    shown = [],
    query = '',
    filterMode = 'all',
    archiveHome = null,
    answer = null, // the semantic engine's answer to the current query, when it was asked with Enter
    askSeq = 0;
  const archiveStart = Date.UTC(2024, 8, 14),
    hour = 3600000;
  const clockAt = () => archiveStart + fireHour * hour;
  const dateText = (t) =>
    t && Number.isFinite(+new Date(t))
      ? new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
      : 'Unknown';
  const shortDate = (t) => dateText(t).slice(5, 16);
  const unit = (v, u) => (v == null ? '—' : v + u);
  const recordBox = $('#records');
  const fold = (v) =>
    String(v)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  function fitPortugal() {
    const [x, y] = proj(-8.1, 39.65);
    flyTo({ x, y: y + 3, k: Math.max(0.5, Math.min((W - 60) / 126, (H - 140) / 182)) }, 750);
  }
  function stopArchive() {
    clearInterval(playingId);
    playingId = 0;
    if ($('#archivePlay')) $('#archivePlay').textContent = 'Play';
  }
  let restoring = false,
    listScroll = 0;
  function route(replace = false) {
    if (restoring || !$('#app').dataset.ready || $('#extremes')?.open || $('#forecast')?.open) return;
    if ((location.hash==='#coverage' && $('#coverage')?.open) ||
        (location.hash==='#operations' && $('#command')?.open)) return;
    const tab = $('#lab').open ? $('#labMain')?.dataset.mode : null;
    const state = {
      vigia: true,
      view,
      report: selection?.id || null,
      tab,
      desk: desk.open ? desk.dataset.page : null,
    };
    const previous = history.state;
    const sameView = previous?.vigia && previous.view === view;
    state.labSteps =
      tab && sameView ? (previous.labSteps || 0) + (replace || previous.tab === tab ? 0 : 1) : 0;
    state.reportStep = !!(
      state.report &&
      sameView &&
      (previous.report ? previous.reportStep : !replace && !tab && !previous.desk)
    );
    if (view === 'cyber') state.cyberPath = cyberPath;
    const hash = '#' + (tab || { monitor: 'exercise', fires: 'archive' }[view] || view) +
      (view === 'cyber' && !tab ? cyberPath : '');
    if (JSON.stringify(state) === JSON.stringify(history.state) && location.hash === hash) return;
    history[replace ? 'replaceState' : 'pushState'](state, '', hash);
  }
  let reportExitPending = false, releaseAfterExit = false;
  function restoreRoute(e) {
    const clearBinAfter = releaseAfterExit;
    reportExitPending = releaseAfterExit = false;
    if (tour) stopObservation(true);
    const hash = location.hash.slice(1).split('?')[0];
    const st = e.state?.vigia
      ? e.state
      : {
          view:
            {
              exercise: 'monitor',
              archive: 'fires',
              fires: 'thermal',
              cyber: 'cyber',
              thermal: 'thermal',
              weather: 'weather', extremes:'weather', forecast:'weather',
            }[hash] || 'live',
          tab: ['terrain', 'connections', 'compare', 'consequences', 'imagery', 'sensors'].includes(hash) ? hash : null,
        };
    restoring = true;
    try {
      if (hash!=='forecast' && $('#forecast')?.open) VigiaForecast.leave();
      if (hash!=='extremes' && $('#extremes')?.open) VigiaExtremes.leave();
      if (desk.open && !st.desk) desk.close();
      if ($('#lab').open && !st.tab) $('#lab').close();
      if (view !== st.view) workspace(st.view);
      if (st.view === 'cyber') {
        cyberPath = st.cyberPath ?? location.hash.slice(6);
        cyberController?.restore(cyberPath);
      }
      if (selection && !st.report) backRecords();
      if (clearBinAfter && binFocus && !selection) $('#releaseBin')?.click();
      if (st.report && st.report !== selection?.id) {
        const r = records().find((i) => i.id === st.report);
        if (r) focusRecord(r);
      }
      if (st.tab) {
        if ($('#lab').open) $('#lab [data-tab="' + st.tab + '"]').click();
        else lab.open(st.tab);
      }
      if (hash==='forecast') VigiaForecast.open('replaceState');
      if (hash==='extremes') VigiaExtremes.open('replaceState');
      if (st.desk) openDesk(st.desk);
    } finally {
      restoring = false;
    }
  }

  // ---------------------------------------------------------------- 3D globe (home screen)
  // The globe replaces the flat map in the current Monitor and Fire & heat views.
  // G or the Map/Globe button switches; the choice persists per browser.
  let mapMode = 'globe',
    globeState = 'idle',
    globeRows = null,
    globeSel = undefined;
  try {
    mapMode = localStorage.getItem('vigia-map') === 'flat' ? 'flat' : 'globe';
  } catch {}
  if (location.hash === '#globe') mapMode = 'globe';
  if (location.hash === '#map') mapMode = 'flat';
  const globeView = () => ['live', 'thermal'].includes(view);
  const globeOn = () => globeState === 'ready' && mapMode === 'globe' && globeView() && !tour;
  function globeInputs() {
    return {
      software: initialRenderer,
      places: places.map((p) => ({ name: p.name, country: p.country, pop: p.pop, lon: p.lon, lat: p.lat })),
      borders: D.borders.map((b) => {
        const w = dec(b),
          out = [];
        for (let i = 0; i < w.length; i += 2) out.push(...unproj(w[i], w[i + 1]));
        return out;
      }),
      onPick(id) {
        const r = pins.find((p) => p.id === id);
        if (r) focusRecord(r, true);
      },
      onHover(id, x, y) {
        const r = id && pins.find((p) => p.id === id);
        if (!r) return hideTip();
        tip.innerHTML = '<b>' + esc(r.title) + '</b><span>' + esc(r.status) + (view==='weather' ? ' · '+esc(r.subtitle.startsWith('Model')?'Model estimate':'Observation') : '') + '</span>';
        tip.style.left = Math.min(W - tip.offsetWidth - 6, x + 12) + 'px';
        tip.style.top = y + $('#globe').offsetTop + 12 + 'px';
        tip.classList.add('on');
      },
      onLost() {
        globeState = 'failed';
        syncGlobe();
        toast('3D globe stopped on this device. Showing the flat map.');
      },
    };
  }
  async function syncGlobe() {
    const want = mapMode === 'globe' && globeView() && !tour;
    const btn = $('#mapMode');
    btn.setAttribute('aria-pressed', String(mapMode === 'globe' && globeState !== 'failed'));
    btn.textContent = mapMode === 'globe' && globeState !== 'failed' ? 'Map' : 'Globe';
    btn.title = globeState === 'failed' ? '3D globe unavailable on this device' : (mapMode === 'globe' ? 'Show the flat map' : 'Show the 3D globe') + ' (G)';
    btn.setAttribute('aria-label', btn.title);
    btn.disabled = globeState === 'failed';
    if (want && globeState === 'idle' && window.VigiaGlobe) {
      // Wait one task: a deep link (#imagery, #terrain…) opens its dialog right after the first
      // view is set. Behind a dialog the globe stays unloaded until the dialog closes.
      globeState = 'waiting';
      await new Promise((r) => setTimeout(r, 0));
      if (document.querySelector('dialog[open]') || mapMode !== 'globe' || !globeView()) globeState = 'idle';
      else {
        globeState = 'loading';
        const ok = await VigiaGlobe.mount($('#globe'), globeInputs()).catch(() => false);
        globeState = ok ? 'ready' : 'failed';
        if (!ok) toast('3D globe unavailable on this device. Showing the flat map.');
      }
    }
    const on = globeOn();
    if (globeState === 'ready') {
      if (on && globeRows !== pins) {
        globeRows = pins;
        VigiaGlobe.setRecords(pins);
      }
      // Establish the opening camera before applying any early input.
      const wasOn = mapEl.dataset.globe === 'on';
      VigiaGlobe.show(on && !document.querySelector('dialog[open]'));
      if (on && !wasOn && !selection && answer?.plan) fitAnswer(answer);
      const sel = on && selection?.point ? selection : null;
      if (on && sel !== globeSel) {
        globeSel = sel;
        VigiaGlobe.select(sel);
      }

    }
    if (mapEl.dataset.globe !== (on ? 'on' : 'off')) {
      mapEl.dataset.globe = on ? 'on' : 'off';
      mapEl.setAttribute(
        'aria-label',
        on
          ? '3D globe. Drag to rotate, scroll to zoom, shift-drag to tilt, G for the flat map.'
          : 'Map of Europe. Drag to pan, scroll to zoom.',
      );
      hideTip();
      if (on) {
        fly = inert = drag = null;
        spatial(null);
        earth.draw({...environmentState(), view:'globe'});
      }
      if (on) $('#mapMode').after($('#observe'));
      else $('#world').append($('#observe'));
      dirty();
    }
  }
  new ResizeObserver(([entry]) => {
    mapEl.style.setProperty('--timeline', entry.target.offsetHeight + 'px');
  }).observe($('#externalTime'));
  function toggleMapMode() {
    mapMode = mapMode === 'globe' ? 'flat' : 'globe';
    if (mapMode === 'globe' && globeState === 'failed') {
      mapMode = 'flat';
      toast('3D globe unavailable on this device.');
    }
    try {
      localStorage.setItem('vigia-map', mapMode);
    } catch {}
    syncGlobe();
  }
  $('#mapMode').onclick = toggleMapMode;
  new MutationObserver((changes) => {
    if (changes.some(c => c.target.tagName === 'DIALOG')) {
      syncGlobe();
      if (!$('#lab').open && !globeOn()) dirty();
    }
  }).observe(document.body, {subtree: true, attributes: true, attributeFilter: ['open']});
  function workspace(v) {
    if (tour) stopObservation(true);
    spatial(null);
    reportPitch = null;
    pauseSweep();
    if (!$('#app').dataset.ready) return;
    topDirty = true;
    stopArchive();
    hideTip();
    S.hover = null;
    S.playing = false;
    playIcon();
    $('#layers').classList.remove('open');
    $('#layBtn').setAttribute('aria-expanded', 'false');
    if (S.sel) {
      home = null;
      select(null);
    }
    $('#toasts').replaceChildren();
    const keepPitch =
      ['live', 'thermal', 'weather'].includes(view) &&
      ['live', 'thermal', 'weather'].includes(v) &&
      $('#tilt').getAttribute('aria-pressed') === 'true';
    view = v;
    roadJob++;
    roadsFeed = null;
    expandedLanes = false;
    peek = null;
    binFocus = null;
    cyHour = null;
    ghostBin = null;
    setPitch(keepPitch ? preferredPitch : 0, false);
    slide(v === 'cyber' ? $('#cyberBoard') : $('#panel'));
    cyberController?.dispose();
    cyberController = null;
    cyberPath = v === 'cyber' && restoring && location.hash.startsWith('#cyber?') ? location.hash.slice(6) : '';
    $('#cyberBoard').classList.remove('cy-ready','cy-pending','reading');
    $('#cyberBoard').replaceChildren();
    cyberPublisher = '';
    cyberOpen = false;
    $('#map').inert = v === 'cyber';
    recordBox.innerHTML = '';
    recordBox.scrollTop = 0;
    selection = null;
    query = '';
    clearAnswer();
    filterMode = 'all';
    archiveHome = null;
    document.body.dataset.view = v;
    route();
    syncGlobe();
    for (const id of ['live', 'cyber', 'thermal', 'weather'])
      $('#' + id).setAttribute('aria-pressed', String(v === id));
    $('#ov').inert = v !== 'monitor';
    $('#panel').setAttribute(
      'aria-label',
      v === 'monitor'
        ? 'Exercise'
        : v === 'fires'
          ? 'Fire archive'
          : v === 'weather'
            ? 'European weather'
            : 'Current reports',
    );
    if (isCurrent()) {
      $('#watches').hidden = true;
      if (v === 'weather') {
        wxArea = '';
        fitView();
      } else if (v !== 'cyber') fitView();
      if (checking) paintFeeds();
      else refreshFeeds();
      return;
    }
    $('#watches').hidden = false;
    if (v === 'monitor') {
      $('#externalTime').innerHTML = '';
      recordBox.innerHTML = '';
      S.filter = null;
      document.querySelectorAll('[data-f]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      goTime(0);
      fitView();
      return;
    }
    $('#mode').textContent = v === 'fires' ? 'Archive' : 'IPMA';
    $('#externalTime').innerHTML =
      v === 'fires'
        ? '<div class="pair"><button id="archivePlay"  class="link">Play</button><b id="asof"></b><small>UTC</small></div><div id="firebars"></div><input type="range" min="0" max="240" id="archiveRange" step="1" aria-label="Hours since 14 September 2024"><div class="pair"><small>14 Sep 2024</small><span>Alerts per hour</span><small>24 Sep</small></div>'
        : '<div class="pair"><b>Air temperature · °C</b><span id="asof"></span></div><div class="ramp"></div><div class="pair"><small>≤ 5°</small><small>10°</small><small>15°</small><small>20°</small><small>≥ 25°</small></div>';
    if (v === 'fires') {
      const bins = Array(240).fill(0);
      FIRE_ARCHIVE.forEach((f) => bins[Math.floor((Date.parse(f.alert_at) - archiveStart) / hour)]++);
      $('#firebars').innerHTML = bins
        .map((n) => '<i style="height:' + Math.max(3, (100 * n) / Math.max(...bins)) + '%"></i>')
        .join('');
      $('#firebars').onclick = (e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        stopArchive();
        setArchiveHour(Math.max(1, Math.ceil((240 * (e.clientX - rect.left)) / rect.width)));
      };
      $('#firebars').onpointermove = (e) => {
        const rect = e.currentTarget.getBoundingClientRect(),
          i = Math.min(239, Math.max(0, Math.floor((240 * (e.clientX - rect.left)) / rect.width)));
        e.currentTarget.title = dateText(archiveStart + i * hour) + ' · ' + bins[i] + ' alerts';
      };
      $('#archiveRange').oninput = (e) => {
        stopArchive();
        setArchiveHour(+e.target.value);
      };
      $('#archivePlay').onclick = () => {
        if (playingId) {
          stopArchive();
          return;
        }
        if (fireHour >= 240) setArchiveHour(0);
        $('#archivePlay').textContent = 'Pause';
        playingId = setInterval(() => {
          setArchiveHour(fireHour + 1);
          if (fireHour >= 240) stopArchive();
        }, 260);
      };
    }
    refreshRecords();
    fitPortugal();
  }
  function adaptFire(f) {
    const [x, y] = proj(f.lon, f.lat),
      at = clockAt();
    const closed = f.extinction_at && Date.parse(f.extinction_at) <= at;
    const responded = f.first_response_at && Date.parse(f.first_response_at) <= at;
    const state = closed ? 'Extinguished' : responded ? 'Response logged' : 'Alert logged';
    return {
      id: 'icnf-' + f.id,
      x,
      y,
      title: f.municipality,
      subtitle: f.parish + ' · ' + f.district,
      point: true,
      source: 'ICNF / SGIF via PTData',
      status: state,
      color: closed ? '#8294a8' : responded ? '#ff9b45' : '#ffe48a',
      raw: f,
      closed,
      when: f.alert_at,
      fields: {
        'ICNF code': f.icnf_code,
        Type: f.fire_type,
        Alert: dateText(f.alert_at),
        'First response': responded ? dateText(f.first_response_at) : 'No record yet',
        Extinction: closed ? dateText(f.extinction_at) : 'No record yet',
        'Final area': closed ? unit(f.area_total_ha, ' ha') : 'Withheld in replay',
        Location: pos(f.lon, f.lat),
      },
      url: 'https://api.ptdata.org/v1/civil-protection/fires/' + f.id,
    };
  }
  function records() {
    if (view === 'fires') {
      return FIRE_ARCHIVE.filter((f) => Date.parse(f.alert_at) <= clockAt())
        .map(adaptFire)
        .reverse();
    }
    return currentRows();
  }
  function setArchiveHour(v) {
    fireHour = Math.max(0, Math.min(240, v));
    if (selection?.raw)
      selection = Date.parse(selection.raw.alert_at) <= clockAt() ? adaptFire(selection.raw) : null;
    refreshRecords();
  }
  function refreshRecords() {
    if (isCurrent()) {
      paintFeeds();
      return;
    }
    if (view !== 'fires') return;
    const all = records(),
      count = all.filter((t) => !t.closed).length;
    const options = [
      ['all', 'All alerts'],
      ['open', 'No extinction logged'],
      ['closed', 'Extinguished'],
    ];
    shown = all.filter(
      (r) =>
        (filterMode === 'all' || (filterMode === 'closed' ? r.closed : !r.closed)) &&
        fold(
          r.title + ' ' + r.subtitle + ' ' + r.status + ' ' + r.id + ' ' + (r.raw?.icnf_code || ''),
        ).includes(fold(query)),
    );
    pins = shown.filter((r) => r.point);
    if (selection?.point && !pins.some((r) => r.id === selection.id)) pins.push(selection);
    $('#asof').textContent = dateText(clockAt()).slice(0, 16);
    $('#archiveRange').value = fireHour;
    $('#archiveRange').setAttribute('aria-valuetext', dateText(clockAt()));
    $('#firebars').style.setProperty('--pos', fireHour / 2.4 + '%');
    $('#clock').textContent = fmtT(clockAt()) + ' UTC';
    $('#recordStats').innerHTML =
      '<div><small>' +
      'Alerts to date' +
      '</small><b>' +
      all.length +
      '</b></div><div><small>' +
      'No extinction logged' +
      '</small><b>' +
      count +
      '</b></div>';
    if (selection) {
      const scroll = recordBox.scrollTop;
      renderRecord();
      recordBox.scrollTop = scroll;
      dirty();
      return;
    }
    if (!$('#match')) {
      recordBox.innerHTML =
        '<div class="record-head"><div class="over">' +
        'ICNF / SGIF · ARCHIVE' +
        '</div><h2>' +
        'Portugal fire replay' +
        '</h2><p id="context"></p><div id="actionbar"></div><input type="search" id="match" placeholder="Search areas or records" aria-label="Search records"><div class="filters">' +
        options.map(([k, label]) => '<button data-group="' + k + '">' + label + '</button>').join('') +
        '</div><small id="resultcount"></small></div><div id="results"></div>';
      $('#match').value = query;
      $('#match').oninput = (e) => {
        pauseSweep();
        query = e.target.value;
        refreshRecords();
      };
      recordBox.querySelectorAll('[data-group]').forEach(
        (b) =>
          (b.onclick = () => {
            filterMode = b.dataset.group;
            query = '';
            $('#match').value = '';
            refreshRecords();
          }),
      );
      {
        $('#actionbar').innerHTML =
          '<div class="compare"><div class="pair"><b id="delta"></b><small>vs prior 6 h</small></div><div class="mini"><i></i><i></i></div></div><div class="legend"><span>Alert</span><span>Response</span><span>Extinguished</span></div>';
      }
    }
    {
      const n = all.filter((r) => Date.parse(r.when) > clockAt() - 6 * hour).length;
      const prev = all.filter(
        (r) => Date.parse(r.when) > clockAt() - 12 * hour && Date.parse(r.when) <= clockAt() - 6 * hour,
      ).length;
      const total = Math.max(n, prev, 1);
      $('#delta').textContent = n + ' alerts · last 6 h';
      $('#actionbar small').textContent =
        fireHour < 12 ? 'Partial history' : (n >= prev ? '+' : '') + (n - prev) + ' vs prior 6 h';
      $('.mini i').style.width = (100 * n) / total + '%';
      $('.mini i:last-child').style.width = (100 * prev) / total + '%';
    }
    $('#context').textContent =
      '14–23 September 2024 · ICNF via PTData. A missing extinction time does not establish an active fire.';
    recordBox
      .querySelectorAll('[data-group]')
      .forEach((b) => b.setAttribute('aria-pressed', b.dataset.group === filterMode));
    $('#resultcount').textContent = shown.length + ' results' + ' · newest alerts first';
    renderRows(0);
    dirty();
  }
  // ---------------------------------------------------------------- the semantic engine
  // Every fresh record of the map views, once each: what the engine indexes and what its answers point at.
  function allRows() {
    const seen = new Map();
    for (const k of new Set([...keysFor('live'), ...keysFor('weather')])) {
      const f = feedState[k];
      if (!f || f.error || !f.rows || stale(k)) continue;
      for (const r of f.rows) {
        const age=Date.now()-Date.parse(r.when);
        if (r.kind==='warning' ? !(Date.parse(r.until)>Date.now()) :
            r.kind==='civil' ? r.when && !(age>=0) :
            !(age>=0 && age<=(r.kind==='station'?3:24)*hour)) continue;
        if (!seen.has(r.id)) seen.set(r.id, r);
      }
    }
    return [...seen.values()];
  }
  function clearAnswer() {
    answer = null;
    askSeq++;
    window.VigiaEngine?.overlay(null);
  }
  async function askEngine(q) {
    if (!window.VigiaEngine) return;
    const seq = ++askSeq;
    const early = checking;
    answer = { q, pending: true, early };
    paintAsk();
    const rows = allRows();
    VigiaEngine.push(rows);
    if (early && !rows.length) return; // resume as soon as the refresh settles
    const res = await VigiaEngine.ask(q);
    if (seq !== askSeq || query !== q) return;
    answer = { q, early, ...res };
    if (res.plan) {
      VigiaEngine.overlay({ place: res.plan.place, radius_km: res.plan.radius_km, chips: res.chips || [] });
      selection = null;
    }
    paintFeeds();
    if (res.plan) fitAnswer(res);
  }
  function paintAsk() {
    const el = $('#ask');
    if (!el || !window.VigiaEngine) return;
    if (!answer || answer.q !== query) {
      if (!el.hidden) {
        el.hidden = true;
        el.replaceChildren();
        delete el.dataset.for;
      }
      return;
    }
    const key = askSeq + (answer.pending ? 'p' : answer.offline ? 'o' : 'a');
    if (el.dataset.for === key) return; // unchanged: keeps the looks and radar where the person left them
    el.dataset.for = key;
    el.hidden = false;
    if (answer.pending) el.innerHTML = '<p class="pending">Reading your question…</p>';
    else if (answer.offline) el.innerHTML = '<p class="offline">' + esc(answer.line) + '</p>';
    else {
      el.innerHTML =
        '<p class="said">' + VigiaEngine.underline(answer.plan) + '</p><p class="reading">' + VigiaEngine.reading(answer.plan) + (answer.constraint?' · '+esc(answer.constraint):'') +
        '<button class="link clearAsk" aria-label="Clear the question">Clear</button></p><div id="looksBox" hidden></div>';
      el.querySelector('.clearAsk').onclick = () => {
        query = '';
        $('#match').value = '';
        clearAnswer();
        paintFeeds();
        $('#match').focus();
      };
      VigiaEngine.looks(el.querySelector('#looksBox'), answer, { fit: fitBox, reask: () => askEngine(answer.q) });
    }
  }
  function fitAnswer(res) {
    const p = res.plan.place,
      r = res.plan.radius_km;
    if (p && Number.isFinite(p.lon) && r) {
      const dlat = r / 111.32,
        dlon = r / (111.32 * Math.cos((p.lat * Math.PI) / 180));
      return fitBox([p.lon - dlon, p.lat - dlat, p.lon + dlon, p.lat + dlat]);
    }
    if (p?.bbox) return fitBox(p.bbox);
    const pts = pins.filter((x) => Number.isFinite(x.lon));
    if (pts.length)
      fitBox([
        Math.min(...pts.map((x) => x.lon)),
        Math.min(...pts.map((x) => x.lat)),
        Math.max(...pts.map((x) => x.lon)),
        Math.max(...pts.map((x) => x.lat)),
      ]);
  }
  // Frame a lon/lat box on the globe or the flat map; minKm keeps a single point from zooming to the ground.
  function fitBox([w, s, e, n], minKm = 20) {
    const lon = (w + e) / 2,
      lat = (s + n) / 2,
      km = Math.max(minKm, (e - w) * 111.32 * Math.cos((lat * Math.PI) / 180), (n - s) * 111.32);
    if (globeOn()) {
      const aspect = mapEl.clientWidth / Math.max(1, mapEl.clientHeight);
      VigiaGlobe.flyTo({ lon, lat, ...(km < 220 ? { tilt: 0 } : {}), h: Math.max(0.02, Math.min(1.75, (km / 6371 / (0.536 * Math.min(1, aspect))) * 1.25)) }, 1300);
      return;
    }
    const [x0, y0] = proj(w, n),
      [x1, y1] = proj(e, s),
      dx = Math.abs(x1 - x0),
      dy = Math.abs(y1 - y0);
    flyTo({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, k: Math.max(kFit, Math.min(W / (dx + 45), H / (dy + 45), 40) * 0.75) });
  }
  function renderRows(n) {
    const container = $('#results');
    if (!n) container.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (const r of shown.slice(n, n + 60)) {
      const el = document.createElement('button');
      el.className = 'record';
      el.dataset.report = r.id;
      el.innerHTML =
        '<span class="dot" style="background:' +
        r.color +
        '"></span><span><b>' +
        esc(r.title) +
        '</b><small>' +
        esc(r.subtitle) +
        '</small>' +
        (r.why?.length ? '<small class="why">' + esc(r.why.join(' · ')) + '</small>' : '') +
        '</span><span>' +
        esc(r.status) +
        '<small>' +
        (view === 'fires' ? shortDate(r.when) : r.when ? shortDate(r.when) : 'Unknown') +
        '</small></span>';
      linkRow(el, r);
      el.onclick = () => focusRecord(r);
      frag.append(el);
    }
    if (!shown.length) container.innerHTML = '<p>No matching records at this time.</p>';
    if (shown.length > n + 60) {
      const more = document.createElement('button');
      more.className = 'btn';
      more.textContent = 'Load more';
      more.onclick = () => {
        more.remove();
        renderRows(n + 60);
      };
      frag.append(more);
    }
    container.append(frag);
  }
  function focusRecord(r, mapPick = false) {
    if (mapPick && document.body.classList.contains('phoneMap')) recordBox.dataset.preview = r.id;
    pauseSweep();
    stopArchive();
    if (!selection) listScroll = recordBox.scrollTop;
    selection = r;
    if (view === 'cyber') cyberOpen = true;
    route(!!history.state?.report);
    peek = null;
    hideTip();
    archiveHome ??= { ...S.cam };
    spatial(null);
    if (!globeOn() && r.point && cinemaView()) focusFlight(r);
    else if (!globeOn() && r.point) flyTo({ x: r.x, y: r.y, k: Math.max(S.cam.k, Math.min(14, W / 56)) });
    refreshRecords();
    slide(recordBox);
    $('#recordBack').focus({ preventScroll: true });
  }
  function backRecords() {
    if (!restoring && history.state?.reportStep && !history.state.tab && !history.state.desk) {
      // A second Escape can arrive before popstate. Never traverse past the list.
      if (reportExitPending) {
        releaseAfterExit = !!binFocus;
        return;
      }
      reportExitPending = true;
      history.back();
      return;
    }
    if (view === 'cyber') {
      const i = shown.findIndex((r) => r.id === selection?.id);
      cyberOpen = false;
      selection = null;
      route(true);
      paintFeeds();
      const b = $('#cyList [data-story="' + i + '"]') || $('#match');
      b?.focus({ preventScroll: true });
      b?.scrollIntoView({ block: 'nearest' });
      if (restoring)
        requestAnimationFrame(() => {
          if (view === 'cyber' && !cyberOpen && !desk.open && !$('#lab').open) {
            $('#cyList [data-story="' + i + '"]')?.focus({ preventScroll: true });
          }
        });
      return;
    }
    const prevId = selection?.id;
    selection = null;
    route(true);
    if (!globeOn()) returnFlight(500);
    else archiveHome = null;
    archiveHome = null;
    refreshRecords();
    slide(recordBox, -14);
    recordBox.scrollTop = listScroll;
    (
      Array.from(document.querySelectorAll('.record')).find((b) => b.dataset.report === prevId) || $('#match')
    )?.focus({ preventScroll: true });
  }
  function articleContext(r) {
    const text = r.title + ' ' + r.description;
    const terms = [
      [
        'Phishing',
        /phish|credential theft/i,
        'Check sign-in alerts, revoke suspicious sessions and verify phishing-resistant MFA coverage.',
      ],
      [
        'Ransomware',
        /ransomware|extortion/i,
        'Confirm backup isolation and the date of the last successful restore test.',
      ],
      [
        'Data exposure',
        /breach|leak|expos|stolen/i,
        'Verify the affected service and data categories against the organisation’s own notice.',
      ],
      [
        'Malware',
        /malware|stealer|trojan/i,
        'Review endpoint alerts and confirm device containment procedures with the incident lead.',
      ],
    ];
    const matched = terms.filter((t) => t[1].test(text));
    const ids = new Set(text.toUpperCase().match(/CVE-\d{4}-\d{4,}/g) || []);
    const exact = (kev?.items || []).filter((k) => ids.has(k.cveID));
    const links = researchRows
      .filter((a) => a.id !== r.id && matched.some((t) => t[1].test(a.title + ' ' + a.description)))
      .slice(0, 4);
    return (
      '<section class="context"><b>Defensive review</b>' +
      (matched.map(([name, _, action]) => '<p><strong>' + name + '</strong> · ' + action + '</p>').join('') ||
        '<p>Confirm affected services and dates with the organisation before escalating.</p>') +
      exact.map((k) => '<p>' + k.cveID + ' · CISA KEV · ' + esc(k.requiredAction) + '</p>').join('') +
      (links.length
        ? '<details><summary>Similar topics · ' +
          links.length +
          ' reports</summary><p>Shared terminology only. Incidents may be unrelated.</p>' +
          links
            .map(
              (a) =>
                '<a target="_blank" rel="noopener" href="' + esc(a.url) + '">' + esc(a.title) + ' ↗</a>',
            )
            .join('') +
          '</details>'
        : '') +
      '</section>'
    );
  }
  function renderRecord() {
    const r = selection;
    const jump =
      view === 'fires'
        ? '<div class="pair"><button id="jumpStart" class="link">First alert hour</button><button id="jumpLater" class="link">Advance 6 h</button></div>'
        : '';
    recordBox.innerHTML =
      '<div class="sheet"><button class="back" id="recordBack">All records</button><div class="titleblock"><div class="over">' +
      esc(r.source) +
      '</div><h2>' +
      esc(r.title) +
      '</h2><span>' +
      esc(r.subtitle) +
      '</span></div><div class="assessment" style="border-color:' +
      r.color +
      '"><b>' +
      esc(r.status) +
      '</b><p>' +
      esc(
        r.description ||
          (view === 'fires'
            ? 'Replay at ' + dateText(clockAt()) + '. Values after this time are withheld.'
            : r.point
              ? 'Station observation, not an area forecast. Missing readings appear as a dash.'
              : 'No accompanying text.'),
      ) +
      '</p></div><dl class="kv">' +
      Object.entries(isCurrent() ? { ...r.fields, Retrieved: dateText(r.at) } : r.fields)
        .map(([k, v]) => '<dt>' + esc(k) + '</dt><dd>' + esc(v ?? 'Unknown') + '</dd>')
        .join('') +
      '</dl>' +
      jump +
      (view === 'cyber' ? articleContext(r) : '') +
      '<button class="btn pri" id="saveRecord">' +
      (S.cases.includes(r.id) ? 'Open case' : 'Add to case') +
      '</button><a target="_blank" rel="noopener" href="' +
      esc(r.url) +
      '">' +
      (view === 'cyber' ? 'Read original article ↗' : 'Open provider feed') +
      '</a><small>' +
      (view === 'cyber'
        ? 'Topic assigned from the headline. Publication time may differ from the incident date.'
        : esc(r.id)) +
      '</small></div>';
    recordBox.scrollTop = 0;
    recordBox.dataset.openId = r.id;
    $('#phoneEvent').textContent = [r.status,r.subtitle].filter(Boolean).join(' · ');
    recordBox.dataset.position = shown.findIndex(row => row.id === r.id) + '/' + shown.length;
    const globeDetail = isCurrent() && globeState === 'ready' ? VigiaGlobe.detail(r) : null;
    if (globeDetail) $('#records .assessment').after(globeDetail);
    if (isCurrent()) {
      earth.detail(r, recordBox, displayed);
      const explore = document.createElement('button');
      explore.className = 'btn inspectLab';
      explore.textContent = r.point ? 'Explore terrain & connections' : 'Explore connections';
      explore.onclick = () => lab.open(r.point ? 'terrain' : 'connections');
      $('#saveRecord').before(explore);
      const review=document.createElement('button');
      review.className='btn toOps';
      review.textContent=view==='cyber'?'Check service impact':'Review in Operations';
      review.onclick=()=>window.VigiaOps.open({report:r});
      explore.after(review);
      if(r.point&&Number.isFinite(r.lon)&&Number.isFinite(r.lat)&&r.lat>=32&&r.lat<=82&&r.lon>=-32&&r.lon<=69){
        const access=document.createElement('button');
        access.className='btn toOps';
        access.textContent='Compare care coverage';
        access.onclick=()=>VigiaCoverage.open({title:r.title,origin:[r.lon,r.lat]});
        review.after(access);
      }
    }
    $('#recordBack').onclick = backRecords;
    if (view === 'cyber') $('#recordBack').textContent = 'All reports';
    if (jump) {
      $('#jumpStart').onclick = () => {
        stopArchive();
        setArchiveHour(Math.ceil((Date.parse(r.when) - archiveStart) / hour));
      };
      $('#jumpLater').disabled = fireHour >= 240;
      $('#jumpLater').onclick = () => {
        stopArchive();
        setArchiveHour(fireHour + 6);
      };
    }
    if (isCurrent()) {
      const i = shown.findIndex((row) => row.id === r.id);
      if (i >= 0 && shown.length > 1) {
        const nav = document.createElement('div');
        nav.className = 'stepper';
        nav.innerHTML =
          '<button class="link" id="prevReport" aria-label="Previous report" ' +
          (!i ? 'disabled' : '') +
          '>‹ Prev</button><small>' +
          (i + 1) +
          ' / ' +
          shown.length +
          '</small><button class="link" id="nextReport" aria-label="Next report" ' +
          (i === shown.length - 1 ? 'disabled' : '') +
          '>Next ›</button>';
        $('#recordBack').after(nav);
        function step(delta) {
          const next = shown[i + delta];
          if (!next) return;
          if (view === 'cyber') {
            selection = next;
            cyberOpen = true;
            route(!!history.state?.report);
            paintFeeds();
            slide(recordBox, delta * 18);
            $('#cyList [aria-pressed=true]')?.scrollIntoView({
              block: 'nearest',
              behavior: RM.matches ? 'instant' : 'smooth',
            });
          } else {
            const home = archiveHome;
            focusRecord(next);
            archiveHome = home;
          }
          const button = $(delta > 0 ? '#nextReport' : '#prevReport');
          (button?.disabled ? $('#recordBack') : button)?.focus({ preventScroll: true });
        }
        $('#prevReport').onclick = () => step(-1);
        $('#nextReport').onclick = () => step(1);
      }
    }
    $('#saveRecord').onclick = () => {
      if (S.cases.includes(r.id)) {
        openDesk('cases');
        return;
      }
      saveEvidence(r, view);
      save();
      updateBadge();
      renderRecord();
      toast('Added to ' + current().name);
    };
  }
  function saveEvidence(r, view) {
    const fire = view === 'fires';
    current().items.push({
      id: r.id,
      title: r.title,
      view,
      at: fire ? clockAt() : Date.parse(r.at || r.when),
      time: dateText(fire ? clockAt() : r.at),
      source: r.source,
      summary: r.subtitle,
      position: view === 'cyber' ? 'Location unverified' : r.fields.Location || r.title,
      level: r.status,
      first: dateText(r.when),
      related: Object.entries(r.fields)
        .map(([k, v]) => k + ' · ' + v)
        .concat([r.description || '', r.url]),
    });
  }
  // Elevate a compactly supported estimate in Lambert space. Leave unsampled
  // regions transparent. Picking and numeric labels always use the source row.
  let wxMesh,
    wxDevice,
    wxLabels = [],
    wxDetail = false,
    wxGain = 1;
  const wxAmplitude = () => sinPitch * Math.min(H * 0.14, 115) * wxGain;
  function weatherMesh(rows) {
    const points = rows.filter((r) => r.kind === 'station' && Number.isFinite(parseFloat(r.status)));
    const [lo, hi] = metrics[metric].range;
    const step = 5,
      radius = (PJ.S * (metric === 'temperature' ? 235 : 165)) / 6371,
      reach = Math.ceil(radius / step);
    const cols = 361,
      n = cols * 241,
      verts = new Float32Array(n * 6);
    const sum = new Float32Array(n),
      weight = new Float32Array(n),
      peak = new Float32Array(n);
    for (const r of points) {
      const u = (r.x + 180) / step,
        v = (r.y + 100) / step,
        value = parseFloat(r.status);
      for (let j = Math.max(0, Math.ceil(v - reach)); j <= Math.min(240, v + reach); j++)
        for (let i = Math.max(0, Math.ceil(u - reach)); i <= Math.min(cols - 1, u + reach); i++) {
          const q = ((i - u) ** 2 + (j - v) ** 2) * (step / radius) ** 2;
          if (q >= 1) continue;
          const w = (1 - q) ** 3 / (1 + 10 * q),
            id = j * cols + i;
          peak[id] = Math.max(peak[id], w);
          sum[id] += w * value;
          weight[id] += w;
        }
    }
    const ids = [];
    for (let i = 0; i < n; i++) if (weight[i]) sum[i] /= weight[i];
    const sample = (i, j) => (weight[j] ? sum[j] : sum[i]);
    for (let i = 0; i < n; i++) {
      if (!weight[i]) continue;
      const k = i * 6;
      verts[k] = (i % cols) * step - 180;
      verts[k + 1] = Math.floor(i / cols) * step - 100;
      verts[k + 2] = (sum[i] - lo) / (hi - lo);
      verts[k + 3] = Math.min(1, weight[i] * 0.32 + (weight[i] - peak[i]) * 4);
      verts[k + 4] = (sample(i, i + 1) - sample(i, i - 1)) / (hi - lo);
      verts[k + 5] = (sample(i, i + cols) - sample(i, i - cols)) / (hi - lo);
      if (i % cols && weight[i - 1] && weight[i - cols] && weight[i - cols - 1])
        ids.push(i - cols - 1, i - cols, i, i, i - 1, i - cols - 1);
    }
    // Prefer city estimates as geographic anchors, then the most extreme readings.
    points.sort(
      (a, b) =>
        Number(b.subtitle.startsWith('Model')) - Number(a.subtitle.startsWith('Model')) ||
        Math.abs(parseFloat(b.status) - lo) - Math.abs(parseFloat(a.status) - lo),
    );
    return { rows, metric, points, verts, indices: new Uint32Array(ids) };
  }
  const wxLayer = document.createElement('div'),
    wxText = document.createElement('canvas');
  wxLayer.id = 'wxLayer';
  wxLayer.hidden = true;
  wxLayer.append(wxText);
  function createWeatherDevice() {
    const canvas = document.createElement('canvas');
    const g = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: false });
    if (!g) return null;
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      dirty();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      wxDevice = undefined;
      dirty();
    });
    const program = g.createProgram();
    function shader(type, source) {
      const s = g.createShader(type);
      g.shaderSource(s, '#version 300 es\nprecision highp float;\n' + source);
      g.compileShader(s);
      if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw Error(g.getShaderInfoLog(s));
      g.attachShader(program, s);
      g.deleteShader(s);
    }
    shader(
      g.VERTEX_SHADER,
      `
        layout(location=0) in vec4 data;
        layout(location=1) in vec2 slope;
        uniform vec4 camera;
        uniform vec3 viewport;
        out vec4 field;
        void main(){
          vec2 p=(data.xy-camera.xy)*camera.z;
          p.y=p.y*camera.w-clamp(data.z,0.,1.)*viewport.z;
          gl_Position=vec4(p*vec2(2.,-2.)/viewport.xy,0.9-data.y/800.,1.);
          field=vec4(data.zw,slope);
        }`,
    );
    shader(
      g.FRAGMENT_SHADER,
      `
        in vec4 field;
        uniform vec3 colors[5];
        uniform float bands;
        out vec4 frag;
        void main(){
          float q=clamp(field.x,0.,1.)*4.;
          int i=min(3,int(q));
          vec3 base=mix(colors[i],colors[i+1],q-float(i));
          vec3 normal=normalize(vec3(-field.zw*19.,1.));
          float shade=dot(normal,normalize(vec3(-.6,-.6,.65)));
          float h=field.x*bands;
          float line=abs(fract(h+.5)-.5);
          float w=clamp(fwidth(h),.002,.38);
          float ink=(1.-smoothstep(.15*w,1.1*w,line))*smoothstep(.0008,.005,w);
          vec3 rgb=base*(.76+.40*shade)+vec3(.21,.26,.28)*ink;
          frag=vec4(rgb,smoothstep(.002,1.,field.y)*(.72+.18*ink));
        }`,
    );
    g.linkProgram(program);
    if (!g.getProgramParameter(program, g.LINK_STATUS)) throw Error(g.getProgramInfoLog(program));
    g.useProgram(program);
    const vbo = g.createBuffer(),
      ibo = g.createBuffer();
    g.bindBuffer(g.ARRAY_BUFFER, vbo);
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, ibo);
    for (const i of [0, 1]) {
      g.enableVertexAttribArray(i);
      g.vertexAttribPointer(i, i ? 2 : 4, g.FLOAT, false, 24, i * 16);
    }
    const uniform = (name) => g.getUniformLocation(program, name);
    const cam = uniform('camera'),
      size = uniform('viewport'),
      bands = uniform('bands'),
      colors = uniform('colors[0]');
    wxLayer.querySelector('.wxSurface')?.remove();
    canvas.className = 'wxSurface';
    wxLayer.prepend(canvas);
    let uploaded;
    return function render(ctx, m, amplitude) {
      if (g.isContextLost()) return false;
      const density = Math.min(dpr, Math.sqrt(1500000 / (W * H)));
      const w = Math.round(W * density),
        h = Math.round(H * density);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      g.viewport(0, 0, w, h);
      if (uploaded !== m) {
        g.bufferData(g.ARRAY_BUFFER, m.verts, g.STATIC_DRAW);
        g.bufferData(g.ELEMENT_ARRAY_BUFFER, m.indices, g.STATIC_DRAW);
        g.uniform3fv(
          colors,
          wxPalettes[metric].flatMap((c) => c.match(/../g).map((a) => parseInt(a, 16) / 255)),
        );
        g.uniform1f(bands, metric === 'temperature' ? 16 : 10);
        uploaded = m;
      }
      g.uniform4f(cam, S.cam.x, S.cam.y, S.cam.k, cosPitch);
      g.uniform3f(size, W, H, amplitude);
      g.enable(g.DEPTH_TEST);
      g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT);
      g.drawElements(g.TRIANGLES, m.indices.length, g.UNSIGNED_INT, 0);
      canvas.hidden = false;
      canvas.style.opacity = String(Math.min(1, pitch / 15));
      return true;
    };
  }
  const wxPalettes = {
    temperature: ['6757c6', '337bda', '1bc6c1', 'f9c453', 'f15c42'],
    wind: ['284867', '32b9b8', 'd3da65', 'ff9550', 'e34963'],
    rain: ['28445f', '39bbdf', '4077eb', '9e65e7', 'ef87d7'],
  };
  function drawWeatherField(ctx) {
    if (wxMesh?.rows !== pins || wxMesh.metric !== metric) wxMesh = weatherMesh(pins);
    const m = wxMesh,
      small = W < 550,
      fade = Math.min(1, pitch / 15);
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = fade;
    if (wxDevice === undefined) {
      try {
        wxDevice = createWeatherDevice();
      } catch (err) {
        console.warn(err);
        wxDevice = null;
      }
    }
    const surface = !wxDetail && m.indices.length && wxDevice?.(ctx, m, wxAmplitude());
    const canvas = wxLayer.querySelector('.wxSurface');
    if (canvas && !surface) canvas.hidden = true;
    const key = $('#wxMode');
    const mode = surface ? 'Show stations' : wxDetail ? 'Show surface' : 'Stations only';
    if (key.textContent !== mode) key.textContent = mode;
    wxRelief.hidden = !surface || wxMode.hidden;
    key.disabled = !wxDevice || !m.indices.length;
    const desc = $('#wxCaption');
    if (desc && !wxMode.hidden) {
      const units = metrics[metric].units;
      const title =
        (surface ? 'Estimated surface' : m.points.length ? 'Source readings' : 'No readings') + ' · ' + units;
      if (desc.textContent !== title) desc.textContent = title;
      const hint = $('#wxHint');
      const detail = surface
        ? 'Height shows ' +
          { temperature: 'temperature', wind: 'wind speed', rain: 'hourly rainfall' }[metric] +
          ' · Contours every ' +
          { temperature: 2.5, wind: 8, rain: 2 }[metric] +
          ' ' +
          units +
          ' · Fades with sparse data'
        : '';
      if (hint && hint.textContent !== detail) hint.textContent = detail;
    }
    wxLabels = [];
    if (surface && S.layers.borders) {
      ctx.save();
      const k = S.cam.k;
      ctx.translate(W / 2, H / 2);
      ctx.scale(k, k * cosPitch);
      ctx.translate(-S.cam.x, -S.cam.y);
      ctx.strokeStyle = '#e3f3ff50';
      ctx.lineWidth = 0.85 / k;
      ctx.stroke(borders);
      ctx.restore();
    }
    const occupied = [
      [0, 0, small ? 200 : 275, 94],
      [W - 70, 0, W, 260],
      [W - 330, small ? 50 : 112, W, small ? 103 : 223],
    ];
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const size = small ? 10 : 12;
    const [lo, hi] = metrics[metric].range;
    for (const r of m.points) {
      const [a, b] = projected(r);
      if (a < 0 || b < 0 || a > W || b > H - 90) continue;
      const col = '#' + wxPalettes[metric][Math.round(4 * bound((parseFloat(r.status) - lo) / (hi - lo), 0, 1))];
      if (!surface || S.cam.k > kFit * 3) {
        ctx.fillStyle = col;
        ctx.strokeStyle = '#061423';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(a, b, 2.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      if (!S.layers.names || r === selection) continue;
      const name = r.title
        .split(' · ')[0]
        .replace(/ Arpt$/, '')
        .split(' (')[0];
      if (name.length > 22) continue;
      const value = String(parseFloat(r.status)) + (metric === 'temperature' ? '°' : '');
      ctx.font = '600 ' + size + 'px Arial';
      const width = ctx.measureText(value).width + 14;
      const half = Math.max(width / 2, ctx.measureText(name).width / 2) + 5;
      if (
        a - half < 2 ||
        a + half > W ||
        b < 36 ||
        b > H - 118 ||
        occupied.some(([l, t, x, y]) => a + half > l && a - half < x && b + 15 > t && b - 29 < y)
      )
        continue;
      occupied.push([a - half - 30, b - 56, a + half + 30, b + Math.max(48, lift(r) + 8)]);
      wxLabels.push({ a, b, half, r });
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#091723da';
      ctx.fillStyle = '#f3faff';
      ctx.strokeText(name, a, b - 19);
      ctx.fillText(name, a, b - 19);
      if (surface && lift(r) > 19) {
        const z = lift(r);
        ctx.strokeStyle = '#e2f5ff8c';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(a, b + 10);
        ctx.lineTo(a, b + z);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(a, b + z, 3, 1.8, 0, 0, 2 * Math.PI);
        ctx.stroke();
      }
      ctx.fillStyle = '#091924ed';
      rr(ctx, a - width / 2, b - 10, width, 20, 5);
      ctx.fill();
      ctx.strokeStyle = '#ffffff59';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.fillText(value, a, b + 1);
    }
    ctx.restore();
  }
  const wxMode = document.createElement('button');
  wxMode.id = 'wxMode';
  wxMode.hidden = true;
  wxMode.onclick = () => {
    wxDetail = !wxDetail;
    dirty();
  };
  const wxRelief = document.createElement('button');
  wxRelief.id = 'wxRelief';
  wxRelief.hidden = true;
  wxRelief.textContent = 'Relief ×1';
  wxRelief.title = 'Adjust the vertical scale of the weather surface';
  let wxEase = null,
    wxTarget = 1;
  wxRelief.onclick = () => {
    wxTarget = wxTarget === 1 ? 1.5 : wxTarget === 1.5 ? 0.5 : 1;
    wxEase = { start: wxGain, at: performance.now() };
    wxRelief.textContent = 'Relief ×' + wxTarget;
    dirty();
  };
  $('#pitchBox').append(wxMode, wxRelief);
  function drawRecords(x) {
    x.save();
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.globalAlpha = 1;
    const drawing = ghostBin ? displayed.filter((r) => r.point) : pins;
    const ordered = view==='weather' && pitch ? [] : pitch ? drawing.slice().sort((a, b) => a.y - b.y) : drawing;
    for (const r of ordered) {
      x.globalAlpha = ghostBin && !inBin(r, ghostBin) ? 0.12 : earth.opacity(r);
      const subject = tour ? tour.current : selection;
      if (cinemaView() && subject?.point && r.id !== subject.id && distance(subject, r) > 50)
        x.globalAlpha *= 0.25;
      if (lifted && r !== lifted && !hoverPeers.has(r.id)) x.globalAlpha *= 0.42;
      const [a, b] = projected(r);
      if (a < 0 || b < 0 || a > W || b > H) continue;
      const z = lift(r);
      if (z > 1) {
        x.fillStyle = '#050a0e99';
        x.beginPath();
        x.ellipse(a, b + z, 4, 4 * cosPitch, 0, 0, Math.PI * 2);
        x.fill();
        x.fillStyle = r.color + '52';
        x.fillRect(a - 2.5, b, 5, z);
        x.fillStyle = r.color + 'b0';
        x.fillRect(a - 2, b, 1.3, z);
      }
      x.fillStyle = r.color;
      x.strokeStyle = '#101317';
      x.lineWidth = 1.1;
      x.beginPath();
      x.arc(a, b, r.closed ? 2.8 : 4.2, 0, Math.PI * 2);
      x.fill();
      x.stroke();
    }
    x.globalAlpha = 1;
    if (!cinemaView() && peek?.point && pins.includes(peek)) {
      const [a, b] = projected(peek);
      brackets(x, a, b, 34, peek.color, 2);
      x.beginPath();
      x.arc(a, b, 8, 0, Math.PI * 2);
      x.stroke();
    }
    if (!tour && selection?.point) {
      const [a, b] = projected(selection);
      brackets(x, a, b, 32, selection.color, 2);
      x.font = '600 13px Arial';
      const label = selection.title.slice(0, 33),
        width = x.measureText(label).width + 18,
        left = Math.min(W - width - 8, a + 23);
      x.fillStyle = '#242e39';
      rr(x, left, b - 15, width, 30, 6);
      x.fill();
      x.fillStyle = '#fff';
      x.fillText(label, left + 9, b + 5);
    }
    x.restore();
  }
  function recordHit(mx, my) {
    if(view==='weather' && pitch){
      const tag=wxLabels.find(t=>Math.abs(t.a-mx)<t.half && my>t.b-28 && my<t.b+11);
      if(tag)return tag.r;
    }
    let best = 100,
      item = null;
    for (const r of pins) {
      if(view==='weather' && pitch && !Number.isFinite(parseFloat(r.status)))continue;
      const [a, b] = projected(r),
        dy = my - b,
        delta = Math.min((a - mx) ** 2 + dy ** 2, view!=='weather' && dy > 0 && dy < lift(r) ? (a - mx) ** 2 + 65 : Infinity);
      if (delta <= best) {
        item = r;
        best = delta;
      }
    }
    return item;
  }
  let wxArea = '';
  const feedUrls = {
    alerts: 'https://feeds.meteoalarm.org/',
    aviation: 'https://aviationweather.gov/data/metar/',
    models: 'https://open-meteo.com/',
    bc: 'https://www.bleepingcomputer.com/feed/',
    record: 'https://therecord.media/feed',
    hn: 'https://feeds.feedburner.com/TheHackersNews',
    civil: 'https://api.ptdata.org/v1/civil-protection/occurrences/active',
    seismic:
      'https://www.seismicportal.eu/fdsnws/event/1/query?format=json&minlat=34&maxlat=72&minlon=-25&maxlon=44&limit=500',
    noaa20:
      'https://firms.modaps.eosdis.nasa.gov/data/active_fire/viirs-noaa20/csv/J1_VIIRS_C2_Europe_24h.csv',
    noaa21:
      'https://firms.modaps.eosdis.nasa.gov/data/active_fire/viirs-noaa21/csv/J2_VIIRS_C2_Europe_24h.csv',
    modis: 'https://firms.modaps.eosdis.nasa.gov/data/active_fire/modis-c6.1/csv/MODIS_C6_1_Europe_24h.csv',
    warnings: 'https://api.ipma.pt/open-data/forecast/warnings/warnings_www.json',
    stations: 'https://api.ipma.pt/open-data/observation/meteorology/stations/obs-surface.geojson',
  };
  const feedNames = {
    alerts: 'MeteoAlarm · EUMETNET',
    aviation: 'NOAA · METAR',
    models: 'Open-Meteo · City model',
    bc: 'BleepingComputer',
    record: 'The Record',
    hn: 'The Hacker News',
    civil: 'PTData · Active fires in Portugal',
    seismic: 'EMSC · Earthquakes',
    noaa20: 'NASA FIRMS · NOAA-20',
    noaa21: 'NASA FIRMS · NOAA-21',
    modis: 'NASA FIRMS · MODIS',
    stations: 'IPMA · Mainland stations',
    warnings: 'IPMA · Weather warnings',
  };
  const feedState = {},
    liveViews = ['live', 'cyber', 'thermal', 'weather'];
  const isCurrent = () => liveViews.includes(view);
  let liveSpan = 24,
    checking = false,
    refreshTimer = 0,
    liveTimer = 0,
    wake = null,
    wakeTick = 0;
  // A sleeping host (Render's free plan) answers nothing for about a minute. Tell that
  // apart from failing providers by asking the server itself, and check again sooner.
  // True only for a host that is there but not ready: no connection, a 5xx or a loading
  // page in place of 'ok'. A 4xx means no Vigia server at all, which waiting cannot fix.
  async function serverStarting() {
    try {
      const r = await fetch((window.VIGIA_API || '') + '/healthz', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (r.status >= 500) return true;
      if (!r.ok) return false;
      return (await r.text()).trim() !== 'ok';
    } catch {
      return true;
    }
  }
  function paintWake() {
    const box = $('#wake');
    window.VigiaHome?.waking(box, wake && { elapsed: Date.now() - wake.since, next: Math.max(0, wake.due - Date.now()) });
    clearInterval(wakeTick);
    if (wake && box) wakeTick = setInterval(paintWake, 1000);
  }
  function mapPoint(lon, lat) {
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || lon < -26 || lon > 61 || lat < 32 || lat > 73)
      return null;
    const [x, y] = proj(lon, lat);
    return { point: true, x, y, lon, lat };
  }
  const metUrl='https://api.met.no/weatherapi/locationforecast/2.0/documentation';
  const metTitle='MET Norway · City forecast';
  const fogosUrl = 'https://api.fogos.pt/v2/incidents/active';
  function normalizeProduct(key, body, receipt) {
    const backup = key === 'civil' && receipt.backup === 'fogos',
      norway = key === 'models' && receipt.backup === 'metno',
      url = backup ? fogosUrl : norway ? metUrl : feedUrls[key],
      source = backup ? 'Fogos.pt · Active fires in Portugal' : norway ? metTitle : feedNames[key],
      at = receipt.at;
    function add(r) {
      return { ...r, key, source, url, at };
    }
    if (['noaa20', 'noaa21', 'modis'].includes(key)) {
      const [head, ...lines] = body.trim().split(/\r?\n/),
        cols = head.split(',');
      if (
        !['latitude', 'longitude', 'acq_date', 'acq_time', 'confidence', 'satellite'].every((v) =>
          cols.includes(v),
        )
      )
        throw Error('Schema');
      return lines.flatMap((line) => {
        const values = line.split(','),
          o = Object.fromEntries(cols.map((c, i) => [c, values[i]]));
        const coords = mapPoint(Number(o.longitude), Number(o.latitude)),
          t = o.acq_time?.padStart(4, '0');
        const when = o.acq_date + 'T' + t?.slice(0, 2) + ':' + t?.slice(2) + 'Z';
        if (!coords || !Number.isFinite(Date.parse(when))) return [];
        const n = nearest(coords.x, coords.y),
          location = n && distance(n, coords) < 110 ? 'Near ' + n.name : pos(coords.lon, coords.lat);
        return [
          add({
            ...coords,
            id: [key, when, o.latitude, o.longitude].join('-'),
            when,
            kind: 'heat',
            title: location,
            subtitle: 'Thermal detection · ' + o.satellite,
            status: unit(o.frp, ' MW'),
            frp: Number(o.frp) || 0,
            sat: o.satellite,
            color: '#ff9856',
            description:
              'A satellite measured unusually high heat. This can include industrial sources. Wildfire and ongoing activity are unconfirmed.',
            fields: {
              Acquired: dateText(when),
              Location: pos(coords.lon, coords.lat),
              Satellite: o.satellite,
              Confidence: o.confidence,
              'Radiative power': unit(o.frp, ' MW'),
            },
          }),
        ];
      });
    }
    const data = JSON.parse(body);
    if (key === 'alerts' && (!Array.isArray(data.items) ||
        !Array.isArray(data.available) || !Array.isArray(data.missing) ||
        ![...data.available, ...data.missing].every(code => typeof code === 'string')))
      throw Error('Schema');
    if (key === 'alerts')
      return data.items.map((w) =>
        add({
          id: 'cap-' + w.id + '-' + w.area,
          title: w.area + ' · ' + w.country,
          country: w.country,
          when: w.when,
          until: w.until,
          kind: 'warning',
          status: w.severity,
          color: { Extreme: '#ff6962', Severe: '#ff9957', Moderate: '#ffdc80' }[w.severity] || '#98a0a9',
          subtitle: w.event,
          description:
            w.event +
            ' · ' +
            w.certainty +
            ' · MeteoAlarm / EUMETNET. Check the national warning for instructions.',
          fields: {
            Area: w.area,
            Starts: dateText(w.when),
            Ends: dateText(w.until),
            Issued: dateText(w.sent),
            Certainty: w.certainty,
            Identifier: w.id,
          },
          url: 'https://meteoalarm.org/?region=' + w.country,
        }),
      );
    if (['aviation', 'models'].includes(key))
      return data.flatMap((s) => {
        const c = mapPoint(s.lon, s.lat),
          t = s.temp;
        if (!c || !(Math.abs(Date.now() - Date.parse(s.when)) <= 3 * 3600000)) return [];
        return [
          add({
            ...c,
            id: 'wx-' + s.code,
            when: s.when,
            kind: 'station',
            country: s.country || 'ZZ',
            title: s.name + ' · ' + s.country,
            subtitle:
              (s.series ? 'Model estimate' : 'Airport · ' + s.code) + ' · ' + unit(s.wind, ' km/h wind'),
            description: s.raw || (norway ? 'MET Norway forecast · CC BY 4.0 · Updated '+dateText(s.issued)+' UTC. Wind converted to km/h.' : 'Hourly model estimate at city coordinates.'),
            status: unit(t, ' °C'),
            color:
              t == null
                ? '#98a0a9'
                : t <= 5
                  ? '#91b6ff'
                  : t < 10
                    ? '#69c8eb'
                    : t < 15
                      ? '#6cdebb'
                      : t < 20
                        ? '#ffdc80'
                        : t < 25
                          ? '#ffa36e'
                          : '#f86452',
            series: s.series,
            fields: {
              Station: s.code,
              'Valid UTC': dateText(s.when),
              Temperature: unit(s.temp, ' °C'),
              Wind: unit(s.wind, ' km/h'),
              'Rain · 1 h': unit(s.rain, ' mm'),
              Location: s.lat + ', ' + s.lon,
            },
          }),
        ];
      });
    if (key === 'seismic') {
      if (!Array.isArray(data.features)) throw Error('Schema');
      return data.features.flatMap((f) => {
        const p = f.properties,
          c = mapPoint(...f.geometry.coordinates);
        if (!c || !p.time || !Number.isFinite(Date.parse(p.time)) || p.evtype !== 'ke') return [];
        return [
          add({
            ...c,
            id: 'emsc-' + f.id,
            when: p.time,
            title: p.flynn_region.toLowerCase().replace(/\b[a-z]/g, (l) => l.toUpperCase()),
            kind: 'quake',
            subtitle: 'Earthquake · ' + unit(p.depth, ' km depth'),
            status: 'M ' + p.mag,
            mag: Number(p.mag),
            depth: Number.isFinite(+p.depth) ? +p.depth : Math.abs(+f.geometry.coordinates[2] || 10),
            color: '#88c7ff',
            description: 'Seismic event reported to EMSC. Magnitude and depth may be revised.',
            fields: {
              Origin: dateText(p.time),
              Updated: dateText(p.lastupdate),
              Magnitude: p.mag,
              Depth: unit(p.depth, ' km'),
              Agency: p.auth,
              Location: pos(c.lon, c.lat),
              Reference: f.id,
            },
          }),
        ];
      });
    }
    if (key === 'civil') {
      const generated = data?.meta?.timestamp ?? data?.meta?.generated_at ?? data?.updated_at;
      if (generated) receipt.modified = generated;
      const list = data?.data?.occurrences ?? data?.occurrences ?? data?.data ?? data;
      if (!Array.isArray(list) || list.some((o) => !(o?.nature_desc || o?.nature || o?.description)))
        throw Error('Schema');
      return list.flatMap((o) => {
        const label = o.nature_desc || o.nature || o.description || '';
        if (!/incend|fogo|forest|florest|rural|mato|veget|queima/i.test(label)) return [];
        const c = mapPoint(+(o.lon ?? o.lng ?? o.longitude ?? o.x), +(o.lat ?? o.latitude ?? o.y));
        const when = o.updated_at || o.modified_at || o.edit_date || o.started_at || o.start_date || o.date;
        return [
          add({
            ...c,
            id: 'civil-' + (o.id ?? o.occurrence_id ?? [o.municipality, when].join('-')),
            when,
            title: o.municipality || o.district || 'Portugal',
            subtitle: label,
            status: o.status || 'Listed',
            color: '#ff6868',
            kind: 'civil',
            description:
              'Listed in the active Portuguese civil-protection feed. Verify status with the reporting authority.',
            fields: {
              District: o.district,
              Started: dateText(o.started_at),
              Updated: dateText(o.updated_at),
              Location: c ? pos(c.lon, c.lat) : 'Unavailable',
            },
          }),
        ];
      });
    }
    if (key === 'warnings') {
      if (!Array.isArray(data) || !data.length || data.some((w) => !w?.awarenessLevelID))
        throw Error('Schema');
      return normalizeWarnings(data, null, at)
        .filter((w) => ['red', 'orange', 'yellow'].includes(w.level) && w.startAt && w.endAt)
        .map((w) =>
          add({
            id: w.id,
            title: w.areaName,
            when: w.startAt,
            until: w.endAt,
            status: w.level,
            kind: 'warning',
            color: LV[w.level[0]].c,
            subtitle: w.type,
            description: w.description || 'IPMA warning area. No point inferred.',
            fields: {
              Starts: dateText(w.startAt),
              Ends: dateText(w.endAt),
              Issuance: 'Not provided',
              Area: w.areaId,
            },
          }),
        );
    }
    const latest = new Map();
    for (const s of normalizeStations(data, null, at)) {
      if (s.observedAt && (!latest.has(s.id) || latest.get(s.id).observedAt < s.observedAt))
        latest.set(s.id, s);
    }
    if (!latest.size) throw Error('Empty feed');
    return [...latest.values()].map((s) => {
      const t = s.temperatureC;
      return add({
        ...mapPoint(...s.coordinate),
        id: 'station-' + s.id,
        when: s.observedAt,
        kind: 'station',
        title: s.name,
        subtitle: 'Observation · ' + unit(s.windSpeedKph, ' km/h wind'),
        status: unit(t, ' °C'),
        color:
          t == null
            ? '#98a0a9'
            : t <= 5
              ? '#91b6ff'
              : t < 10
                ? '#69c8eb'
                : t < 15
                  ? '#6cdebb'
                  : t < 20
                    ? '#ffdc80'
                    : t < 25
                      ? '#ffa36e'
                      : '#f86452',
        fields: {
          Station: s.id,
          Observed: dateText(s.observedAt),
          Temperature: unit(t, ' °C'),
          Humidity: unit(s.humidityPercent, '%'),
          Wind: unit(s.windSpeedKph, ' km/h'),
          'Rain · 1 h': unit(s.precipitationMm, ' mm'),
          Location: pos(...s.coordinate),
        },
      });
    });
  }
  const cyberKeys = ['bc', 'record', 'hn'];
  const topics = {
    incident: ['Incident', '#77d9e7'],
    extortion: ['Ransomware', '#ffbc78'],
    campaign: ['Campaign', '#bca5ff'],
  };
  function readCyber(key, body, at) {
    if (/<!DOCTYPE/i.test(body)) throw Error('RSS');
    const xml = new DOMParser().parseFromString(body, 'application/xml');
    const items = [...xml.querySelectorAll('channel > item')];
    if (xml.querySelector('parsererror') || !items.length) throw Error('RSS');
    const seen = new Set(),
      rows = [];
    let newest = 0;
    for (const i of items) {
      const read = (name) =>
        (i.querySelector(name)?.textContent || '')
          .replace(/<[^>]*>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
      const title = read('title'),
        t = Date.parse(read('pubDate'));
      if (!title || !Number.isFinite(t)) continue;
      let link;
      try {
        link = new URL(read('link'));
      } catch {
        continue;
      }
      if (
        link.origin !==
          {
            bc: 'https://www.bleepingcomputer.com',
            record: 'https://therecord.media',
            hn: 'https://thehackernews.com',
          }[key] ||
        link.username ||
        link.password
      )
        continue;
      link.hash = '';
      link.search = '';
      if (seen.has(link.href)) continue;
      seen.add(link.href);
      if (t <= Date.now()) newest = Math.max(t, newest);
      if (
        /webinar|sponsored|how to |patches|fixes|could allow|lets (?:an? |remote )?|may allow|security update|warns? (?:of|about)|advisory|sentenced|arrested|pleads guilty/i.test(
          title,
        )
      )
        continue;
      const kind = /ransomware|extortion/i.test(title)
        ? 'extortion'
        : /breach(?:ed|es)?\b|cyber[- ]?attacks?|data (?:leak|theft)|security incident|hijacked|hacked|stolen|ddos|hackers steal|compromised|hit by/i.test(
              title,
            )
          ? 'incident'
          : /campaign|phishing|hackers (?:target|exploit|use)|targets? |distributes? |spreads? |steals? |infects? |deploys? /i.test(
                title,
              )
            ? 'campaign'
            : null;
      if (!kind) continue;
      const when = new Date(t).toISOString();
      rows.push({
        id: 'press-' + link.href,
        key,
        source: feedNames[key],
        url: link.href,
        at,
        when,
        title,
        kind,
        subtitle: 'Published ' + dateText(when),
        status: topics[kind][0],
        color: topics[kind][1],
        description:
          read('description')
            .replace(/\s*\[\.\.\.\]$/, '')
            .slice(0, 480) || 'See the original report for details.',
        fields: {
          Publisher: feedNames[key],
          Published: dateText(when),
          Scope: 'Global reporting',
          Category: 'Headline match',
        },
      });
    }
    if (!seen.size) throw Error('No valid reports');
    return { rows, newest };
  }
  let cyberController, cyberPath = '';
  let cyberSpan = 24,
    cyberPublisher = '',
    cyberOpen = false;
  function skeleton(label) {
    return '<span class="sk" role="status" aria-label="' + label + '"><i></i><i></i><i></i></span>';
  }
  let kev,
    kevBusy = false,
    kevError = false,
    researchMode = 'Reports',
    watchTerms = [],
    tasks = {},
    researchRows = [],
    lastNews = null;
  try {
    const data = JSON.parse(localStorage.getItem('vigia.defence') || '{}');
    watchTerms = data.watch || [];
    tasks = data.tasks || {};
  } catch {}
  function persistResearch() {
    try {
      localStorage.setItem('vigia.defence', JSON.stringify({ watch: watchTerms, tasks }));
    } catch {
      toast('Storage unavailable · Changes only in this tab');
    }
  }
  async function catalog(force = false) {
    if (kevBusy || (!force && kev && Date.now() - Date.parse(kev.at) < 900000)) return;
    kevBusy = true;
    kevError = false;
    research();
    try {
      const r = await fetch('/api/defence', { cache: 'no-store', signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw Error();
      const v = await r.json();
      if (!v.items?.length || !v.release) throw Error();
      v.items.sort((a, b) => b.dateAdded.localeCompare(a.dateAdded));
      kev = v;
    } catch {
      kevError = true;
    } finally {
      kevBusy = false;
      research();
    }
  }
  function research() {
    if (cyberController?.ready) return;
    const box = $('#research');
    if (!box) return;
    const text = (r) =>
      [r.cveID, r.vendorProject, r.product, r.vulnerabilityName, r.title, r.description]
        .join(' ')
        .toLowerCase();
    const watches = (r) => watchTerms.some((w) => text(r).includes(w.toLowerCase()));
    const watched = researchRows.filter(watches),
      items = kev?.items || [],
      active = items.filter((r) => tasks[r.cveID]?.state && tasks[r.cveID].state !== 'Resolved');
    const modes = ['Reports', 'Advisories', 'Watchlist', 'Review queue'];
    const tab = $('#cyModes');
    tab.innerHTML = modes
      .map(
        (m, i) =>
          '<button aria-pressed="' +
          (researchMode === m) +
          '" data-research="' +
          i +
          '">' +
          m +
          ' <small>' +
          [researchRows.length, kev ? items.length : '', watched.length, active.length][i] +
          '</small></button>',
      )
      .join('');
    const go = (m) => {
      researchMode = m;
      selection = null;
      cyberOpen = false;
      route(true);
      box.replaceChildren();
      paintFeeds();
      $('#cyberBoard').scrollTop = 0;
    };
    tab.onclick = (e) => {
      const b = e.target.closest('button');
      if (b) go(modes[+b.dataset.research]);
    };
    $('#newsPane').hidden = researchMode !== 'Reports';
    box.hidden = !$('#newsPane').hidden;
    if (box.hidden) return;
    if (!$('#researchQuery')) {
      box.innerHTML =
        '<div id="intelIntro"></div><div id="watchSettings"></div><div class="cyControls"><input type="search" aria-label="Search advisories" id="researchQuery" placeholder="Vendor, product or CVE"><select id="riskScope" aria-label="Advisory filter"><option value="">All advisories</option><option value="recent">Added in 30 days</option><option value="known">Known ransomware use</option><option value="review">Open reviews</option><option value="done">Resolved</option></select></div><div id="researchResults"></div>';
      $('#researchQuery').oninput = research;
      $('#riskScope').onchange = research;
    }
    $('#intelIntro').innerHTML =
      '<div class="pair"><b>' +
      {
        Advisories: 'Known exploited vulnerabilities',
        Watchlist: 'Tracked mentions',
        'Review queue': 'Remediation reviews',
      }[researchMode] +
      '</b><button class="link" id="exportResearch">Export brief ↓</button></div><p>' +
      (kevError ? 'Update failed · <button class="link" id="retryKev">Retry</button> ' : '') +
      (kev
        ? '<a target="_blank" rel="noopener" href="https://www.cisa.gov/known-exploited-vulnerabilities-catalog">CISA KEV ↗</a> · Release ' +
          esc(dateText(kev.release)) +
          ' · ' +
          (kevError ? 'Last successful check ' : 'Checked ') +
          esc(dateText(kev.at))
        : '') +
      '</p>';
    if ($('#retryKev')) $('#retryKev').onclick = () => catalog(true);
    const watch = researchMode === 'Watchlist',
      queue = researchMode === 'Review queue';
    if (watch && !$('#watchForm')) {
      $('#watchSettings').innerHTML =
        '<form id="watchForm"><input required maxlength="60" aria-label="Watch term" placeholder="Add a vendor, sector or organisation"><button class="btn">Track term</button></form><div id="terms"></div><p>Matches in headlines, summaries and advisories. A mention alone does not establish impact. Saved on this browser.</p><div id="mentions"></div>';
      $('#watchForm').onsubmit = (e) => {
        e.preventDefault();
        const w = e.target.elements[0].value.trim();
        if (w && !watchTerms.some((t) => t.toLowerCase() === w.toLowerCase())) watchTerms.push(w);
        e.target.reset();
        persistResearch();
        research();
      };
    }
    if (watch) {
      $('#terms').innerHTML = watchTerms
        .map((t, i) => '<button class="btn" data-remove="' + i + '">' + esc(t) + ' ×</button>')
        .join('');
      $('#terms').onclick = (e) => {
        if (e.target.dataset.remove != null) {
          watchTerms.splice(+e.target.dataset.remove, 1);
          persistResearch();
          research();
        }
      };
      $('#mentions').innerHTML =
        '<b>' +
        watched.length +
        ' reports · ' +
        new Set(watched.map((r) => r.source)).size +
        ' publishers · 24 h</b>' +
        watched
          .map(
            (r, i) =>
              '<button class="mention" data-mention="' +
              i +
              '">' +
              esc(r.title) +
              ' <small>' +
              esc(r.source) +
              ' · ' +
              fmtT(Date.parse(r.when)) +
              ' UTC</small></button>',
          )
          .join('');
      $('#mentions').onclick = (e) => {
        const b = e.target.closest('[data-mention]');
        if (!b) return;
        const r = watched[+b.dataset.mention];
        $('#clearCy').click();
        cyberSpan = 24;
        go('Reports');
        focusRecord(r);
      };
    }
    const result = $('#researchResults'),
      term = $('#researchQuery').value.toLowerCase().trim(),
      scope = $('#riskScope').value;
    const list = items.filter((r) => {
      const state = tasks[r.cveID]?.state;
      return (
        (!watch || watches(r)) &&
        (!queue || state) &&
        text(r).includes(term) &&
        (!scope ||
          (scope === 'recent'
            ? Date.now() - Date.parse(r.dateAdded) < 30 * 86400000
            : scope === 'known'
              ? r.knownRansomwareCampaignUse === 'Known'
              : scope === 'done'
                ? state === 'Resolved'
                : state && state !== 'Resolved'))
      );
    });
    $('#exportResearch').disabled = !kev;
    $('#exportResearch').onclick = () => {
      const url = URL.createObjectURL(
        new Blob(
          [
            JSON.stringify(
              {
                generated: new Date(),
                release: kev.release,
                source: 'CISA KEV',
                search: term,
                scope,
                terms: watch ? watchTerms : undefined,
                articles: watch
                  ? watched.map(({ title, url, when, source }) => ({ title, url, when, source }))
                  : undefined,
                advisories: list.map((r) => ({ ...r, review: tasks[r.cveID] })),
              },
              null,
              2,
            ),
          ],
          { type: 'application/json' },
        ),
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = 'vigia-defence.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    };
    if (!kev) {
      result.innerHTML = kevBusy ? skeleton('Retrieving CISA advisories') : 'Catalogue unavailable';
      return;
    }
    if (result.querySelector('textarea:focus')) return;
    const open = result.querySelector('details[open]')?.dataset.id;
    result.innerHTML =
      '<div class="pair"><b>' +
      list.length +
      ' advisories</b><small>' +
      list.filter((r) => r.knownRansomwareCampaignUse === 'Known').length +
      ' with known ransomware use</small></div>' +
      (list.length
        ? ''
        : '<p>' +
          (queue
            ? 'Open an advisory and select Review to begin.'
            : watch && !watchTerms.length
              ? 'Add a term above to match advisories.'
              : 'No matches for this filter.') +
          '</p>');
    let n = 0;
    function more() {
      result.querySelector('#showMoreKev')?.remove();
      result.insertAdjacentHTML(
        'beforeend',
        list
          .slice(n, (n += 30))
          .map((r) => {
            const id = r.cveID,
              t = tasks[id] || {};
            const links = researchRows.filter((a) =>
              text(a)
                .split(/[^a-z0-9-]+/)
                .includes(id.toLowerCase()),
            );
            return (
              '<details class="researchCard" data-id="' +
              id +
              '" ' +
              (open === id ? 'open' : '') +
              '><summary><time>' +
              r.dateAdded +
              '</time><strong>' +
              esc(r.vendorProject) +
              ' · ' +
              esc(r.product) +
              '</strong><span>' +
              id +
              '</span><small>' +
              esc(t.state || (r.knownRansomwareCampaignUse === 'Known' ? 'Ransomware' : 'Review →')) +
              '</small></summary><section><b>' +
              esc(r.vulnerabilityName) +
              '</b><p>' +
              esc(r.requiredAction) +
              '</p><p>US federal deadline ' +
              esc(r.dueDate) +
              ' · Ransomware use ' +
              esc(r.knownRansomwareCampaignUse) +
              '</p>' +
              links
                .map(
                  (a) =>
                    '<a href="' + esc(a.url) + '" target="_blank" rel="noopener">' + esc(a.title) + ' ↗</a>',
                )
                .join('') +
              '<textarea rows="2" maxlength="1600" placeholder="Review notes · saved on this browser" aria-label="Review notes">' +
              esc(t.note || '') +
              '</textarea><div class="states">' +
              ['Review', 'In progress', 'Resolved']
                .map(
                  (s) =>
                    '<button class="btn" aria-pressed="' +
                    (t.state === s) +
                    '" data-state="' +
                    s +
                    '">' +
                    s +
                    '</button>',
                )
                .join('') +
              '<a target="_blank" rel="noopener" href="https://www.cisa.gov/known-exploited-vulnerabilities-catalog?search_api_fulltext=' +
              id +
              '">CISA record ↗</a></div></section></details>'
            );
          })
          .join('') + (n < list.length ? '<button class="btn" id="showMoreKev">Show more</button>' : ''),
      );
      if ($('#showMoreKev')) $('#showMoreKev').onclick = more;
    }
    more();
    result.oninput = (e) => {
      if (e.target.matches('textarea')) {
        const id = e.target.closest('details').dataset.id;
        tasks[id] = { state: 'Review', ...tasks[id], note: e.target.value, updated: new Date() };
        persistResearch();
      }
    };
    result.onclick = (e) => {
      if (!e.target.dataset.state) return;
      const id = e.target.closest('details').dataset.id;
      tasks[id] = { ...tasks[id], state: e.target.dataset.state, updated: new Date() };
      persistResearch();
      research();
    };
  }
  function paintCyber(all, check, bad) {
    researchRows = all;
    if (cyberOpen) researchMode = 'Reports';
    const board = $('#cyberBoard');
    if (!board.children.length) {
      researchMode = 'Reports';
      board.innerHTML = `<div id="intelHost" class="cy"></div><div id="legacyCyber"><div class="pair"><div class="over">Global coverage &nbsp; / &nbsp; UTC</div><button id="refreshNow" class="link">Refresh</button></div>
 <h1>Cyberattacks</h1><div id="feedLine"></div><nav id="cyModes"></nav><section id="research" hidden></section></div><div id="newsPane">
 <div class="pair cyHead"><b>Reports by publication time</b><div class="spans">${[6, 12, 24].map((h) => '<button data-cyspan="' + h + '">' + h + ' h</button>').join('')}</div></div>
 <div id="matrix"></div><div class="cyNote">Counts reflect articles. Coverage can overlap and publication may follow an attack by days.</div>
 <div class="cyControls"><input type="search" id="match" placeholder="Search reports" aria-label="Search cyber reports"><select aria-label="Publisher" id="cySource"><option value="">All publishers</option>${cyberKeys.map((k) => '<option value="' + k + '">' + feedNames[k] + '</option>').join('')}</select></div>
 <div class="pair cyMeta"><b id="cyCount"></b><button class="link" id="clearCy">Clear filters</button></div><div id="cyList"></div></div>`;
      $('#refreshNow').onclick = () => {
        if (!cyberController?.ready) catalog(true);
        cyberController?.refresh();
        refreshFeeds();
      };
      const reset = () => {
        selection = null;
        cyberOpen = false;
        paintFeeds();
      };
      $('#match').oninput = (e) => {
        pauseSweep();
        query = e.target.value;
        reset();
      };
      $('#cySource').onchange = (e) => {
        cyberPublisher = e.target.value;
        reset();
      };
      $('#clearCy').onclick = () => {
        cyHour = null;
        filterMode = 'all';
        $('#match').value = query = '';
        $('#cySource').value = cyberPublisher = '';
        reset();
      };
      board.onclick = (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.cyspan) {
          cyHour = null;
          cyberSpan = +b.dataset.cyspan;
          reset();
        }
        if (b.dataset.slice) {
          const [kind, i, end] = b.dataset.slice.split('|');
          if (cyHour?.i === +i && filterMode === kind) {
            cyHour = null;
            filterMode = 'all';
          } else {
            cyHour = { i: +i, anchor: +end };
            filterMode = kind;
          }
          reset();
          slide($('#cyList'));
          $('#matrix [data-slice][aria-pressed=true]')?.focus({ preventScroll: true });
        }
        if (b.dataset.topic) {
          cyHour = null;
          filterMode = filterMode === b.dataset.topic ? 'all' : b.dataset.topic;
          reset();
        }
        if (b.dataset.story != null) {
          selection = shown[+b.dataset.story];
          cyberOpen = true;
          route(!!history.state?.report);
          paintFeeds();
          slide(recordBox);
          $('#recordBack').focus({ preventScroll: true });
        }
      };
      if (window.VigiaCyber && location.protocol !== 'file:') {
        cyberController = window.VigiaCyber($('#intelHost'), {
          path: () => cyberPath, articles: () => researchRows, terms: watchTerms, tasks,
          save: persistResearch, toast,
          reports: () => cyberKeys.map(k => ({name:feedNames[k],status:health(k),checked:feedState[k]?.checked})),
          status: label => { $('#mode').textContent = label; },
          navigate: (suffix,replace) => { cyberPath = suffix; route(replace); },
          news: () => cyberOpen,
          closeArticle: () => { if (cyberOpen) {
            selection = null; cyberOpen = false;
            board.classList.remove('reading'); recordBox.innerHTML = '';
          }},
          openArticle: id => {
            cyHour=null; filterMode='all'; cyberSpan=24;
            $('#match').value=query=''; $('#cySource').value=cyberPublisher='';
            selection=researchRows.find(r=>r.id===id);cyberOpen=!!selection;
            paintFeeds();route(); if(selection) $('#recordBack')?.focus();
          },
          legacy: () => { research(); if (!kevError) catalog(); },
          catalogue: (items,feed) => { kev={items,release:feed.published,at:feed.received}; },
          attached: id => current().items.some(i=>i.id==='intel:'+id),
          attach: (r,at,clock) => {
            if (current().items.some(i=>i.id==='intel:'+r.id)) return;
            saveEvidence({id:'intel:'+r.id,title:r.title,at,when:r.date,source:r.source,
              subtitle:r.label,status:r.kind,fields:{[clock]:r.date,Reference:r.id},
              url:r.url,description:r.action},'cyber');
            save();updateBadge();toast('Added to '+current().name);
          },
          openCase: () => openDesk('cases')
        });
      }
    }
    if (!cyberController || cyberController.fallback) {
      research();
      if (!kevError) catalog();
    }
    $('#refreshNow').disabled = !cyberController?.ready && checking;
    const received = cyberKeys.filter((k) => feedStatus(k) === 'Received').length;
    $('#feedLine').textContent =
      (checking ? 'Checking publishers…' : 'Checked ' + dateText(check)) +
      ' · ' +
      received +
      '/3 feeds' +
      (bad.length ? ' · Check Sources for gaps' : '') +
      ' · Every 2 min';
    board
      .querySelectorAll('[data-cyspan]')
      .forEach((b) => b.setAttribute('aria-pressed', +b.dataset.cyspan === cyberSpan));
    const now = cyHour?.anchor || Date.now();
    const filtered = all.filter(
      (r) =>
        now >= Date.parse(r.when) &&
        now - Date.parse(r.when) < cyberSpan * hour &&
        (!cyberPublisher || r.key === cyberPublisher) &&
        fold(r.title + ' ' + r.source + ' ' + r.description).includes(fold(query)),
    );
    const usable = cyberPublisher ? feedStatus(cyberPublisher) === 'Received' : received;
    $('#matrix').innerHTML =
      Object.entries(topics)
        .map(([k, [name, color]]) => {
          const bins = Array(cyberSpan).fill(0);
          const rows = filtered.filter((r) => r.kind === k);
          for (const r of rows) bins[cyberSpan - 1 - Math.floor((now - Date.parse(r.when)) / hour)]++;
          return `<div class="cyLine" style="--tone:${color}"><button data-topic="${k}" aria-pressed="${filterMode === k}"><span>${name}</span><b>${usable ? rows.length : '—'}</b></button><span class="cyBins">${bins
            .map((n, i) => {
              const time =
                fmtT(now - (cyberSpan - i) * hour) + '–' + fmtT(now - (cyberSpan - i - 1) * hour) + ' UTC';
              return n
                ? `<button data-slice="${k}|${i}|${now}" aria-pressed="${filterMode === k && cyHour?.i === i}" title="${time} · ${n} reports" aria-label="${name} · ${time} · ${n} reports" style="--amount:${Math.min(1, 0.5 + n * 0.17)}">${n}</button>`
                : '<i></i>';
            })
            .join('')}</span></div>`;
        })
        .join('') +
      '<div class="cyAxis">' +
      [0, 0.25, 0.5, 0.75, 1]
        .map((n) => '<span>' + fmtT(now - (1 - n) * cyberSpan * hour) + '</span>')
        .join('') +
      '</div>';
    shown = filtered.filter(
      (r) =>
        (filterMode === 'all' || r.kind === filterMode) &&
        (!cyHour || cyberSpan - 1 - Math.floor((now - Date.parse(r.when)) / hour) === cyHour.i),
    );
    pins = [];
    $('#clearCy').hidden = !query && !cyberPublisher && filterMode === 'all';
    $('#cyCount').textContent = usable
      ? shown.length +
        (shown.length === 1 ? ' report' : ' reports') +
        (cyHour
          ? ' · ' +
            fmtT(now - (cyberSpan - cyHour.i) * hour) +
            '–' +
            fmtT(now - (cyberSpan - 1 - cyHour.i) * hour) +
            ' UTC'
          : ' · Newest first')
      : 'Coverage unavailable';
    const next = shown.find((r) => r.id === selection?.id);
    if (!next) cyberOpen = false;
    selection = cyberOpen ? next : null;
    board.classList.toggle('reading', cyberOpen);
    cyberController?.update();
    $('#cyList').innerHTML =
      shown
        .map(
          (r, i) =>
            `<button data-story="${i}" aria-pressed="${r === selection}" style="--tone:${r.color}"><time>${fmtT(Date.parse(r.when))}</time><span>${r.status}</span><strong>${esc(r.title)}</strong><small>${r.source}</small></button>`,
        )
        .join('') ||
      '<p>' +
        (checking
          ? skeleton('Checking feeds')
          : !usable
            ? 'No current feed available. Check Sources or try again.'
            : 'No matching reports in the available feeds.') +
        '</p>';
    if (!checking) {
      const ids = new Set(all.map((r) => r.id));
      if (lastNews)
        $('#cyList')
          .querySelectorAll('[data-story]')
          .forEach((b, i) => {
            if (!lastNews.has(shown[i].id)) b.classList.add('justIn');
          });
      lastNews = ids;
    }
    if (selection) {
      const scroll = recordBox.dataset.current === selection.id ? recordBox.scrollTop : 0;
      recordBox.dataset.current = selection.id;
      renderRecord();
      recordBox.scrollTop = scroll;
    } else
      recordBox.innerHTML =
        '<div class="sheet"><h2>Publisher coverage</h2>' +
        cyberKeys.map((k) => '<p>' + feedNames[k] + ' · ' + health(k) + '</p>').join('') +
        '</div>';
  }

  function keysFor(v = view) {
    if (v === 'cyber') return cyberKeys;
    const keys = Object.keys(feedUrls).filter((k) => !cyberKeys.includes(k));
    return v === 'weather'
      ? ['stations', 'aviation', 'models', 'warnings', 'alerts']
      : v === 'thermal'
        ? ['civil', 'noaa20', 'noaa21', 'modis']
        : keys.filter((k) => !['stations', 'aviation', 'models'].includes(k));
  }
  function stale(key) {
    const f = feedState[key];
    if (!f?.at) return true;
    if (cyberKeys.includes(key) && Date.now() - f.newest > 24 * hour) return true;
    const now = Date.now(),
      limit =
        key === 'civil'
          ? 600000
          : ['stations', 'aviation', 'models'].includes(key)
            ? 3 * hour
            : key === 'warnings'
              ? 6 * hour
              : 24 * hour;
    const expired = (date, maxAge) => {
      const age = now - Date.parse(date);
      return !Number.isFinite(age) || age > maxAge || age < -300000;
    };
    if (expired(f.at, 300000) || expired(f.modified || f.at, limit) || expired(f.serverDate || f.at, 300000))
      return true;
    if (
      ['stations', 'aviation', 'models'].includes(key) ||
      key === 'seismic' ||
      (['noaa20', 'noaa21', 'modis'].includes(key) && f.rows.length)
    )
      return !f.rows.some((r) => {
        const age = now - Date.parse(r.when);
        return age >= 0 && age <= limit;
      });
    return false;
  }
  async function requestProduct(key) {
    const options = { cache: 'no-store', credentials: 'omit' };
    let result;
    if (location.protocol !== 'file:') {
      const res = await fetch('/api/source/' + key, {
        ...options,
        credentials: 'same-origin',
        signal: AbortSignal.timeout(key === 'alerts' ? 33000 : key === 'models' ? 43000 : key === 'civil' ? 23000 : 17000),
      });
      if (!res.ok) throw Error('HTTP ' + res.status);
      result = await res.json();
    }
    if (!result && ['models', 'aviation', 'alerts'].includes(key)) throw Error('Requires server');
    if (!result) {
      const res = await fetch(feedUrls[key], { ...options, signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw Error('Unavailable');
      result = {
        at: new Date().toISOString(),
        modified: res.headers.get('Last-Modified'),
        serverDate: res.headers.get('Date'),
        body: await res.text(),
      };
    }
    if (result.unavailable) throw Error('Unavailable');
    if (cyberKeys.includes(key))
      return {
        at: result.at,
        retained: !!result.retained,
        backup: key === 'civil' && result.backup === 'fogos',
        incomplete: !!result.incomplete,
        modified: result.modified,
        serverDate: result.serverDate,
        ...readCyber(key, result.body, result.at),
      };
    const rows = normalizeProduct(key, result.body, result);
    return {
      at: result.at,
      retained: !!result.retained,
      backup: (key === 'civil' && result.backup === 'fogos') || (key === 'models' && result.backup === 'metno'),
      incomplete: !!result.incomplete,
      modified: result.modified,
      serverDate: result.serverDate,
      rows,
      coverage: key === 'alerts' ? JSON.parse(result.body).available : undefined,
      gaps: key === 'alerts' ? JSON.parse(result.body).missing : key==='models'?result.missing:undefined,
    };
  }
  // One line under each count saying what the number rests on: live data, the last
  // good copy, a backup, a confirmed empty feed or a failure.
  function tileState(kind, keys, n) {
    const states = keys.map(health);
    const age = (k) => {
      const f = feedState[k], at = Date.parse(f?.at) || f?.checked;
      if (!at) return '';
      const m = Math.max(0, Math.round((Date.now() - at) / 60000));
      return m < 1 ? 'just now' : m < 60 ? m + ' min old' : Math.round(m / 60) + ' h old';
    };
    let s, text, title;
    if (states.every((x) => x === 'Checking' || x === 'Not checked')) {
      s = 'checking'; text = 'Checking…'; title = 'Waiting for the first response';
    } else if (n == null) {
      const bad = keys.find((k) => feedState[k]?.error) || keys[0];
      s = 'off'; text = 'Unavailable';
      title = (feedState[bad]?.reason || 'No response') + '. Vigia retries automatically. A dash is not zero.';
    } else if (states.includes('Last good')) {
      const k = keys.find((x) => health(x) === 'Last good');
      s = 'kept'; text = 'Last good · ' + age(k); title = 'The latest refresh failed. Showing the last successful response.';
    } else if (states.some((x) => x === 'Unavailable' || x === 'Stale' || x === 'Partial')) {
      s = 'partial'; text = 'Partial'; title = keys.filter((k) => health(k) !== 'Received').length + ' of ' + keys.length + ' sources missing or incomplete';
    } else if (states.includes('Backup')) {
      s = 'backup'; text = kind === 'civil' ? 'Via Fogos.pt' : 'Backup source'; title = 'Primary source unavailable. Using the named backup.';
    } else if (n === 0) {
      s = 'zero'; text = 'None listed';
      title = kind === 'civil' ? 'The feed answered with no active incidents. That is not an all-clear.' : 'The feed answered with no records in this window.';
    } else {
      s = 'live'; text = 'Live'; title = 'Checked ' + age(keys[0]);
    }
    return '<em class="tileState" data-state="' + s + '" title="' + esc(title) + '">' + esc(text) + '</em>';
  }
  function feedStatus(key) {
    const f = feedState[key];
    if (!f) return checking ? 'Checking' : 'Not checked';
    if (f.error) return 'Unavailable';
    if (stale(key)) return 'Stale';
    return 'Received';
  }
  function health(key) {
    const status = feedStatus(key),
      f = feedState[key];
    if (status !== 'Received') return status;
    if (f.retained) return 'Last good';
    if (f.gaps?.length || f.incomplete) return 'Partial';
    if (f.backup) return 'Backup';
    return status;
  }
  function productReport() {
    return Object.keys(feedUrls)
      .map((k) => {
        const f = feedState[k],
          times = f?.rows?.map((r) => Date.parse(r.when)).filter(Number.isFinite) || [];
        return (
          '<div class="feedrow" data-health="' +
          health(k) +
          '"><div class="pair"><b>' +
          (f?.backup ? (k==='models'?metTitle:'Fogos.pt · Active fires in Portugal') : feedNames[k]) +
          '</b><span>' +
          health(k) +
          '</span></div><small>Checked ' +
          dateText(f?.checked) +
          '</small>' +
          (f?.backup
            ? (k==='models'?'<small>Open-Meteo unavailable · MET Norway · CC BY 4.0 · '+f.rows.length+' cities':'<small>PTData unavailable · Using Fogos.pt') +
              (f.incomplete ? ' · Partial coverage'+(f.gaps?.length?' · Missing '+esc(f.gaps.join(', ')):'') : '') +
              '</small>'
            : '') +
          (f?.retained ? '<small>Refresh failed · Retrieved ' + dateText(f.at) + '</small>' : '') +
          (f?.error ? '<small>' + esc(f.reason) + ' · Automatic retry scheduled</small>' : '') +
          (f?.modified ? '<small>Source modified ' + dateText(f.modified) + '</small>' : '') +
          (times.length && !['warnings', 'alerts'].includes(k)
            ? '<small>Newest record ' + dateText(Math.max(...times)) + '</small>'
            : k === 'alerts' && f?.coverage
              ? '<small>' +
                f.coverage.length +
                '/37 feeds · ' +
                esc(f.coverage.join(' ')) +
                (f.gaps.length ? ' · Missing ' + esc(f.gaps.join(' ')) : '') +
                '</small>'
              : '') +
          '<a href="' +
          esc(f?.backup ? (k==='models'?metUrl:fogosUrl) : feedUrls[k]) +
          '" target="_blank" rel="noopener">Provider feed</a></div>'
        );
      })
      .join('');
  }
  function currentRows() {
    const now = Date.now();
    return keysFor()
      .flatMap((k) => {
        const f = feedState[k];
        if (!f || f.error || stale(k)) return [];
        return f.rows
          .filter((r) => {
            const age = now - Date.parse(r.when);
            if (view === 'cyber') return age >= 0 && age < 24 * hour;
            if (r.kind === 'civil') return !r.when || age >= 0;
            if (r.kind === 'warning') return Date.parse(r.until) > now && (age >= 0 || view === 'weather');
            return age >= 0 && age <= (r.kind === 'station' ? 3 : liveSpan) * hour;
          })
          .map((r) =>
            r.kind === 'warning'
              ? { ...r, subtitle: r.subtitle + (Date.parse(r.when) > now ? ' · Upcoming' : ' · In force') }
              : r,
          );
      })
      .concat(
        view === 'live' && roadsFeed
          ? roadsFeed.items.filter((r) => Date.now() - Date.parse(r.when) <= liveSpan * hour)
          : [],
      )
      .sort((a, b) => {
        const rank = (r) =>
          view === 'weather' && r.kind === 'station'
            ? 0
            : r.kind === 'civil'
              ? 0
              : r.kind === 'warning'
                ? Date.parse(r.when) > now
                  ? 3
                  : 1
                : 2;
        return rank(a) - rank(b) || Date.parse(b.when) - Date.parse(a.when);
      });
  }
  const arrivalSets = {};
  let displayed = [],
    reported = {};
  let metric = 'temperature',
    ghostBin = null,
    chartAnchor = 0,
    sweepTimer = 0;
  function pauseSweep() {
    clearTimeout(sweepTimer);
    sweepTimer = 0;
    const play = $('#playReports');
    if (play) {
      play.textContent = '▶︎';
      play.setAttribute('aria-label', 'Play reported time intervals');
      play.setAttribute('aria-pressed', 'false');
    }
  }
  function advanceSweep(bins, first = false) {
    if (document.hidden || !['live', 'thermal'].includes(view) || desk.open) {
      pauseSweep();
      return;
    }
    const index = binFocus?.i ?? -1;
    const next = bins.find((b) => b.n && b.i > index) || (first ? bins.find((b) => b.n) : null);
    if (!next) {
      pauseSweep();
      return;
    }
    if (first && selection) returnFlight(470);
    archiveHome = null;
    const refocus = first || document.activeElement === $('#playReports');
    sweepTimer = setTimeout(() => advanceSweep(bins), 1300 / pace);
    binFocus = next;
    selection = peek = ghostBin = null;
    filterMode = 'all';
    query = '';
    recordBox.replaceChildren();
    recordBox.scrollTop = 0;
    paintFeeds();
    if (refocus) $('#playReports')?.focus({ preventScroll: true });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseSweep();
  });

  const metrics = {
    temperature: {
      label: 'Temp',
      field: 'Temperature',
      range: [-10, 30],
      units: '°C',
      ticks: ['≤ 5', '10', '15', '20', '≥ 25'],
    },
    wind: {
      label: 'Wind',
      field: 'Wind',
      range: [0, 80],
      units: 'km/h',
      ticks: ['0', '20', '40', '60', '≥ 80'],
    },
    rain: {
      label: 'Rain',
      field: 'Rain · 1 h',
      range: [0, 20],
      units: 'mm/h',
      ticks: ['0', '5', '10', '15', '≥ 20'],
    },
  };
  function weatherMetric(r) {
    if (r.kind !== 'station' || metric === 'temperature') return r;
    const m = metrics[metric],
      value = parseFloat(r.fields[m.field]),
      t = Math.min(1, Math.max(0, value / m.range[1]));
    const palette =
      metric === 'wind'
        ? ['#66cfd4', '#99e4a0', '#ecce60', '#ff965c', '#ff6363']
        : ['#7c91a5', '#67cdfc', '#4198fc', '#8879ff', '#cd87ff'];
    return {
      ...r,
      status: r.fields[m.field],
      subtitle: m.label + ' · ' + r.fields.Temperature,
      color: Number.isFinite(t) ? palette[Math.round(t * 4)] : '#98a0a9',
    };
  }
  let pace = 1,
    roadsFeed = null,
    roadJob = 0,
    expandedLanes = false;
  async function roadWindow() {
    const job = ++roadJob;
    if (roadsFeed) {
      roadsFeed = null;
      paintFeeds();
      return;
    }
    const [lon, lat] = unproj(S.cam.x, S.cam.y),
      origin = { x: S.cam.x, y: S.cam.y };
    const pt = lat > 36.9 && lat < 42.1 && lon > -9.6 && lon < -6.1;
    const label = lat.toFixed(2) + '°, ' + lon.toFixed(2) + '°';
    roadsFeed = { label: 'Checking road feeds…', items: [] };
    paintFeeds();
    try {
      const response = await fetch(
        '/api/ops/' + (pt ? 'traffic' : 'regional/' + lat.toFixed(4) + ',' + lon.toFixed(4)),
        { signal: AbortSignal.timeout(16000) },
      );
      if (!response.ok) throw Error();
      const d = await response.json();
      if (job !== roadJob) return;
      const checked = Date.parse(d.at);
      if (d.live !== false && !(Math.abs(Date.now() - checked) <= 300000)) throw Error();
      const source = d.source || (pt ? 'Infraestruturas de Portugal' : 'Regional traffic');
      const items = (d.live === false ? [] : d.items).flatMap((t, i) => {
        const local = mapPoint(+t.lon, +t.lat),
          time = typeof t.start === 'number' ? t.start : Date.parse(t.start);
        if (
          !local ||
          (t.end != null && !((typeof t.end === 'number' ? t.end : Date.parse(t.end)) > Date.now())) ||
          distance(origin, local) > 100 ||
          !time ||
          time > Date.now() ||
          time < Date.now() - 24 * hour
        )
          return [];
        return [
          {
            ...local,
            ends: t.end == null ? Infinity : typeof t.end === 'number' ? t.end : Date.parse(t.end),
            id: 'road-' + time + '-' + i,
            kind: 'road',
            source,
            at: d.at,
            title: t.name || t.type || 'Traffic notice',
            status: t.type || 'Notice',
            subtitle: source,
            when: new Date(time).toISOString(),
            description: t.note || 'Check authority for current access.',
            fields: { Start: dateText(time), Location: pos(t.lon, t.lat) },
            color: '#beabff',
            url: /^https:\/\//.test(d.url)
              ? d.url
              : pt ? 'https://servicos.infraestruturasdeportugal.pt/pt-pt/viajar-na-estrada/transito-em-tempo-real' : '',
          },
        ];
      });
      const suffix = ' · 100 km around ' + label;
      function expire() {
        if (job !== roadJob) return;
        const now = Date.now();
        const active = items.filter(t => t.ends > now && Date.parse(t.when) + 24 * hour > now);
        const deadline = checked + 300000;
        if (d.live === false || now >= deadline) {
          roadsFeed = { label: (d.live === false ? 'Live coverage unavailable' : 'Road snapshot expired · Reopen roads to refresh') + suffix, items: [] };
        } else {
          roadsFeed = {
            label: source + ' · ' + active.length + (active.length === 1 ? ' start' : ' starts') +
              ' in 24 h' + suffix + ' · checked ' + fmtT(checked) + ' UTC',
            items: active,
          };
          const next = active.reduce((t,r) => Math.min(t, r.ends, Date.parse(r.when) + 24 * hour), deadline);
          setTimeout(() => {
            if (job !== roadJob) return;
            expire();
            if (view === 'live') paintFeeds();
          }, Math.max(1,next - now));
        }
      }
      expire();
    } catch {
      if (job !== roadJob) return;
      roadsFeed = { label: 'Road notices unavailable near ' + label, items: [] };
    }
    if (view === 'live') paintFeeds();
  }
  function timeDeck(chart, bins, setBin, preview, rest) {
    const deck = chart.querySelector('.pulse');
    deck.className = 'chrono';
    const types = [
      ...(view === 'live' ? ['quake'] : []),
      'heat',
      ...(expandedLanes && view === 'live' ? ['warning', 'civil', ...(roadsFeed ? ['road'] : [])] : []),
    ];
    const colors = {
      quake: '#87c7ff',
      heat: '#ff9856',
      warning: '#f3d37d',
      civil: '#ff7474',
      road: '#bca5ff',
    };
    const labels = {
      heat: 'Heat',
      quake: 'Quakes',
      warning: 'Warnings',
      civil: 'Fire reports',
      road: 'Roads',
    };
    const maxima = Object.fromEntries(types.map((k) => [k, Math.max(1, ...bins.map((b) => b[k] || 0))]));
    const bar = document.createElement('div');
    bar.className = 'trackLabels';
    bar.innerHTML = types
      .map((k) => '<span style="color:' + colors[k] + '">' + labels[k] + '</span>')
      .join('');
    const grid = document.createElement('div');
    grid.className = 'trackGrid';
    grid.append(...deck.children);
    deck.append(bar, grid);
    chart.style.setProperty('--lanes', types.length);
    const line = document.createElement('i');
    line.className = 'clockNeedle';
    const point = (b) => {
      line.hidden = !b;
      if (b) line.style.left = ((b.i + 0.5) / 48) * 100 + '%';
    };
    for (const b of bins) {
      const cell = grid.children[b.i];
      cell.innerHTML = types
        .map(
          (k) =>
            '<span><i style="background:' +
            colors[k] +
            ';height:' +
            (b[k] ? Math.max(20, (b[k] / maxima[k]) * 100) : 0) +
            '%"></i></span>',
        )
        .join('');
      cell.title =
        cell.getAttribute('aria-label') + ' · ' + types.map((k) => labels[k] + ' ' + (b[k] || 0)).join(' · ');
      cell.onfocus = () => {
        preview(b);
        point(b);
      };
      cell.onblur = () => {
        rest();
        point(binFocus);
      };
    }
    grid.append(line);
    point(binFocus);
    let anchor = null,
      last = null;
    const locate = (e) => {
      const box = grid.getBoundingClientRect();
      return bins[bound(Math.floor(((e.clientX - box.left) * 48) / box.width), 0, 47)];
    };
    function scan(e) {
      if (sweepTimer) return;
      const b = locate(e);
      if (b === last) return;
      last = b;
      point(b);
      if (!anchor || anchor === b) {
        preview(b);
        return;
      }
      const i = Math.min(anchor.i, b.i),
        j = Math.max(anchor.i, b.i);
      const slice = bins.slice(i, j + 1);
      const range = {
        ...b,
        start: bins[i].start,
        end: bins[j].end,
        n: slice.reduce((n, r) => n + r.n, 0),
        first: i,
        i: j,
      };
      preview(range);
      for (const c of grid.querySelectorAll('button'))
        c.classList.toggle('scanned', +c.dataset.bin >= i && +c.dataset.bin <= j);
    }
    grid.onpointerdown = (e) => {
      pauseSweep();
      e.preventDefault();
      anchor = locate(e);
      last = null;
      grid.setPointerCapture(e.pointerId);
      scan(e);
    };
    grid.onpointermove = scan;
    grid.onpointerleave = () => {
      if (!anchor && !sweepTimer) {
        rest();
        point(binFocus);
        last = null;
      }
    };
    grid.onpointercancel = () => {
      anchor = null;
      rest();
      point(binFocus);
      grid.querySelectorAll('.scanned').forEach((el) => el.classList.remove('scanned'));
    };
    grid.onpointerup = (e) => {
      if (!anchor) return;
      scan(e);
      anchor = null;
      const value = ghostBin;
      if (value) setBin(value.i === binFocus?.i && value.first === binFocus?.first ? null : value);
    };
    if (binFocus?.first !== undefined)
      for (let i = binFocus.first; i <= binFocus.i; i++) grid.children[i].classList.add('scanned');
    const tools = document.createElement('div');
    tools.className = 'clockTools';
    tools.innerHTML =
      '<button id="earlierEvent" aria-label="Previous event">' +
      icon('prev') +
      '</button><button id="laterEvent" aria-label="Next event">' +
      icon('next') +
      '</button><button id="pace" aria-label="Playback speed">' +
      pace +
      '×</button>' +
      (view === 'live'
        ? '<button id="allLanes" aria-expanded="' +
          expandedLanes +
          '">' +
          (expandedLanes ? 'Fewer tracks' : 'More tracks') +
          '</button>'
        : '');
    chart.lastElementChild.prepend(tools);
    if (expandedLanes && view === 'live') {
      const note = document.createElement('div');
      note.className = 'trackNote';
      note.innerHTML =
        '<button id="roadTrack">' +
        (roadsFeed ? 'Remove roads' : 'Roads near map centre') +
        '</button><span>' +
        esc(roadsFeed?.label || 'Warnings by start · Fire reports by update · Current sources only') +
        '</span>';
      chart.append(note);
      $('#roadTrack').onclick = roadWindow;
    }
    if ($('#allLanes'))
      $('#allLanes').onclick = () => {
        expandedLanes = !expandedLanes;
        if (!expandedLanes) {
          roadJob++;
          roadsFeed = null;
        }
        paintFeeds();
      };
    $('#pace').onclick = (e) => {
      pace = pace === 1 ? 2 : pace === 2 ? 4 : pace === 4 ? 0.5 : 1;
      e.currentTarget.textContent = pace + '×';
    };
    const sequence = displayed
      .filter((r) => r.when && bins.some((b) => inBin(r, b)))
      .sort((a, b) => Date.parse(a.when) - Date.parse(b.when) || a.id.localeCompare(b.id));
    function step(delta) {
      const index = sequence.findIndex((r) => r.id === selection?.id);
      const target =
        index >= 0
          ? sequence[(index + delta + sequence.length) % sequence.length]
          : delta > 0
            ? sequence.find((r) => Date.parse(r.when) > (binFocus?.end || 0)) || sequence[0]
            : sequence
                .slice()
                .reverse()
                .find((r) => Date.parse(r.when) <= (binFocus?.start || Infinity)) || sequence.at(-1);
      if (!target) return;
      const bin = bins.find((b) => inBin(target, b));
      const savedHome = archiveHome,
        savedPitch = reportPitch;
      setBin(bin);
      if (savedHome) {
        archiveHome = savedHome;
        reportPitch = savedPitch;
      }
      focusRecord(target);
    }
    $('#earlierEvent').disabled = $('#laterEvent').disabled = !sequence.length;
    $('#earlierEvent').onclick = () => step(-1);
    $('#laterEvent').onclick = () => step(1);
  }

  const inBin = (r, b) =>
    (['heat', 'quake'].includes(r.kind) ||
      (expandedLanes && ['warning', 'civil', 'road'].includes(r.kind))) &&
    Date.parse(r.when) > b.start &&
    Date.parse(r.when) <= b.end;
  function buildChart(all) {
    const chart = $('#externalTime');
    if (view === 'weather') {
      const m = metrics[metric];
      chart.innerHTML =
        '<div class="pair"><b id="wxCaption">Weather points · ' +
        m.units +
        '</b><small id="wxHint"></small><div class="spans">' +
        Object.entries(metrics)
          .map(
            ([k, v]) =>
              '<button data-metric="' +
              k +
              '" aria-pressed="' +
              (k === metric) +
              '">' +
              v.label +
              '</button>',
          )
          .join('') +
        '</div></div><div class="ramp ' +
        metric +
        '"></div><div class="pair" id="wxTicks">' +
        (pitch && metric==='temperature'?['≤ −10','0','10','20','≥ 30']:m.ticks).map((n) => '<small>' + n + '</small>').join('') +
        '</div>';
      chart.querySelectorAll('button').forEach(
        (b) =>
          (b.onclick = () => {
            metric = b.dataset.metric;
            paintFeeds();
            if ($('#tilt').getAttribute('aria-pressed') === 'true') setPitch(preferredPitch, false);
            slide(recordBox);
          }),
      );
      return;
    }
    const interval = (liveSpan * hour) / 48;
    if (!binFocus) chartAnchor = Date.now();
    const bins = Array.from({ length: 48 }, (_, i) => ({
      start: chartAnchor - (48 - i) * interval,
      end: chartAnchor - (47 - i) * interval,
      n: 0,
      i,
    }));
    for (const r of all.filter(
      (r) =>
        ['quake', 'heat'].includes(r.kind) ||
        (expandedLanes && view === 'live' && ['warning', 'civil', 'road'].includes(r.kind)),
    )) {
      const i = 47 - Math.floor((chartAnchor - Date.parse(r.when)) / interval);
      if (bins[i]) {
        bins[i].n++;
        bins[i][r.kind] = (bins[i][r.kind] || 0) + 1;
      }
    }
    const max = Math.max(1, ...bins.map((b) => b.n));
    const heading = view === 'thermal' ? 'Satellite heat detections' : 'Activity · ' + liveSpan + ' h';
    const caption = (b) => fmtT(b.start) + '–' + fmtT(b.end) + ' UTC · ' + b.n + ' reports';
    chart.innerHTML =
      '<div class="pair"><div class="binHead"><button id="playReports" title="Play populated intervals" aria-label="' +
      (sweepTimer ? 'Pause playback' : 'Play reported time intervals') +
      '" aria-pressed="' +
      !!sweepTimer +
      '" ' +
      (bins.some((b) => b.n) ? '' : 'disabled') +
      '>' +
      (sweepTimer ? 'Ⅱ' : '▶︎') +
      '</button><b id="binLabel"></b></div><div class="spans">' +
      [1, 6, 24]
        .map(
          (h) => '<button data-span="' + h + '" aria-pressed="' + (h === liveSpan) + '">' + h + ' h</button>',
        )
        .join('') +
      '</div></div><div class="pulse">' +
      bins
        .map(
          (b) =>
            '<button data-bin="' +
            b.i +
            '" aria-label="' +
            caption(b) +
            '" aria-pressed="' +
            (binFocus?.i === b.i) +
            '" ' +
            (!b.n ? 'disabled' : '') +
            '><i style="height:' +
            Math.max(4, (b.n / max) * 100) +
            '%"></i></button>',
        )
        .join('') +
      '</div><div class="pair"><small>' +
      (liveSpan === 24 ? '24 h ago' : fmtT(bins[0].start)) +
      (liveSpan === 24 ? ' →' : ' UTC →') + '</small><button class="link" id="releaseBin" ' +
      (!binFocus ? 'hidden' : '') +
      '>Live ↗</button><small>' +
      fmtT(chartAnchor) +
      ' UTC</small></div>';
    const label = $('#binLabel'),
      rest = () => {
        ghostBin = null;
        label.textContent = binFocus ? caption(binFocus) : heading;
        dirty();
      };
    rest();
    function setBin(b) {
      ghostBin = null;
      spatial(null);
      pauseSweep();
      if (selection) returnFlight(470);
      archiveHome = null;
      binFocus = b;
      peek = null;
      selection = null;
      filterMode = 'all';
      query = '';
      recordBox.replaceChildren();
      recordBox.scrollTop = 0;
      paintFeeds();
      slide(recordBox);
    }
    $('#playReports').onclick = () => {
      if (sweepTimer) pauseSweep();
      else advanceSweep(bins, true);
    };
    $('#releaseBin').onclick = () => setBin(null);
    chart.querySelectorAll('[data-span]').forEach(
      (b) =>
        (b.onclick = () => {
          liveSpan = +b.dataset.span;
          setBin(null);
        }),
    );
    timeDeck(
      chart,
      bins,
      setBin,
      (b) => {
        if (!sweepTimer) {
          ghostBin = b;
          label.textContent = caption(b);
          dirty();
        }
      },
      rest,
    );
    chart.querySelectorAll('[data-bin]').forEach((el) => {
      const b = bins[+el.dataset.bin];
      el.onclick = (e) => {
        if (e.detail !== 0) return;
        setBin(binFocus?.i === b.i ? null : b);
        if (binFocus) $('#releaseBin').focus({ preventScroll: true });
      };
    });
  }

  // Keep the first visible report anchored across provider updates.
  const streams = {};
  function beginStream(rows) {
    if (!cinemaView()) return;
    const state = (streams[view] ??= { pending: new Set(), marks: new Map(), counts: {} });
    const scope = [query, filterMode, liveSpan, binFocus?.start, binFocus?.end].join('/');
    const same = scope === state.scope;
    state.scope = scope;
    if (!same) state.pending.clear();
    const first =
      same && recordBox.scrollTop > 40
        ? [...recordBox.querySelectorAll('#results .record')].find(
            (el) => el.getBoundingClientRect().bottom >= recordBox.getBoundingClientRect().top,
          )
        : null;
    state.anchor = first ? { id: first.dataset.report, y: first.getBoundingClientRect().top } : null;
    const list = new Map(
      rows.map((r) => [r.id, [r.status, r.when, r.subtitle, r.fields?.Updated].join('|')]),
    );
    if (state.last && same) {
      for (const [id, value] of list)
        if (state.last.get(id) !== value) {
          state.marks.set(id, { at: performance.now(), changed: state.last.has(id) });
          if (state.anchor || selection) state.pending.add(id);
        }
    }
    for (const id of state.pending) if (!list.has(id)) state.pending.delete(id);
    for (const [id, v] of state.marks) if (performance.now() - v.at > 6000) state.marks.delete(id);
    if (!checking || state.last) state.last = list;
    for (const b of $('#recordStats').querySelectorAll('[data-kind]')) {
      const k = b.dataset.kind,
        cell = b.querySelector('b'),
        n = +cell.textContent,
        old = state.counts[k];
      state.counts[k] = n;
      if (Number.isFinite(old) && Number.isFinite(n) && n !== old && !RM.matches) {
        const t = performance.now();
        const roll = (now) => {
          if (!cell.isConnected) return;
          const u = bound((now - t) / 460, 0, 1);
          cell.textContent = Math.round(old + (n - old) * smooth(u));
          if (u < 1) requestAnimationFrame(roll);
        };
        requestAnimationFrame(roll);
      }
      const series = Array(16).fill(0);
      for (const r of rows)
        if (k === r.kind) {
          const index = 15 - Math.floor(((Date.now() - Date.parse(r.when)) * 16) / (hour * liveSpan));
          if (index >= 0 && index < 16) series[index]++;
        }
      const max = Math.max(...series);
      if (!max) continue;
      const path = series.map((v, i) => (i ? 'L' : 'M') + i * 3 + ' ' + (15 - (13 * v) / max)).join('');
      b.insertAdjacentHTML(
        'beforeend',
        '<svg class="trend" viewBox="0 0 46 17" aria-hidden="true"><path d="' +
          path +
          '" stroke="currentColor" fill="none" stroke-width="1.5"/></svg>',
      );
      b.title = 'Report timestamps over ' + liveSpan + ' h · ' + series.join(' / ');
    }
  }
  function finishStream() {
    if (!cinemaView()) return;
    const state = streams[view],
      anchor = state.anchor;
    let pending = $('#pendingNews');
    if (!pending) {
      pending = document.createElement('button');
      pending.id = 'pendingNews';
      recordBox.prepend(pending);
      pending.onclick = () => {
        state.pending.clear();
        pending.hidden = true;
        recordBox.scrollTo({ top: 0, behavior: RM.matches ? 'instant' : 'smooth' });
      };
    }
    pending.hidden = !state.pending.size;
    pending.textContent = '↑ ' + state.pending.size + ' new or updated';
    for (const el of recordBox.querySelectorAll('#results .record')) {
      const id = el.dataset.report,
        tag = state.marks.get(id);
      if (tag) el.classList.add(tag.changed ? 'revised' : 'justIn');
      if (anchor && anchor.id === id) recordBox.scrollTop += el.getBoundingClientRect().top - anchor.y;
    }
  }
  function paintFeeds() {
    if (desk.open && $('#sourceRows')) {
      $('#sourceRows').innerHTML = productReport();
      $('#recheck').disabled = checking;
      $('#recheck').textContent = checking ? 'Refreshing…' : 'Refresh feeds';
    }
    if (!isCurrent()) return;
    const all = view === 'weather' ? currentRows().map(weatherMetric) : currentRows();
    displayed = view === 'weather' ? currentRows() : all;
    if (view === 'live' || view === 'thermal') earth.track(all);
    reported = Object.fromEntries(keysFor().map((k) => [k, feedStatus(k)]));
    const keys = keysFor(),
      bad = keys.filter((k) => ['Unavailable', 'Stale'].includes(feedStatus(k)));
    const times = keys.map((k) => feedState[k]?.checked).filter(Number.isFinite);
    const check = times.length ? Math.max(...times) : null;
    const missing = bad.length;
    const retained = keys.filter((k) => health(k) === 'Last good');
    bad.push(...keys.filter((k) => health(k) === 'Partial'), ...retained);
    const backup = keys.includes('civil') && feedStatus('civil') === 'Received' && feedState.civil?.backup;

    $('#mode').textContent = wake
      ? 'Starting'
      : checking
      ? 'Updating'
      : missing === keys.length
        ? 'Offline'
        : bad.length
          ? 'Partial'
          : 'Current';
    $('#clock').textContent = check ? fmtT(check) + ' UTC' : '';
    if (view === 'cyber') return paintCyber(all, check, bad);
    const met = view === 'weather',
      heat = view === 'thermal';
    const choices = met
      ? [
          ['station', 'Weather points'],
          ['warning', 'Warnings'],
        ]
      : heat
        ? [
            ['heat', 'Heat signals'],
            ['civil', 'Fire reports'],
          ]
        : [
            ['warning', 'Warnings'],
            ['quake', 'Quakes'],
            ['heat', 'Heat signals'],
            ['civil', 'PT fires'],
          ];
    const count = (k) =>
      all.filter((t) => t.kind === k && (!met || !wxArea || (t.country || 'PT') === wxArea)).length;
    const group = {
      station: ['stations', 'aviation', 'models'],
      warning: ['warnings', 'alerts'],
      quake: ['seismic'],
      heat: ['noaa20', 'noaa21', 'modis'],
      civil: ['civil'],
    };
    $('#recordStats').innerHTML = choices
      .map(([k, label]) => {
        const n = group[k].filter((key) => feedStatus(key) === 'Received').length;
        return (
          '<button data-kind="' +
          k +
          '" aria-pressed="' +
          (filterMode === k) +
          '"><small><i class="swatch ' +
          k +
          '"></i>' +
          label +
          '</small><b>' +
          (n ? count(k) : '—') +
          '</b>' +
          tileState(k, group[k], n ? count(k) : null) +
          '</button>'
        );
      })
      .join('');
    for (const button of $('#recordStats').children) {
      const kind = button.dataset.kind;
      const icon = {
        station: 'M10 14V5a3 3 0 0 1 6 0v9a5 5 0 1 1-6 0M13 9v9',
        warning: 'M10.4 4.5a1.8 1.8 0 0 1 3.2 0L22 19a1.5 1.5 0 0 1-1.3 2H3.3A1.5 1.5 0 0 1 2 19zM12 9v4m0 4h.01',
        heat: 'M5 21c-6-6 6-9 0-17m7 17c-6-6 6-9 0-17m7 17c-6-6 6-9 0-17',
        quake: 'M1 12h5l3-9 5 18 3-12 2 3h4',
        civil: 'M12 22c-7 0-10-8-5-14 0 3 2 4 2 4s5-5 3-10c11 9 10 20 0 20z',
      }[kind];
      const label = kind === 'heat' && view === 'live' ? 'Heat' : choices.find(([key]) => key === kind)[1];
      button.insertAdjacentHTML('beforeend', '<span aria-hidden="true" class="phoneOnly"><svg viewBox="0 0 24 24"><path d="' + icon + '"/></svg>' + label + '</span>');
    }
    $('#phoneChecked').textContent = checking ? 'Checking sources…' : check ? 'Checked ' + fmtT(check) + ' UTC' : 'Waiting for sources';
    $('#phoneTime span').textContent = met ? metrics[metric].label + ' · ' + metrics[metric].units : binFocus ? 'Selected time' : 'Activity · ' + liveSpan + ' h';
    beginStream(all);
    const choose = (k) => {
      pauseSweep();
      if (selection) returnFlight(470);
      archiveHome = null;
      binFocus = null;
      filterMode = k === filterMode ? 'all' : k;
      selection = null;
      query = '';
      recordBox.innerHTML = '';
      recordBox.scrollTop = 0;
      paintFeeds();
    };
    $('#recordStats')
      .querySelectorAll('button')
      .forEach((b) => (b.onclick = () => choose(b.dataset.kind)));
    const engineSays = answer && answer.q === query && answer.plan;
    if (answer && answer.q !== query) clearAnswer();
    if (engineSays) {
      // ranked by the engine, across every feed; only records still in the feeds are shown
      const byId = new Map(allRows().map((r) => [r.id, r]));
      shown = answer.records
        .map((h) => byId.get(h.id) && { ...byId.get(h.id), why: h.why })
        .filter((r) => r && (filterMode === 'all' || filterMode === r.kind));
    } else
      shown = all.filter(
        (r) =>
          (!met || !wxArea || (r.country || 'PT') === wxArea) &&
          (!binFocus || inBin(r, binFocus)) &&
          (filterMode === 'all' || filterMode === r.kind) &&
          fold(r.title + ' ' + r.subtitle + ' ' + r.source + ' ' + r.status + ' ' + r.id).includes(fold(query)),
      );
    pins = shown.filter((r) => r.point);
    $('#observe').disabled = !pins.length;
    if (tour) {
      tour.rows = tour.rows.map((old) => pins.find((p) => p.id === old.id)).filter(Boolean);
      if (!tour.rows.length) stopObservation();
      else if (tour.current && !tour.rows.some((p) => p.id === tour.current.id)) scene(0);
      else {
        tour.index = tour.current ? tour.rows.findIndex((p) => p.id === tour.current.id) + 1 : 0;
        tour.current = tour.rows[tour.index - 1];
        sceneText(false);
      }
    }
    syncGlobe();
    buildChart(all);
    dirty();
    if (selection) {
      const next = shown.find((r) => r.id === selection.id);
      if (next) {
        const untouched =
          cinemaView() &&
          $('#recordBack') &&
          selection.id === next.id &&
          selection.status === next.status &&
          selection.description === next.description &&
          selection.when === next.when &&
          JSON.stringify(selection.fields) === JSON.stringify(next.fields);
        selection = next;
        if (
          untouched &&
          recordBox.dataset.openId === next.id &&
          recordBox.dataset.position === shown.indexOf(next) + '/' + shown.length &&
          $('#records .titleblock h2')?.textContent === next.title
        )
          return;
        const scroll = recordBox.scrollTop;
        renderRecord();
        recordBox.scrollTop = scroll;
        return;
      }
      selection = null;
      toast('Record left the current feed or time window');
    }
    if (!$('#match')) {
      recordBox.innerHTML =
        '<div class="record-head"><div class="pair"><h2>' +
        (met ? 'European weather' : heat ? 'Satellite heat & fires' : 'Current reports') +
        '</h2><button class="link" id="refreshNow">Refresh</button></div><div id="feedLine"></div><button id="gap" class="link"></button><div id="wake" role="status" hidden></div>' + (view === 'live' ? '<div id="hero"></div>' : '') + '<input id="match" type="search" aria-label="Search current reports, or ask a question and press Enter" placeholder="Ask about a place or event · Press Enter" enterkeyhint="search"><div id="ask" hidden aria-live="polite"></div><div id="leadEvents"></div><div class="pair"><b id="resultcount"></b><button class="link" id="resetFilter">Clear filters</button></div></div><div id="results"></div>';
      $('#match').value = query;
      window.VigiaHome?.hero($('#hero'));
      paintWake();
      if (!window.VigiaEngine) {
        const input = $('#match');
        input.placeholder = 'Search reports, places or sources';
        input.setAttribute('aria-label', input.placeholder);
      }
      $('#match').oninput = (e) => {
        pauseSweep();
        query = e.target.value;
        paintFeeds();
      };
      $('#match').onkeydown = (e) => {
        if (e.key === 'Enter' && query.trim()) {
          e.preventDefault();
          askEngine(query);
        }
      };
      $('#resetFilter').onclick = () => {
        if (met && wxArea) {
          wxArea = '';
          fitView();
        }
        choose('all');
      };
      $('#refreshNow').onclick = refreshFeeds;
      $('#gap').onclick = () => openDesk('sources');
    }
    $('#refreshNow').disabled = checking;
    $('#feedLine').textContent =
      (checking ? 'Checking sources…' : 'Checked ' + dateText(check)) + ' · Every 2 min';
    $('#gap').textContent = wake
      ? ''
      : bad.length
      ? (retained.length
          ? 'Showing last good data from ' + retained.length + ' feed' + (retained.length === 1 ? '' : 's')
          : missing === keys.length
            ? 'No current feeds'
            : bad.includes('civil') && !backup
              ? 'Portugal fire reports unavailable'
              : 'Coverage incomplete') +
        (bad.length > 1 ? ' · ' + bad.length + ' feeds affected' : '') +
        ' ›'
      : '';
    if (!bad.length && backup) $('#gap').textContent = 'Portugal fire reports via Fogos.pt ›';
    $('#gap').hidden = !!wake || (!bad.length && !backup);
    $('#gap').style.color = !bad.length && backup ? '#93caff' : '';
    if (met) {
      if (!$('#wxArea'))
        $('#match').insertAdjacentHTML(
          'beforebegin',
          '<select id="wxArea" aria-label="Weather country"></select><small class="wxHint"><span id="wxCounts"></span></small>',
        );
      const countryCounts = new Map();
      for (const row of all) {
        const c = row.country || 'PT';
        countryCounts.set(c, (countryCounts.get(c) || 0) + 1);
      }
      if (wxArea && !countryCounts.has(wxArea)) countryCounts.set(wxArea, 0);
      const sel = $('#wxArea'),
        names = new Intl.DisplayNames(['en'], { type: 'region' }),
        codes = [...countryCounts.keys()]
          .filter((k) => /^[A-Z]{2}$/.test(k))
          .sort((a, b) => names.of(a).localeCompare(names.of(b)));
      const fingerprint = codes.map((k) => k + countryCounts.get(k)).join();
      if (sel.dataset.codes !== fingerprint) {
        sel.dataset.codes = fingerprint;
        sel.replaceChildren(
          new Option('All Europe', ''),
          ...codes.map((c) => new Option(names.of(c) + ' · ' + countryCounts.get(c), c)),
        );
        sel.value = wxArea;
      }
      $('#wxCounts').textContent =
        pins.filter((r) => !r.series).length +
        ' observations · ' +
        pins.filter((r) => r.series).length +
        ' model points · ' +
        (wxArea
          ? (
              wxArea === 'PT'
                ? feedStatus('warnings') === 'Received'
                : feedStatus('alerts') === 'Received' && feedState.alerts?.coverage?.includes(wxArea)
            )
            ? 'Warning feed available'
            : 'Warning coverage unverified'
          : (feedStatus('alerts') === 'Received' ? feedState.alerts.coverage.length : 0) +
            (feedStatus('warnings') === 'Received' ? 1 : 0) +
            ' warning feeds');
      if (!$('#dailyLink')) {
        $('.wxHint').insertAdjacentHTML('beforeend','<span class="fLinks"><button id="forecastLink">Warm nights <span>Forecast →</span></button><button id="dailyLink">Daily extremes <span>Archive →</span></button></span>');
        $('#forecastLink').onclick=()=>VigiaForecast.open();
        $('#dailyLink').onclick=()=>VigiaExtremes.open();
      }
      sel.onchange = () => {
        wxArea = sel.value;
        query = '';
        $('#match').value = '';
        filterMode = 'all';
        paintFeeds();
        if (!wxArea || !pins.length) return fitView();
        const xs = pins.map((r) => r.x),
          ys = pins.map((r) => r.y),
          x = Math.min(...xs),
          y = Math.min(...ys),
          dx = Math.max(...xs) - x,
          dy = Math.max(...ys) - y;
        flyTo({
          x: x + dx / 2,
          y: y + dy / 2,
          k: Math.max(kFit, Math.min(W / (dx + 45), H / (dy + 45), 10) * 0.75),
        });
      };
    }
    $('#resetFilter').hidden = !binFocus && !query && filterMode === 'all' && !(met && wxArea);
    $('#phoneCount').textContent = shown.length.toLocaleString('en-GB');
    $('#resultcount').textContent = engineSays
      ? (shown.length===30?'Top ':'') + shown.length + (shown.length === 1 ? ' answer' : ' answers') + (answer.ranking === 'words' ? ' · words and filters' : answer.ranking === 'indexing' ? ' · still indexing meaning' : ' · ranked by meaning and words')
      : shown.length +
        ' results' +
        (met ? ' · ' + (wxArea || 'Europe') : heat ? ' · Europe & Portugal' : ' · European region');
    paintAsk();
    const lead = $('#leadEvents');
    lead.innerHTML = '';
    if (!binFocus && !query && filterMode === 'all' && !met) {
      const q = pins
          .filter((r) => r.kind === 'quake')
          .sort((a, b) => parseFloat(b.status.slice(2)) - parseFloat(a.status.slice(2)))[0],
        h = pins.find((r) => r.kind === 'heat');
      for (const r of [q, h].filter(Boolean)) {
        const card = document.createElement('button');
        card.className = 'currentCard';
        card.innerHTML =
          '<canvas></canvas><small>' +
          esc(r.kind === 'heat' ? 'Latest heat signal' : 'Largest quake') +
          '</small><b>' +
          esc(r.title) +
          '</b><span>' +
          esc(r.status) +
          ' · ' +
          (Date.now() - Date.parse(r.when) < hour
            ? Math.floor((Date.now() - Date.parse(r.when)) / 60000) + ' min ago'
            : Math.floor((Date.now() - Date.parse(r.when)) / hour) + ' h ago') +
          '</span>';
        linkRow(card, r);
        card.onclick = () => focusRecord(r);
        lead.append(card);
        const c = card.querySelector('canvas'),
          x = c.getContext('2d');
        c.width = Math.round((144 * (c.clientWidth || 180)) / (c.clientHeight || 72));
        c.height = 144;
        const k = 1.65;
        x.setTransform(k, 0, 0, k, c.width / 2 - r.x * k, 72 - r.y * k);
        earth.miniature(x, r, k);
        for (const cell of cellsIn(k, r.x - c.width / (2 * k), r.y - 46, r.x + c.width / (2 * k), r.y + 46)) {
          x.fillStyle = '#36526960';
          x.fill(cell.fill);
          x.lineWidth = 0.35;
          x.strokeStyle = '#607585';
          x.stroke(cell.coast);
        }
        x.lineWidth = 0.35;
        x.strokeStyle = '#526271';
        x.stroke(borders);
        for (const item of pins) {
          if (Math.abs(item.x - r.x) > c.width / (2 * k) || Math.abs(item.y - r.y) > 44) continue;
          x.fillStyle = item.color;
          x.beginPath();
          x.arc(item.x, item.y, 1.15, 0, 7);
          x.fill();
        }
        brackets(x, r.x, r.y, 16, r.color, 1.3);
        x.beginPath();
        x.strokeStyle = r.color;
        x.lineWidth = 0.6;
        x.arc(r.x, r.y, 14, 0, Math.PI * 2);
        x.stroke();
        x.setTransform(1, 0, 0, 1, 0, 0);
        x.font = '18px system-ui';
        x.fillStyle = '#cee6fa';
        x.fillText('100 km', c.width - 78, 124);
        x.fillRect(c.width - 73, 130, (100 * k) / KMU, 2);
      }
    }
    const loaded = query ? 0 : $('#results').querySelectorAll('.record').length;
    renderRows(0);
    if (!checking) {
      const prev = arrivalSets[view];
      if (prev)
        $('#results')
          .querySelectorAll('.record')
          .forEach((el, i) => {
            if (shown[i] && !prev.has(shown[i].id)) el.classList.add('justIn');
          });
      arrivalSets[view] = new Set(all.map((r) => r.id));
    }
    for (let i = 60; i < Math.min(loaded, shown.length); i += 60) $('#results .btn')?.click();
    finishStream();
    if (!shown.length)
      $('#results').innerHTML =
        '<p>' +
        (checking
          ? skeleton('Checking provider feeds')
          : !keys.some((k) => feedStatus(k) === 'Received')
            ? 'No current sources available. Retry or inspect Sources.'
            : filterMode !== 'all' && group[filterMode].every((k) => feedStatus(k) !== 'Received')
              ? 'Source unavailable. The number of incidents is unknown.'
              : 'No matching records in the available feeds.') +
        '</p>';
  }
  // Coalesce background refreshes and avoid indexing an outgoing document.
  // Explicit searches still push their current rows immediately in askEngine.
  let pendingIndex;
  function queueIndex(){
    clearTimeout(pendingIndex);
    pendingIndex=setTimeout(()=>window.VigiaEngine?.push(allRows()),400);
  }
  window.addEventListener('pagehide',()=>clearTimeout(pendingIndex));
  window.addEventListener('pageshow',e=>{if(e.persisted)queueIndex()});
  async function refreshFeeds() {
    if (checking || !isCurrent()) return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      if (!document.hidden) refreshFeeds();
    }, 120000);
    checking = true;
    paintFeeds();
    // Bound browser fan-out so a queued request cannot time out behind other providers.
    const queue = [...new Set([...keysFor(), ...Object.keys(feedUrls)])];
    await Promise.all(
      Array.from({ length: 5 }, async () => {
        while (queue.length) {
          const k = queue.splice(
            Math.max(
              0,
              queue.findIndex((key) => keysFor().includes(key)),
            ),
            1,
          )[0];
          try {
            feedState[k] = { ...(await requestProduct(k)), checked: Date.now() };
          } catch (err) {
            const prev = feedState[k];
            const reason =
              err.name === 'TimeoutError'
                ? 'Request timed out'
                : /^HTTP [0-9]{3}$/.test(err.message)
                  ? err.message
                  : err.name === 'TypeError'
                    ? 'Connection failed'
                    : 'Invalid or missing response';
            feedState[k] =
              prev && !prev.error && !stale(k)
                ? { ...prev, retained: true, checked: Date.now() }
                : { error: true, reason, rows: [], checked: Date.now() };
          }
          if ((isCurrent() && keysFor().includes(k)) || desk.open) paintFeeds();
          if (k === 'models' && $('#lab').open) lab.sync();
        }
      }),
    );
    checking = false;
    const failed = Object.keys(feedUrls).every((k) => feedState[k]?.error);
    if (failed && location.protocol !== 'file:' && (await serverStarting())) {
      // Retry every 10 s for the first four minutes of a wake-up, then fall back to once a minute.
      const since = wake?.since || Date.now(), delay = Date.now() - since < 240000 ? 10000 : 60000;
      wake = { since, due: Date.now() + delay };
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        if (!document.hidden) refreshFeeds();
      }, delay);
    } else {
      wake = null;
      if (Object.keys(feedUrls).some((k) => feedState[k]?.error || feedState[k]?.retained)) {
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => {
          if (!document.hidden) refreshFeeds();
        }, 60000);
      }
    }
    paintWake();
    paintFeeds();
    lab.sync();
    if (answer?.q === query && !selection) window.VigiaEngine?.push(allRows());
    else queueIndex();
    if (answer?.q === query && !selection) {
      // Only a cold search without an answer needs a fresh panel. Preserve a
      // comparison, keyboard focus, scroll and camera when reports arrive.
      if (answer.early && !answer.plan) askEngine(query);
      else if (answer.plan) {
        const previous = answer;
        VigiaEngine.ask(query).then(next => {
          if (previous !== answer || query !== previous.q || !next.plan) return;
          answer = { ...previous, early: false, records: next.records, ranking: next.ranking };
          paintFeeds();
        });
      }
    }
  }
  function runFeeds() {
    clearInterval(liveTimer);
    liveTimer = setInterval(() => {
      if (document.hidden || !isCurrent()) return;
      if (checking) return;
      const next = currentRows();
      if (
        next.length !== displayed.length ||
        next.some((r, i) => r.id !== displayed[i]?.id || r.subtitle !== displayed[i]?.subtitle) ||
        keysFor().some((k) => feedStatus(k) !== reported[k])
      )
        paintFeeds();
    }, 15000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && isCurrent()) refreshFeeds();
    });
    window.addEventListener('pageshow', (e) => {
      if (e.persisted && isCurrent()) refreshFeeds();
    });
    window.addEventListener('online', refreshFeeds);
  }

  // keyboard
  addEventListener('keydown', (e) => {
    if (e.defaultPrevented || document.querySelector('#cyDossier[open]')) return;
    if (document.querySelector('#command[open]') || $('#lab').open || desk.open || !D || !$('#app').dataset.ready) return;
    if (cyberController?.ready && !cyberOpen && cyberController.key(e)) return;
    if (
      ['live', 'thermal'].includes(view) &&
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.target.closest('input,textarea,select,[contenteditable]')
    ) {
      if (e.key === 'g' || e.key === 'G') {
        e.preventDefault();
        toggleMapMode();
        return;
      }
      if (globeOn() && ['+', '=', '-', '0'].includes(e.key)) {
        e.preventDefault();
        if (e.key === '0') VigiaGlobe.home();
        else VigiaGlobe.zoom(e.key === '-' ? 0.5 : 2);
        return;
      }
    }
    if (view !== 'monitor') {
      if (
        !e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.target.closest('input,textarea,select') &&
        selection &&
        ['ArrowRight', 'ArrowLeft'].includes(e.key) &&
        $('#records').getBoundingClientRect().width &&
        getComputedStyle($('#records')).visibility === 'visible'
      ) {
        const button = $(e.key === 'ArrowRight' ? '#nextReport' : '#prevReport');
        if (button) {
          e.preventDefault();
          button.click();
          return;
        }
      }
      if (e.key === 'Escape') {
        if (sweepTimer) {
          pauseSweep();
          return;
        }
        if (binFocus && !selection) {
          $('#releaseBin')?.click();
          return;
        }
        if (view === 'cyber' && !cyberOpen) workspace('live');
        else if (selection) backRecords();
        else if (view !== 'live') workspace('live');
      }
      if (e.key === '/' && $('#match') && document.activeElement !== $('#match')) {
        e.preventDefault();
        if (document.body.classList.contains('phoneMap')) $('#phoneSearch').click();
        else $('#match').focus();
      }
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      pal.classList.contains('open') ? closePal() : openPal();
      return;
    }
    if (pal.classList.contains('open') || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
    const queue = hotspots.filter((h) => active(h) && (!S.filter || (h.level || 'obs') === S.filter)),
      cur = queue.findIndex((h) => h.id === S.sel?.id);
    if (e.key === '/') {
      e.preventDefault();
      openPal();
    } else if (e.key === 'Escape') {
      if ($('#layers').classList.contains('open')) {
        $('#layers').classList.remove('open');
      } else select(null);
    } else if (e.key === 'j' || e.key === 'J') queue.length && select(queue[(cur + 1) % queue.length], true);
    else if (e.key === 'k' || e.key === 'K')
      queue.length &&
        select(queue[(cur < 0 ? queue.length - 1 : cur - 1 + queue.length) % queue.length], true);
    else if (e.key === '+' || e.key === '=') zoomBtn(2);
    else if (e.key === '-') zoomBtn(0.5);
    else if (e.key === '0') fitView();
    else if (
      (e.key === ' ' && document.activeElement === document.body) ||
      (e.key === ' ' && document.activeElement === mapEl)
    ) {
      e.preventDefault();
      togglePlay();
    } else if (e.key === 'l' || e.key === 'L') $('#layBtn').click();
  });
}

// On small screens the map stays mounted at a constant size while the report sheet moves.
{
  const $ = (s) => document.querySelector(s);
  const body = document.body, map = $('#map'), records = $('#records');
  const media = matchMedia('(max-width: 900px), (max-width: 1000px) and (max-height: 500px)');
  const names = {live:'Monitor', thermal:'Fire & heat', weather:'Weather'};
  const handle = $('#phoneReports');
  let active = false, current, detail, startY;
  const moved = new Map();

  // Keep the original controls, bindings and state, including live satellite updates.
  function extraControls() {
    const tools = active && body.dataset.dock === 'tools';
    const globe = map.dataset.globe === 'on';
    for (const [node, marker] of moved) {
      if (!tools || (node.id === 'world') === globe) {
        marker.replaceWith(node);
        moved.delete(node);
      }
    }
    if (!tools) return;
    for (const node of document.querySelectorAll(globe ? '#globe .gorbit,#globe .gsmoke' : '#world')) {
      if (moved.has(node)) continue;
      const marker = document.createComment('map control');
      moved.set(node, marker);
      node.before(marker);
      $('#ctrl').append(node);
    }
  }
  function dock(which) {
    body.dataset.dock = which;
    $('#phoneTime').setAttribute('aria-expanded', which === 'time');
    $('#phoneTools').setAttribute('aria-expanded', which === 'tools');
    extraControls();
  }
  function sheet(open) {
    dock('');
    body.dataset.sheet = open ? 'full' : 'peek';
    handle.setAttribute('aria-expanded', open);
    records.inert = active && !open;
    map.inert = active && open;
    if (active && detail) title();
    if (!open && records.contains(document.activeElement)) handle.focus({preventScroll:true});
  }
  function title() {
    const preview = detail && body.dataset.sheet === 'peek';
    handle.querySelector('strong').textContent = preview
      ? records.querySelector('.titleblock h2')?.textContent || 'Report details'
      : detail ? 'Report details' : 'Current reports';
    $('#phoneClear').hidden = !preview;
    $('#phoneCount').hidden = !!detail;
    $('#phoneSearch').hidden = !!detail;
    $('#phoneEvent').hidden = !preview;
    $('#phoneChecked').hidden = !!preview;
  }
  function report() {
    if (!active) return;
    const back = $('#recordBack');
    const id = back && records.dataset.openId;
    const picked = id && records.dataset.preview === id;
    delete records.dataset.preview;
    if (back && id !== detail && !picked) {
      sheet(true);
      back.focus({preventScroll:true});
    }
    detail = id;
    title();
  }
  function layout() {
    const route = body.dataset.view;
    const enabled = media.matches && !!names[route] && !body.classList.contains('observing');
    if (enabled === active && route === current) return;
    current = route;
    active = enabled;
    body.classList.toggle('phoneMap', active);
    $('#phoneView').textContent = names[route] || '';
    $('#more').setAttribute('aria-label','Menu · ' + (names[route] || 'Vigia'));
    mode();
    health();
    detail = null;
    sheet(false);
    report();
  }
  function mode() {
    if (current === 'weather') {
      const tilted = $('#tilt').getAttribute('aria-pressed') === 'true';
      $('#phoneMode span').textContent = tilted ? '2D' : '3D';
      $('#phoneMode').disabled = false;
      $('#phoneMode').setAttribute('aria-label', tilted ? 'Show weather points' : 'Show 3D weather surface');
      return;
    }
    const btn = $('#mapMode');
    $('#phoneMode span').textContent = btn.textContent;
    $('#phoneMode').disabled = btn.disabled;
    $('#phoneMode').setAttribute('aria-label',btn.title);
    extraControls();
  }
  function health() {
    const label = $('#mode').textContent;
    $('#phoneStatus').textContent = label;
    $('#phoneStatus').dataset.state = label;
    $('#more').dataset.tone = { Current: 'ok', Partial: 'warn', Offline: 'bad', Starting: 'warn' }[label] || 'idle';
    $('#sources').setAttribute('aria-label',active ? 'Sources, ' + label : 'Sources');
  }
  new MutationObserver(layout).observe(body,{attributes:true,attributeFilter:['data-view','class']});
  new MutationObserver(report).observe(records,{childList:true});
  new MutationObserver(mode).observe($('#tilt'),{attributes:true,attributeFilter:['aria-pressed']});
  new MutationObserver(mode).observe(map,{attributes:true,attributeFilter:['data-globe']});
  new MutationObserver(mode).observe($('#mapMode'),{childList:true,attributes:true,attributeFilter:['disabled']});
  new MutationObserver(health).observe($('#mode'),{childList:true});
  media.addEventListener('change',layout);
  layout();
  mode();
  health();
  handle.onclick = () => sheet(body.dataset.sheet !== 'full');
  handle.onpointerdown = (e) => {
    startY = e.clientY;
    handle.setPointerCapture(e.pointerId);
  };
  handle.onpointerup = (e) => {
    const delta = e.clientY - startY;
    if (Math.abs(delta) < 14) return;
    sheet(delta < 0);
    // Suppress only the synthetic click following this swipe.
    const suppress = (click) => click.stopImmediatePropagation();
    handle.addEventListener('click', suppress, {capture:true,once:true});
    setTimeout(() => handle.removeEventListener('click',suppress,true),300);
  };
  $('#phoneClear').onclick = () => {
    $('#recordBack')?.click();
    handle.focus({preventScroll:true});
  };
  records.addEventListener('click',e => {
    if (active && e.target.closest('.gwaves button')) sheet(false);
  });
  $('#phoneSearch').onclick = () => {
    sheet(true);
    records.scrollTop = 0;
    $('#match')?.focus({preventScroll:true});
  };
  $('#phoneMode').onclick = () => {
    dock('');
    $(current === 'weather' ? '#tilt' : '#mapMode').click();
  };
  $('#phoneTime').onclick = () => dock(body.dataset.dock === 'time' ? '' : 'time');
  $('#phoneTools').onclick = () => dock(body.dataset.dock === 'tools' ? '' : 'tools');
  map.addEventListener('pointerdown',(e) => {
    if (active && body.dataset.dock && !e.target.closest('#phoneBar,#externalTime,#ctrl')) dock('');
  },true);
  $('#ctrl').addEventListener('click',(e) => {
    if (active && e.target.closest('#zfit,.gorbit ol button')) dock('');
  });
  document.addEventListener('keydown',(e) => {
    if (!active || $('dialog[open]') || e.key !== 'Escape') return;
    if (body.dataset.dock) {
      $(body.dataset.dock === 'tools' ? '#phoneTools' : '#phoneTime').focus();
      dock('');
    } else if (body.dataset.sheet === 'full' && !$('#recordBack') && !$('#match')?.value) sheet(false);
    else return;
    e.stopImmediatePropagation();
  },true);
}
