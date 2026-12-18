/* Modelled smoke plumes: particles released at heat detections and carried by the
   850 hPa wind grid from Open-Meteo. A screening picture, not an air-quality observation. */
(() => {
  'use strict';
  const SPEED = 1200, // simulated seconds per real second (20 min/s)
    LIFE = 10 * 3600, // particle lifetime, simulated seconds
    K = 8000, // horizontal eddy diffusivity, m²/s
    M_PER_DEG = 111195;
  const D2R = Math.PI / 180;

  // Bilinear wind [u, v] in m/s at a point; null outside the grid or where a corner is missing.
  function sample(f, lon, lat) {
    const g = f.grid,
      x = (lon - g.lon0) / g.step,
      y = (lat - g.lat0) / g.step;
    if (!(x >= 0 && y >= 0 && x <= g.nlon - 1 && y <= g.nlat - 1)) return null;
    const i = Math.min(g.nlon - 2, Math.floor(x)),
      j = Math.min(g.nlat - 2, Math.floor(y)),
      fx = x - i,
      fy = y - j;
    const k00 = j * g.nlon + i,
      k10 = k00 + 1,
      k01 = k00 + g.nlon,
      k11 = k01 + 1;
    const u = [f.u[k00], f.u[k10], f.u[k01], f.u[k11]],
      v = [f.v[k00], f.v[k10], f.v[k01], f.v[k11]];
    if (u.some((a) => a == null) || v.some((a) => a == null)) return null;
    const mix = (a) => (a[0] * (1 - fx) + a[1] * fx) * (1 - fy) + (a[2] * (1 - fx) + a[3] * fx) * fy;
    return [mix(u), mix(v)];
  }
  // The hour of the payload closest to `date`.
  function field(payload, date = new Date()) {
    if (!payload?.grid || !payload.times?.length) return null;
    let best = 0,
      bd = Infinity;
    payload.times.forEach((t, i) => {
      const d = Math.abs(Date.parse(t + (t.endsWith('Z') ? '' : 'Z')) - date);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    if (bd > 90 * 60000) return null;
    return { grid: payload.grid, u: payload.u[best], v: payload.v[best], time: payload.times[best], source: payload.source, level: payload.level };
  }
  // Detections merged into 0.1° clusters, strongest first.
  function sources(rows) {
    const m = new Map();
    for (const r of rows) {
      if (!['heat', 'civil'].includes(r.kind) || !Number.isFinite(r.lon) || !Number.isFinite(r.lat)) continue;
      const key = Math.round(r.lon * 10) + ',' + Math.round(r.lat * 10),
        frp = r.kind === 'heat' ? Math.max(1, +r.frp || 5) : 30,
        c = m.get(key) || { lon: 0, lat: 0, frp: 0, n: 0 };
      c.lon += r.lon;
      c.lat += r.lat;
      c.frp += frp;
      c.n++;
      m.set(key, c);
    }
    return [...m.values()]
      .map((c) => ({ lon: c.lon / c.n, lat: c.lat / c.n, frp: c.frp }))
      .sort((a, b) => b.frp - a.frp)
      .slice(0, 300);
  }

  class Plumes {
    constructor(max) {
      this.max = max;
      this.lon = new Float32Array(max);
      this.lat = new Float32Array(max);
      this.age = new Float32Array(max);
      this.src = new Uint16Array(max);
      this.n = 0;
      this.acc = [];
      this.src0 = [];
      this.seed = 7;
    }
    rnd() {
      this.seed = (this.seed * 16807) % 2147483647;
      return (this.seed - 1) / 2147483646;
    }
    gauss() {
      return Math.sqrt(-2 * Math.log(this.rnd() + 1e-9)) * Math.cos(2 * Math.PI * this.rnd());
    }
    setSources(list) {
      this.src0 = list;
      this.acc = list.map(() => this.rnd());
      const w = list.map((s) => Math.sqrt(s.frp)),
        sum = w.reduce((a, b) => a + b, 0) || 1;
      // steady state holds about 85% of the budget
      this.rate = list.map((s, i) => ((0.85 * this.max) / LIFE) * (w[i] / sum));
      this.n = Math.min(this.n, this.max);
      for (let i = 0; i < this.n; i++) if (this.src[i] >= list.length) this.age[i] = LIFE;
    }
    step(f, dt) {
      if (!f) return;
      const { lon, lat, age, src } = this,
        sig = Math.sqrt(2 * K * dt) / M_PER_DEG;
      for (let s = 0; s < this.src0.length; s++) {
        this.acc[s] += this.rate[s] * dt;
        while (this.acc[s] >= 1 && this.n < this.max) {
          this.acc[s] -= 1;
          const k = this.n++;
          lon[k] = this.src0[s].lon + this.gauss() * 0.015;
          lat[k] = this.src0[s].lat + this.gauss() * 0.01;
          age[k] = this.rnd() * dt;
          src[k] = s;
        }
        if (this.acc[s] > 1) this.acc[s] = 1;
      }
      for (let i = 0; i < this.n; i++) {
        let w = sample(f, lon[i], lat[i]),
          ok = !!w;
        if (ok) {
          // midpoint step
          const c = Math.cos(lat[i] * D2R),
            mlon = lon[i] + (w[0] * dt * 0.5) / (M_PER_DEG * c),
            mlat = lat[i] + (w[1] * dt * 0.5) / M_PER_DEG,
            w2 = sample(f, mlon, mlat);
          if (w2) w = w2;
          const cm = Math.cos(lat[i] * D2R);
          lon[i] += (w[0] * dt) / (M_PER_DEG * cm) + (this.gauss() * sig) / cm;
          lat[i] += (w[1] * dt) / M_PER_DEG + this.gauss() * sig;
          age[i] += dt;
          ok = age[i] < LIFE && sample(f, lon[i], lat[i]) !== null;
        }
        if (!ok) {
          // retire by moving the last particle into this slot
          const j = --this.n;
          lon[i] = lon[j];
          lat[i] = lat[j];
          age[i] = age[j];
          src[i] = src[j];
          i--;
        }
      }
    }
  }
  function simulate({ field: f, sources: list, hours = 10, max = 4000, dt = 120 }) {
    const p = new Plumes(max);
    p.setSources(list);
    for (let t = 0; t < hours * 3600; t += dt) p.step(f, dt);
    return Array.from({ length: p.n }, (_, i) => ({ lon: p.lon[i], lat: p.lat[i], age: p.age[i] / LIFE }));
  }
  window.VigiaSmoke = { sample, field, sources, simulate, Plumes, SPEED, LIFE };

  if (!window.VigiaGlobe) return;
  VigiaGlobe.use('smoke', (c) => {
    const T = c.THREE;
    const max = c.soft() ? 4000 : 16000;
    let P = new Plumes(max);
    let payload = null,
      f = null,
      state = 'loading',
      lastTag = 0,
      preparing = false;
    const pos = new Float32Array(max * 3),
      ages = new Float32Array(max);
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage));
    geo.setAttribute('age', new T.BufferAttribute(ages, 1).setUsage(T.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    const mat = new T.ShaderMaterial({
      uniforms: { pr: { value: 1 }, kpp: { value: 7 }, sun: { value: new T.Vector3(1, 0, 0) }, eye: { value: c.eye } },
      vertexShader: `attribute float age; uniform float pr; uniform float kpp; uniform vec3 sun; uniform vec3 eye;
        varying float va; varying float vl;
        void main(){ vec3 n=normalize(position);
          float km=5.+42.*sqrt(age);
          gl_PointSize=clamp(km/kpp,2.4,56.)*pr;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
          if(dot(n,eye-position)<0.) gl_Position=vec4(2.,2.,2.,1.);
          vl=smoothstep(-.15,.3,dot(n,sun));
          va=pow(1.-age,1.4)*smoothstep(0.,.03,age)*mix(.34,.16,clamp(km/kpp/30.,0.,1.)); }`,
      fragmentShader: `varying float va; varying float vl;
        void main(){ float d=length(gl_PointCoord-.5)*2.; float a=va*(1.-smoothstep(.2,1.,d)); if(a<.004) discard;
          gl_FragColor=vec4(mix(vec3(.36,.33,.31),vec3(.86,.82,.76),vl),a); }`,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    });
    const pts = new T.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 5;
    c.scene.add(pts);
    const status = document.createElement('p');
    status.className = 'gsmoke gblock';
    status.textContent = 'Plumes: loading wind';
    c.hud.append(status);
    const tags = [];
    let tagRows = [];

    function paintStatus() {
      if (state === 'unavailable') {
        status.innerHTML = '<i></i>Plumes off · Wind unavailable';
        status.title = 'The 850 hPa wind grid could not be loaded from either forecast provider.';
        return;
      }
      if (!f) return;
      if (preparing) {
        status.textContent = 'Calculating plume paths · 850 hPa wind';
        status.title = 'Paths will appear when wind transport has been calculated for the selected heat detections.';
        return;
      }
      const n = P.src0.length;
      status.innerHTML =
        '<i></i>' +
        (n ? 'Modelled plumes from ' + n + ' heat clusters' : 'No heat detections to model') +
        ' · 850 hPa wind ' +
        String(f.time).slice(11, 16) +
        ' UTC, ' + (f.source === 'NOAA GFS' ? f.source : 'Open-Meteo');
      status.title =
        'Particles are released at each heat detection in proportion to its radiative power and carried by the forecast wind at about 1.5 km. This is a screening picture, not a smoke or air-quality observation.';
    }
    async function start() {
      try {
        payload = await c.fetchJSON('/api/wind');
        f = field(payload);
        state = f ? 'ready' : 'unavailable';
      } catch {
        state = 'unavailable';
      }
      // Refresh on the forecast clock. A report opened at hh:59 must not
      // keep the previous wind slice in view for another hour.
      const next = 3600000 - Date.now() % 3600000 + 1000;
      setTimeout(start, state === 'ready' ? next : Math.min(next, 300000));
      paintStatus();
      setSources(c.records());
      c.request();
    }
    let warmup = 0, signature;
    function setSources(rows) {
      const next = state === 'ready' ? sources(rows) : [];
      const key = JSON.stringify([f?.time, next]);
      if (key === signature) return;
      signature = key;
      // Filtering or a new wind field invalidates earlier particle positions.
      warmup++;
      preparing = next.length > 0;
      P.n = 0;
      tagRows = [];
      lastTag = -Infinity;
      for (const t of tags) t.hidden = true;
      geo.setDrawRange(0, 0);
      P.setSources([]);
      paintStatus();
      if (preparing) prewarm(next);
    }
    // Ten hours of history, in slices so the page stays responsive.
    function prewarm(next) {
      // Build off-screen. A render during a yield must never advance a
      // partial field or label a city before the integral has finished.
      const pending = new Plumes(max);
      pending.setSources(next);
      const wind = f;
      const version = warmup;
      let left = (LIFE * 0.95) / 180;
      const slice = () => {
        if (version !== warmup) return;
        const t = performance.now();
        while (left > 0 && performance.now() - t < 7) {
          pending.step(wind, 180);
          left--;
        }
        if (left > 0) setTimeout(slice, 0);
        else {
          P = pending;
          preparing = false;
          paintStatus();
          c.request();
        }
      };
      slice();
    }
    function upload() {
      const n = P.n;
      for (let i = 0; i < n; i++) {
        const v = c.toVec(P.lon[i], P.lat[i], 1.004);
        pos[i * 3] = v[0];
        pos[i * 3 + 1] = v[1];
        pos[i * 3 + 2] = v[2];
        ages[i] = P.age[i] / LIFE;
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.age.needsUpdate = true;
      geo.attributes.position.clearUpdateRanges();
      geo.attributes.position.addUpdateRange(0, n * 3);
      geo.attributes.age.clearUpdateRanges();
      geo.attributes.age.addUpdateRange(0, n);
      geo.setDrawRange(0, n);
    }
    function tagCities(now) {
      if (now - lastTag < 2000) return;
      lastTag = now;
      const bins = new Map();
      for (let i = 0; i < P.n; i++) {
        const k = Math.round(P.lon[i] * 4) + ',' + Math.round(P.lat[i] * 4);
        bins.set(k, (bins.get(k) || 0) + 1);
      }
      const found = [];
      for (const pl of c.places) {
        if (pl.pop < 150000 || !sample(f, pl.lon, pl.lat)) continue;
        const bx = Math.round(pl.lon * 4),
          by = Math.round(pl.lat * 4);
        let n = 0;
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) n += bins.get(bx + dx + ',' + (by + dy)) || 0;
        if (n >= 25) found.push({ pl, n });
      }
      tagRows = found.sort((a, b) => b.n - a.n).slice(0, 3);
      while (tags.length < tagRows.length) {
        const t = document.createElement('div');
        t.className = 'gplume';
        t.hidden = true;
        c.hud.append(t);
        tags.push(t);
      }
      tags.forEach((t, i) => {
        const r = tagRows[i];
        if (r) t.textContent = 'Modelled plume over ' + r.pl.name;
      });
    }
    start();
    return {
      records(rows) {
        if (state === 'ready') setSources(rows);
      },
      frame(now, dt) {
        if (state !== 'ready' || !P.src0.length) {
          geo.setDrawRange(0, 0);
          return 0;
        }
        const v = c.view();
        mat.uniforms.pr.value = c.pixelRatio();
        mat.uniforms.kpp.value = (2 * v.h * Math.tan((15 * Math.PI) / 180) * 6371) / Math.max(1, v.H);
        mat.uniforms.sun.value.set(...c.sunDir);
        if (!c.rm()) P.step(f, Math.min(dt, 50) / 1000 * SPEED);
        upload();
        tagCities(now);
        return c.rm() ? 0 : 30;
      },
      after() {
        tags.forEach((t, i) => {
          const r = tagRows[i],
            s = r && c.screenOf(r.pl.lon, r.pl.lat);
          if (s) c.label(t, s[0], s[1], { dx: -6, w: 7.8 * t.textContent.length + 32, h: 22, prio: 10 });
        });
      },
      probe() {
        let dl = 0,
          da = 0;
        for (let i = 0; i < P.n; i++) {
          const s = P.src0[P.src[i]];
          if (!s) continue;
          dl += P.lon[i] - s.lon;
          da += P.lat[i] - s.lat;
        }
        return { particles: state === 'ready' ? P.n : 0, smokeDrift: P.n ? [dl / P.n, da / P.n] : [0, 0] };
      },
    };
  });
})();
