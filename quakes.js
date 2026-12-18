/* Earthquakes as waves: P and S fronts spreading from EMSC hypocentres at uniform crustal
   speeds, countdowns for nearby cities, and a raised cross-section through the crust. */
(() => {
  'use strict';
  const VP = 6.0,
    VS = 3.5, // km/s, uniform crustal speeds
    R_KM = 6371,
    EXAG = 6; // vertical exaggeration of the section

  const gc = (a, b, c, d) => window.VigiaGlobe.math.gcDist(a, b, c, d);
  // Nearest cities of 100 000 people or more within maxKm, with hypocentral arrival times in seconds.
  function arrivals(q, places, maxKm = 800, n = 6) {
    const z = Math.max(0, +q.depth || 0);
    return places
      .filter((p) => p.pop >= 100000)
      .map((p) => ({ p, km: gc(q.lon, q.lat, p.lon, p.lat) }))
      .filter((o) => o.km <= maxKm)
      .sort((a, b) => a.km - b.km)
      .slice(0, n)
      .map(({ p, km }) => {
        const h = Math.hypot(km, z);
        return { name: p.name, country: p.country, lon: p.lon, lat: p.lat, km, p: h / VP, s: h / VS };
      });
  }
  window.VigiaQuakes = { VP, VS, arrivals, EXAG };

  if (!window.VigiaGlobe) return;
  VigiaGlobe.use('quakes', (c) => {
    const T = c.THREE,
      m = c.math,
      esc = (t) => String(t).replace(/[&<>"]/g, (k) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[k]);
    let run = null,
      autoReplays = 0,
      autoDone = false;

    // wave cap: a spherical cap around the epicentre; the shader draws the fronts by distance
    const capMat = new T.ShaderMaterial({
      uniforms: { rp: { value: 0 }, rs: { value: 0 }, w: { value: 20 }, fade: { value: 1 } },
      vertexShader: `attribute float d; varying float vd; void main(){ vd=d; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform float rp, rs, w, fade; varying float vd;
        void main(){
          float amp=1./sqrt(1.+vd/60.);
          float p=exp(-pow((vd-rp)/w,2.))*amp*.85;
          float s=exp(-pow((vd-rs)/(w*1.4),2.))*amp*1.1;
          float inside=step(vd,rs)*.07*amp;
          vec3 col=vec3(.78,.9,1.)*p+vec3(1.,.66,.28)*(s+inside);
          float a=clamp(max(max(p,s),inside),0.,1.)*fade;
          if(a<.01) discard; gl_FragColor=vec4(col/max(.001,max(max(p,s),inside)),a); }`,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
    });
    const cap = new T.Mesh(new T.BufferGeometry(), capMat);
    cap.renderOrder = 4;
    cap.visible = false;
    c.scene.add(cap);
    function buildCap(q, maxKm) {
      const rings = 64,
        segs = 128,
        pos = [],
        d = [],
        idx = [];
      for (let i = 0; i <= rings; i++) {
        const km = (i / rings) * maxKm;
        for (let j = 0; j < segs; j++) {
          const [lo, la] = i ? m.destination(q.lon, q.lat, (j / segs) * 360, km) : [q.lon, q.lat];
          pos.push(...c.toVec(lo, la, 1.0009));
          d.push(km);
        }
      }
      for (let i = 0; i < rings; i++)
        for (let j = 0; j < segs; j++) {
          const a = i * segs + j,
            b = i * segs + ((j + 1) % segs),
            e = a + segs,
            f = b + segs;
          idx.push(a, e, b, b, e, f);
        }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('d', new T.Float32BufferAttribute(d, 1));
      g.setIndex(idx);
      cap.geometry.dispose();
      cap.geometry = g;
    }

    // raised section: a wall standing on the great circle; its top edge is the surface, its foot the deepest level
    const secMat = new T.ShaderMaterial({
      uniforms: { tp: { value: 0 }, ts: { value: 0 }, depth: { value: 10 }, dmax: { value: 45 } },
      vertexShader: `attribute vec2 sz; varying vec2 v; void main(){ v=sz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform float tp, ts, depth, dmax; varying vec2 v;
        void main(){
          float s=v.x, z=v.y;
          vec3 col = z<12. ? vec3(.24,.21,.18) : z<30. ? vec3(.18,.17,.17) : vec3(.13,.11,.12);
          float a=.86;
          col+=vec3(.5)*(1.-smoothstep(0.,.9,abs(z-30.)))*step(.5,fract(s/24.));
          col=mix(col,vec3(.92),1.-smoothstep(0.,.7,z));
          float r=length(vec2(s,z-depth));
          col+=vec3(.78,.9,1.)*exp(-pow((r-tp)/3.5,2.))*.9;
          col+=vec3(1.,.66,.28)*exp(-pow((r-ts)/4.5,2.))*1.1;
          col=mix(col,vec3(1.,.42,.2),1.-smoothstep(1.6,3.,length(vec2(s/3.,(z-depth)))));
          float edge=max(smoothstep(dmax-1.2,dmax,z),0.);
          gl_FragColor=vec4(col,a*(1.-edge*.6)); }`,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
    });
    const sec = new T.Mesh(new T.BufferGeometry(), secMat);
    sec.renderOrder = 8;
    sec.visible = false;
    c.scene.add(sec);
    const secLabel = document.createElement('div');
    secLabel.className = 'gseclabel';
    secLabel.hidden = true;
    c.hud.append(secLabel);
    let secTop = null;
    function buildSection(q, toward) {
      const z = Math.max(0, +q.depth || 0),
        dmax = Math.max(45, 1.6 * z),
        L = Math.max(250, Math.min(600, (toward?.km || 250) * 1.35)),
        brg = toward ? m.bearing(q.lon, q.lat, toward.lon, toward.lat) : 90,
        n = 96,
        pos = [],
        sz = [],
        idx = [];
      const top = 1 + (dmax * EXAG) / R_KM;
      for (let i = 0; i <= n; i++) {
        const s = -L + (2 * L * i) / n,
          [lo, la] = m.destination(q.lon, q.lat, s < 0 ? brg + 180 : brg, Math.abs(s));
        pos.push(...c.toVec(lo, la, 1.0013), ...c.toVec(lo, la, top));
        sz.push(s, dmax, s, 0);
        if (i < n) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3);
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('sz', new T.Float32BufferAttribute(sz, 2));
      g.setIndex(idx);
      sec.geometry.dispose();
      sec.geometry = g;
      secMat.uniforms.depth.value = z;
      secMat.uniforms.dmax.value = dmax;
      const end = m.destination(q.lon, q.lat, brg, L);
      secTop = { lon: end[0], lat: end[1], r: top };
      secLabel.textContent = 'Section · depth ×' + EXAG + ' · Moho about 30 km · hypocentre ' + Math.round(z) + ' km';
    }

    const chip = document.createElement('div');
    chip.className = 'greplay gblock';
    chip.hidden = true;
    chip.setAttribute('role', 'status');
    chip.innerHTML = '<span></span><button type="button" class="gstop">Stop</button>';
    c.hud.append(chip);
    chip.querySelector('button').onclick = () => stop();
    let counts = [];

    function start(row, speed = 10, opts = {}) {
      if (!row || !Number.isFinite(row.lon)) return;
      stop();
      const cities = arrivals(row, c.places);
      const far = cities.length ? cities[cities.length - 1].s : 0;
      const dur = Math.max(90, Math.min(240, far + 12));
      run = { q: row, cities, t0: performance.now(), speed, dur, section: !!opts.section, auto: !!opts.auto };
      buildCap(row, VP * dur * 1.02);
      cap.visible = true;
      if (run.section) {
        buildSection(row, cities[0]);
        sec.visible = true;
      }
      counts = cities.map((ct) => {
        const el = document.createElement('div');
        el.className = 'gcount';
        el.hidden = true;
        el.innerHTML = '<b>' + esc(ct.name) + '</b><span></span>';
        c.hud.append(el);
        return { ct, el, hit: false };
      });
      chip.hidden = false;
      c.request();
    }
    function stop() {
      run = null;
      cap.visible = false;
      sec.visible = false;
      chip.hidden = true;
      counts.forEach((k) => k.el.remove());
      counts = [];
      c.request();
    }
    VigiaGlobe.replay = (id, speed = 10) => {
      const row = c.records().find((r) => r.id === id);
      if (!row) return false;
      start(row, speed, { section: true });
      c.flyTo({ lon: row.lon, lat: row.lat - 1.2, h: 0.5, tilt: 50 }, 1500);
      return true;
    };
    VigiaGlobe.stopReplay = stop;

    const fmtS = (s) => (s < 10 ? s.toFixed(1) : Math.round(s)) + ' s';
    return {
      landed() {
        if (autoDone || c.rm() || document.body.classList.contains('phoneMap')) return;
        autoDone = true;
        const day = Date.now() - 24 * 3600e3;
        const best = c
          .records()
          .filter((r) => r.kind === 'quake' && +r.mag >= 3 && Date.parse(r.when) >= day)
          .sort((a, b) => b.mag - a.mag)[0];
        if (best) {
          autoReplays++;
          start(best, 10, { auto: true });
        }
      },
      frame(now) {
        if (!run) return 0;
        const t = ((now - run.t0) / 1000) * run.speed,
          z = Math.max(0, +run.q.depth || 0);
        if (t > run.dur) {
          stop();
          return 0;
        }
        const v = c.view(),
          kpp = (2 * v.h * Math.tan((15 * Math.PI) / 180) * R_KM) / Math.max(1, v.H);
        const surf = (vel) => Math.sqrt(Math.max(0, (vel * t) ** 2 - z * z));
        capMat.uniforms.rp.value = surf(VP);
        capMat.uniforms.rs.value = surf(VS);
        capMat.uniforms.w.value = Math.max(8, 2.2 * kpp);
        capMat.uniforms.fade.value = Math.min(1, (run.dur - t) / 15);
        secMat.uniforms.tp.value = VP * t;
        secMat.uniforms.ts.value = VS * t;
        chip.querySelector('span').innerHTML =
          '<b>Replay · M ' + esc(run.q.mag) + ' ' + esc(run.q.title) + '</b> · T+' + Math.floor(t) + ' s · ×' + run.speed + ' · P ' + VP + ' and S ' + VS + ' km/s';
        for (const k of counts) {
          const left = k.ct.s - t,
            leftP = k.ct.p - t;
          const txt =
            left <= 0 ? 'S passed' : leftP > 0 ? 'P in ' + fmtS(leftP) + ' · S in ' + fmtS(left) : 'S in ' + fmtS(left);
          const span = k.el.querySelector('span');
          if (span.textContent !== txt) span.textContent = txt;
          if (left <= 0 && !k.hit) {
            k.hit = true;
            k.el.classList.add('hit');
          }
        }
        return run.auto ? 60 : -60;
      },
      after() {
        counts.forEach((k, i) => {
          const s = c.screenOf(k.ct.lon, k.ct.lat);
          if (!s) return;
          if (!k.w) k.w = 8 * (k.ct.name.length + 18) + 16;
          c.label(k.el, s[0], s[1], { dx: -10, w: k.w + 14, h: 22, prio: 60 - i });
        });
        const s = sec.visible && secTop && c.screenOf(secTop.lon, secTop.lat, secTop.r);
        if (s) c.label(secLabel, s[0], s[1] - 28, { dx: -60, w: 330, h: 16, prio: 70 });
      },
      detail(r) {
        if (!r || r.kind !== 'quake' || !Number.isFinite(r.lon)) return null;
        const cities = arrivals(r, c.places);
        const box = document.createElement('section');
        box.className = 'gwaves';
        box.innerHTML =
          '<h3>Wave arrivals</h3>' +
          (cities.length
            ? '<table><thead><tr><th>City</th><th>Distance</th><th>P</th><th>S</th></tr></thead><tbody>' +
              cities
                .map(
                  (ct) =>
                    '<tr><td>' +
                    esc(ct.name) +
                    '</td><td>' +
                    Math.round(ct.km) +
                    ' km</td><td>' +
                    fmtS(ct.p) +
                    '</td><td>' +
                    fmtS(ct.s) +
                    '</td></tr>',
                )
                .join('') +
              '</tbody></table>'
            : '<p class="gmuted">No city of 100,000 people within 800 km.</p>') +
          '<button type="button" class="btn">Replay waves</button>' +
          '<p class="gmuted">Seconds after the origin time, at uniform crustal speeds (P ' +
          VP +
          ', S ' +
          VS +
          ' km/s). Real arrivals vary with the path and local ground. The replay runs ten times faster than real time.</p>';
        box.querySelector('button').onclick = () => VigiaGlobe.replay(r.id);
        return box;
      },
      probe: () => ({ replaying: !!run, autoReplays, section: !!run?.section && sec.visible }),
    };
  });
})();
