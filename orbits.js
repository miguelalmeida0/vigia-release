/* Fire satellites in orbit: SGP4 positions from CelesTrak elements (satellite.js),
   ground tracks, the swath each instrument just scanned, and the next look at a point. */
(() => {
  'use strict';
  const META = {
    43013: { short: 'NOAA-20', instrument: 'VIIRS', swathKm: 3060 },
    54234: { short: 'NOAA-21', instrument: 'VIIRS', swathKm: 3060 },
    27424: { short: 'Aqua', instrument: 'MODIS', swathKm: 2330 },
  };
  const STEP = 30, // s between cached track samples
    SPAN = 26 * 3600, // s of cached track, from one hour ago
    SWEEP = 12 * 60; // s of swath drawn behind each satellite
  const EUROPE = { s: 35, n: 71, w: -25, e: 45 };
  const R_KM = 6371,
    D2R = Math.PI / 180;
  let sats = [],
    state = 'loading',
    elementsAt = null,
    tracksReady = false,
    readyWaiters = [];

  const gc = (a, b, c, d) => window.VigiaGlobe.math.gcDist(a, b, c, d);
  function subpointOf(rec, date) {
    const pv = satellite.propagate(rec, date);
    if (!pv || !pv.position || !Number.isFinite(pv.position.x)) return null;
    const g = satellite.eciToGeodetic(pv.position, satellite.gstime(date));
    return { lon: satellite.degreesLong(g.longitude), lat: satellite.degreesLat(g.latitude), alt: g.height };
  }
  const find = (short) => sats.find((s) => s.short === short);

  function load(payload) {
    sats = [];
    for (const s of payload.satellites || []) {
      const meta = META[s.catnr];
      if (!meta) continue;
      try {
        const rec = satellite.twoline2satrec(s.line1, s.line2);
        if (rec.error) continue;
        const epoch = Date.UTC(2000 + (rec.epochyr < 57 ? rec.epochyr : rec.epochyr - 100), 0, 1) + (rec.epochdays - 1) * 864e5;
        sats.push({ catnr: s.catnr, name: s.name, ...meta, rec, epoch, t0: 0, lon: null, lat: null });
      } catch {}
    }
    elementsAt = sats.length ? Math.min(...sats.map((s) => s.epoch)) : null;
    state = sats.length ? 'ready' : 'unavailable';
  }

  // 26 h of positions at 30 s steps, computed in slices of at most 8 ms so the page stays responsive.
  function buildTracks(now, done) {
    tracksReady = false;
    const t0 = Math.floor(now / 1000 / STEP) * STEP * 1000 - 3600e3,
      n = SPAN / STEP + 1;
    const jobs = sats.map((s) => ({ s, i: 0, lon: new Float32Array(n), lat: new Float32Array(n) }));
    let j = 0;
    const step = () => {
      const t = performance.now();
      while (j < jobs.length && performance.now() - t < 8) {
        const job = jobs[j];
        for (let k = 0; k < 60 && job.i < n; k++, job.i++) {
          const p = subpointOf(job.s.rec, new Date(t0 + job.i * STEP * 1000));
          job.lon[job.i] = p ? p.lon : NaN;
          job.lat[job.i] = p ? p.lat : NaN;
        }
        if (job.i >= n) {
          Object.assign(job.s, { t0, lon: job.lon, lat: job.lat });
          j++;
        }
      }
      if (j < jobs.length) setTimeout(step, 0);
      else {
        tracksReady = true;
        readyWaiters.splice(0).forEach((f) => f());
        done?.();
      }
    };
    step();
  }
  const whenReady = () => new Promise((ok) => (tracksReady ? ok() : readyWaiters.push(ok)));

  // Closest approaches of each satellite's ground track to a point, refined to a few seconds.
  function nextLooks(lon, lat, from = new Date(), hours = 24) {
    const out = [],
      start = +from,
      end = start + hours * 3600e3;
    for (const s of sats) {
      if (!s.lon) continue;
      const half = s.swathKm / 2;
      let i = Math.max(1, Math.ceil((start - s.t0) / 1000 / STEP)),
        last = Math.min(s.lon.length - 2, Math.floor((end - s.t0) / 1000 / STEP));
      let prev = gc(lon, lat, s.lon[i - 1], s.lat[i - 1]),
        cur = gc(lon, lat, s.lon[i], s.lat[i]);
      for (; i <= last; i++) {
        const next = gc(lon, lat, s.lon[i + 1], s.lat[i + 1]);
        if (cur <= prev && cur <= next && cur < half + 120) {
          // refine around the sample with 2 s steps
          let best = cur,
            at = s.t0 + i * STEP * 1000;
          for (let dt = -STEP; dt <= STEP; dt += 2) {
            const t = s.t0 + i * STEP * 1000 + dt * 1000,
              p = subpointOf(s.rec, new Date(t));
            if (!p) continue;
            const d = gc(lon, lat, p.lon, p.lat);
            if (d < best) {
              best = d;
              at = t;
            }
          }
          if (best <= half && at >= start) {
            const sun = window.VigiaGlobe.math.subsolar(new Date(at));
            const night = gc(lon, lat, sun.lon, sun.lat) > R_KM * (Math.PI / 2 + 0.83 * D2R);
            out.push({ short: s.short, instrument: s.instrument, at: new Date(at), offNadirKm: Math.round(best), night });
            break;
          }
        }
        prev = cur;
        cur = next;
      }
    }
    return out.sort((a, b) => a.at - b.at);
  }
  function nextOverEurope(s, now) {
    if (!s.lon) return null;
    const i0 = Math.max(0, Math.round((now - s.t0) / 1000 / STEP));
    for (let i = i0; i < s.lon.length; i++) {
      const lo = s.lon[i],
        la = s.lat[i];
      if (la > EUROPE.s && la < EUROPE.n && lo > EUROPE.w && lo < EUROPE.e) return s.t0 + i * STEP * 1000;
    }
    return null;
  }

  const fmtT = (ms) => new Date(ms).toISOString().slice(11, 16) + ' UTC';
  const until = (ms, now) => {
    const m = Math.round((ms - now) / 60000);
    return m <= 0 ? 'now' : m < 60 ? 'in ' + m + ' min' : 'in ' + Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') + ' min';
  };

  window.VigiaOrbits = {
    META,
    nextLooks,
    subpoint: (short, date) => {
      const s = find(short);
      return s ? subpointOf(s.rec, new Date(date)) : null;
    },
    swathOf: (short) => find(short)?.swathKm,
    whenReady,
  };

  if (!window.VigiaGlobe) return;
  VigiaGlobe.use('orbits', (c) => {
    const T = c.THREE,
      esc = (t) => String(t).replace(/[&<>"]/g, (k) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[k]);
    const group = new T.Group();
    c.scene.add(group);
    const rail = document.createElement('section');
    rail.className = 'gorbit gblock';
    rail.setAttribute('aria-label', 'Fire satellites in orbit');
    // collapsed by default on a phone; the header toggles it
    const compact=matchMedia('(max-width: 700px)');
    let railOpen = !compact.matches;
    compact.addEventListener('change', () => {
      railOpen=!compact.matches;
      rail.classList.toggle('shut',!railOpen);
      rail.querySelector('.gorbit-h')?.setAttribute('aria-expanded',railOpen);
    });
    const head = (extra = '') =>
      '<h3><button type="button" class="gorbit-h" aria-expanded="' + railOpen + '">In orbit<span>' + extra + '</span></button></h3>';
    rail.classList.toggle('shut', !railOpen);
    rail.addEventListener('click', (e) => {
      if (!e.target.closest('.gorbit-h')) return;
      railOpen = !railOpen;
      rail.classList.toggle('shut', !railOpen);
      e.target.closest('.gorbit-h').setAttribute('aria-expanded', railOpen);
    });
    rail.innerHTML = head() + '<p class="gmuted">Loading orbit data</p>';
    c.hud.append(rail);
    const trackMat = c.lineMaterial([0.86, 0.9, 0.96], 1),
      scanMat = c.lineMaterial([1, 0.86, 0.55], 1);
    const swathMat = new T.ShaderMaterial({
      vertexShader: `attribute float a; varying float va; void main(){ va=a; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying float va; void main(){ gl_FragColor=vec4(1.,.86,.55,va); }`,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
    });
    const markMat = new T.ShaderMaterial({
      uniforms: { pr: { value: 1 } },
      vertexShader: `uniform float pr; void main(){ gl_PointSize=9.*pr; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `void main(){ vec2 p=abs(gl_PointCoord-.5)*2.; float d=p.x+p.y; if(d>1.) discard;
        gl_FragColor=vec4(d>.62?vec3(.05,.06,.07):vec3(1.),1.); }`,
      depthWrite: false,
    });
    let objs = [],
      lastTrack = 0,
      lastRail = 0;
    function clearObjects() {
      for (const o of objs) {
        o.label.remove();
        o.nadir.material.dispose();
        for (const k of ['track','swath','scan','nadir','mark']) o[k].geometry.dispose();
      }
      group.clear();
      objs = [];
    }
    function makeObjects() {
      clearObjects();
      objs = sats.map((s) => {
        const track = new T.LineSegments(new T.BufferGeometry(), trackMat),
          swath = new T.Mesh(new T.BufferGeometry(), swathMat),
          scan = new T.LineSegments(new T.BufferGeometry(), scanMat),
          nadir = new T.LineSegments(new T.BufferGeometry(), c.lineMaterial([0.86, 0.9, 0.96], 0.35)),
          mark = new T.Points(new T.BufferGeometry(), markMat);
        const cap = SWEEP / STEP + 3,
          sv = (cap - 1) * 6,
          lv = (cap - 1) * 4 + 32;
        swath.geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(sv * 3), 3).setUsage(T.DynamicDrawUsage));
        swath.geometry.setAttribute('a', new T.BufferAttribute(new Float32Array(sv), 1).setUsage(T.DynamicDrawUsage));
        scan.geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(lv * 3), 3).setUsage(T.DynamicDrawUsage));
        scan.geometry.setAttribute('a', new T.BufferAttribute(new Float32Array(lv), 1).setUsage(T.DynamicDrawUsage));
        mark.geometry.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0], 3));
        nadir.geometry.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3));
        nadir.geometry.setAttribute('a', new T.Float32BufferAttribute([0.1, 0.6], 1));
        for (const o of [track, swath, scan, nadir, mark]) {
          o.frustumCulled = false;
          group.add(o);
        }
        swath.renderOrder = 3;
        track.renderOrder = 4;
        mark.renderOrder = 7;
        const label = document.createElement('div');
        label.className = 'gsat';
        label.hidden = true;
        label.innerHTML = '<b>' + esc(s.short) + '</b> ' + esc(s.instrument);
        c.hud.append(label);
        return { s, track, swath, scan, nadir, mark, label, pos: null };
      });
    }
    const idx = (s, t) => (t - s.t0) / 1000 / STEP;
    function setTrack(o, now) {
      const s = o.s,
        i0 = Math.max(0, Math.floor(idx(s, now - 50 * 60e3))),
        i1 = Math.min(s.lon.length - 1, Math.ceil(idx(s, now + 50 * 60e3))),
        ic = idx(s, now);
      const pos = [],
        a = [];
      for (let i = i0; i < i1; i++) {
        if (!Number.isFinite(s.lon[i]) || !Number.isFinite(s.lon[i + 1]) || Math.abs(s.lon[i] - s.lon[i + 1]) > 90) continue;
        pos.push(...c.toVec(s.lon[i], s.lat[i], 1.0018), ...c.toVec(s.lon[i + 1], s.lat[i + 1], 1.0018));
        const age = (ic - i) / 100; // 100 samples = 50 min
        const v = age >= 0 ? 0.6 * (1 - age) : 0.2 * (1 + age);
        a.push(Math.max(0, v), Math.max(0, v));
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('a', new T.Float32BufferAttribute(a, 1));
      o.track.geometry.dispose();
      o.track.geometry = g;
    }
    function setSwath(o, now, p) {
      const s = o.s,
        half = s.swathKm / 2,
        ic = idx(s, now),
        first = Math.ceil(ic - SWEEP / STEP);
      const pts = [];
      for (let i = Math.max(0, first); i <= Math.floor(ic); i++)
        if (Number.isFinite(s.lon[i])) pts.push([s.lon[i], s.lat[i], (ic - i) / (SWEEP / STEP)]);
      pts.push([p.lon, p.lat, 0]);
      const m = c.math,
        pos = [],
        a = [],
        scan = [],
        scanA = [];
      let prevL = null,
        prevR = null,
        prevA = 0;
      for (let k = 0; k < pts.length; k++) {
        const [lo, la, age] = pts[k],
          nb = pts[Math.min(k + 1, pts.length - 1)],
          pb = pts[Math.max(k - 1, 0)];
        const brg = m.bearing(pb[0], pb[1], nb[0], nb[1]);
        const L = m.destination(lo, la, brg - 90, half),
          R = m.destination(lo, la, brg + 90, half);
        const vl = c.toVec(L[0], L[1], 1.0016),
          vr = c.toVec(R[0], R[1], 1.0016),
          al = 0.2 * (1 - age) ** 1.3;
        if (prevL) {
          pos.push(...prevL, ...prevR, ...vl, ...prevR, ...vr, ...vl);
          a.push(prevA, prevA, al, prevA, al, al);
          // swath edges, brighter than the fill
          scan.push(...prevL, ...vl, ...prevR, ...vr);
          scanA.push(prevA * 2.4, al * 2.4, prevA * 2.4, al * 2.4);
        }
        prevL = vl;
        prevR = vr;
        prevA = al;
        if (k === pts.length - 1) {
          // the scan line: a great-circle arc across the swath at the satellite
          for (let q = 0; q < 16; q++) {
            const u = m.destination(lo, la, brg - 90, -half + (q / 16) * 2 * half),
              w = m.destination(lo, la, brg - 90, -half + ((q + 1) / 16) * 2 * half);
            scan.push(...c.toVec(u[0], u[1], 1.0019), ...c.toVec(w[0], w[1], 1.0019));
            scanA.push(0.75, 0.75);
          }
        }
      }
      const fill = (geo, p, al) => {
        const P = geo.attributes.position,
          A = geo.attributes.a,
          n = Math.min(al.length, A.count);
        P.array.set(p.length > n * 3 ? p.slice(0, n * 3) : p);
        A.array.set(al.length > n ? al.slice(0, n) : al);
        P.needsUpdate = A.needsUpdate = true;
        geo.setDrawRange(0, n);
      };
      fill(o.swath.geometry, pos, a);
      fill(o.scan.geometry, scan, scanA);
    }
    function paintRail(now) {
      if (state === 'unavailable') {
        rail.innerHTML =
          head('Unavailable') + '<p class="gmuted">Orbit data unavailable. Satellite positions and next looks need the CelesTrak feed.</p>';
        return;
      }
      if (state !== 'ready') return;
      const age = elementsAt ? (now - elementsAt) / 864e5 : 0;
      rail.innerHTML =
        head(sats.length + ' fire satellites') +
        '<ol>' +
        objs
          .map((o, i) => {
            const p = o.pos,
              eu = nextOverEurope(o.s, now);
            let where = 'Position unavailable';
            if (p) {
              let best = null,
                bd = 350;
              for (const pl of c.places) {
                if (pl.pop < 50000) continue;
                const d = gc(p.lon, p.lat, pl.lon, pl.lat);
                if (d < bd) {
                  bd = d;
                  best = pl;
                }
              }
              where = best
                ? 'Near ' + best.name + ', ' + best.country
                : Math.abs(p.lat).toFixed(0) + '° ' + (p.lat >= 0 ? 'N' : 'S') + ' ' + Math.abs(p.lon).toFixed(0) + '° ' + (p.lon >= 0 ? 'E' : 'W');
            }
            const over = p && p.lat > EUROPE.s && p.lat < EUROPE.n && p.lon > EUROPE.w && p.lon < EUROPE.e;
            return (
              '<li><button data-sat="' +
              i +
              '"><b>' +
              esc(o.s.short) +
              '</b><small>' +
              o.s.instrument +
              '</small><span>' +
              esc(where) +
              '</span><em>' +
              (over ? 'Over Europe now' : eu ? 'Europe ' + until(eu, now) : '') +
              '</em></button></li>'
            );
          })
          .join('') +
        '</ol><p class="gmuted">CelesTrak elements' +
        (age > 3 ? ', ' + Math.floor(age) + ' days old. Positions are approximate.' : '.') +
        '</p>';
      rail.querySelectorAll('[data-sat]').forEach((b) => {
        b.onclick = () => {
          const p = objs[+b.dataset.sat].pos;
          if (p) c.flyTo({ lon: p.lon, lat: p.lat, h: 0.9, tilt: 20 }, 1400);
        };
      });
    }
    async function start() {
      try {
        const payload = await c.fetchJSON('/api/orbits', async () => {
          const satellites = [];
          for (const cat of Object.keys(META)) {
            try {
              const r = await fetch('https://celestrak.org/NORAD/elements/gp.php?CATNR=' + cat + '&FORMAT=TLE', {
                signal: AbortSignal.timeout(10000),
              });
              const l = (await r.text()).trim().split(/\r?\n/);
              if (l.length >= 3) satellites.push({ catnr: +cat, name: l[0].trim(), line1: l[1].trim(), line2: l[2].trim() });
            } catch {}
          }
          return { satellites };
        });
        load(payload);
      } catch {
        state = 'unavailable';
      }
      setTimeout(start, state === 'ready' ? 6*3600000 : 300000);
      if (state !== 'ready') {
        clearObjects();
        sats = [];
        tracksReady = false;
        readyWaiters.splice(0).forEach(f=>f());
        c.request();
        return paintRail(Date.now());
      }
      makeObjects();
      buildTracks(Date.now(), () => {
        lastTrack = 0;
        c.request();
      });
    }
    start();
    const kmPerPx = () => {
      const v = c.view();
      return (2 * v.h * Math.tan((15 * Math.PI) / 180) * R_KM) / Math.max(1, v.H);
    };
    return {
      frame(now) {
        if (state !== 'ready') return 0;
        const t = Date.now();
        if (tracksReady && t > (objs[0]?.s.t0 || 0) + SPAN * 1000 - 3 * 3600e3) buildTracks(t);
        markMat.uniforms.pr.value = c.pixelRatio();
        const refresh = t - lastTrack > 60000;
        for (const o of objs) {
          const p = subpointOf(o.s.rec, new Date(t));
          o.pos = p;
          if (!p) continue;
          const v = c.toVec(p.lon, p.lat, 1 + p.alt / R_KM),
            mp = o.mark.geometry.attributes.position,
            np = o.nadir.geometry.attributes.position;
          mp.array.set(v);
          mp.needsUpdate = true;
          np.array.set(v);
          np.array.set(c.toVec(p.lon, p.lat, 1.002), 3);
          np.needsUpdate = true;
          if (o.s.lon) {
            if (refresh) setTrack(o, t);
            setSwath(o, t, p);
          }
        }
        if (refresh && tracksReady) lastTrack = t;
        if (t - lastRail > 15000 || refresh) {
          lastRail = t;
          paintRail(t);
        }
        return Math.max(1, Math.min(24, 7 / kmPerPx()));
      },
      after() {
        const v = c.view();
        for (const o of objs) {
          const p = o.pos,
            s = p && c.screenOf(p.lon, p.lat, 1 + p.alt / R_KM);
          if (s) c.label(o.label, s[0] + 10, s[1] - 8, { w: 7 * (o.s.short.length + o.s.instrument.length) + 14, h: 16, prio: 30 });
        }
      },
      detail(r) {
        if (!r || !['heat', 'civil'].includes(r.kind) || !Number.isFinite(r.lon)) return null;
        const box = document.createElement('section');
        box.className = 'glook';
        box.innerHTML = '<h3>Next look</h3><p class="gmuted">' + (state === 'unavailable' ? 'Orbit data unavailable.' : 'Computing passes…') + '</p>';
        if (state !== 'unavailable')
          whenReady().then(() => {
            if (state !== 'ready') {
              box.querySelector('p').textContent = 'Orbit data unavailable.';
              return;
            }
            const now = Date.now(),
              looks = nextLooks(r.lon, r.lat, new Date(now)).slice(0, 4);
            box.innerHTML =
              '<h3>Next look</h3>' +
              (looks.length
                ? '<ol>' +
                  looks
                    .map(
                      (l) =>
                        '<li><b>' +
                        esc(l.short) +
                        '</b> <small>' +
                        l.instrument +
                        '</small><span>' +
                        until(+l.at, now) +
                        ' · ' +
                        fmtT(+l.at) +
                        '</span><small>' +
                        l.offNadirKm +
                        ' km off the ground track' +
                        (l.night ? ' · night pass' : '') +
                        '</small></li>',
                    )
                    .join('') +
                  '</ol>'
                : '<p class="gmuted">No pass within 24 hours.</p>') +
              '<p class="gmuted">Predicted from CelesTrak orbits and each instrument\'s swath. Cloud, smoke or a swath-edge view can still hide a fire.</p>';
          });
        return box;
      },
      probe: () => ({
        satellites: state === 'ready' ? sats.length : 0,
        tracksReady,
        sats: objs.map((o) => ({ short: o.s.short, alt: o.pos?.alt, lon: o.pos?.lon, lat: o.pos?.lat })),
      }),
    };
  });
})();
