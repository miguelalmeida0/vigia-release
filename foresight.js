/* Vigia · Foresight: Consequences (spread projection over mapped infrastructure)
   and Imagery (satellite views with sensor reports and local pixel analysis).
   Everything here is a screening aid with stated assumptions, never a forecast. */
(function () {
  const rad = Math.PI / 180,
    STEP = 5,
    HORIZON = 360,
    BUFFER = 1;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const clock = (m) => '+' + Math.floor(m / 60) + ':' + String(Math.round(m % 60)).padStart(2, '0');
  const fmt = (n) => Math.round(n).toLocaleString('en-GB');
  const compass = (deg) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round((((deg % 360) + 360) % 360) / 45) % 8];

  /* ---------- model: pure functions, km east (x) and north (y) of the origin ---------- */
  const model = {
    // Length-to-breadth ratio of a wind-driven ellipse, after Anderson (1983). Anderson uses
    // midflame wind in mph; the 10 m model wind is reduced by a wind adjustment factor of 0.4.
    lengthToBreadth(kmh) {
      const U = Math.max(0, kmh) * 0.4 * 0.621371;
      return Math.min(8, Math.max(1, 0.936 * Math.exp(0.2566 * U) + 0.461 * Math.exp(-0.1548 * U) - 0.397));
    },
    // Mean wind vector over the hours already elapsed; `from` is meteorological (where wind comes from).
    meanWind(hours, upto) {
      let x = 0,
        y = 0,
        n = 0;
      for (const h of hours || []) {
        if (h.t > Math.max(0, Math.ceil(upto))) continue;
        const to = (h.from + 180) * rad;
        x += h.speed * Math.sin(to);
        y += h.speed * Math.cos(to);
        n++;
      }
      if (!n) return { speed: 0, to: 0 };
      return { speed: Math.hypot(x, y) / n, to: Math.atan2(x, y) };
    },
    footprint(minute, ros, hours) {
      const head = (ros * minute) / 60,
        w = model.meanWind(hours, minute / 60),
        lb = model.lengthToBreadth(w.speed);
      if (lb <= 1.0001) return { a: head, b: head, cx: 0, cy: 0, theta: w.to, lb: 1, head, back: head };
      const s = Math.sqrt(lb * lb - 1),
        back = (head * (lb - s)) / (lb + s),
        a = (head + back) / 2,
        b = a / lb,
        off = head - a;
      return { a, b, cx: off * Math.sin(w.to), cy: off * Math.cos(w.to), theta: w.to, lb, head, back };
    },
    inside(f, x, y, pad = 0) {
      if (f.a <= 0) return false;
      const dx = x - f.cx,
        dy = y - f.cy,
        u = dx * Math.sin(f.theta) + dy * Math.cos(f.theta),
        v = dx * Math.cos(f.theta) - dy * Math.sin(f.theta);
      return (u / (f.a + pad)) ** 2 + (v / (f.b + pad)) ** 2 <= 1;
    },
    // Cumulative residents inside radius r, linear in area between the published radii.
    people(r, counts) {
      const pts = [[0, 0], ...[5, 10, 25, 50].map((k) => [k, counts?.[k] ?? counts?.[String(k)]])];
      if (pts.some(([, v]) => v == null)) return null;
      for (let i = 1; i < pts.length; i++) {
        const [r0, p0] = pts[i - 1],
          [r1, p1] = pts[i];
        if (r <= r1) return p0 + ((p1 - p0) * (r * r - r0 * r0)) / (r1 * r1 - r0 * r0);
      }
      const [r0, p0] = pts[3],
        [r1, p1] = pts[4];
      return p1 + ((p1 - p0) / (r1 * r1 - r0 * r0)) * (r * r - r1 * r1);
    },
    local(lon, lat, o) {
      return [(lon - o.lon) * 111.32 * Math.cos(o.lat * rad), (lat - o.lat) * 110.57];
    },
    // First step at which any of the points is inside (with optional pad), or null.
    contact(points, ros, hours, pad = 0, horizon = HORIZON) {
      const reach = (ros * horizon) / 60 + pad + 0.5;
      const near = points.filter(([x, y]) => Math.hypot(x, y) <= reach);
      if (!near.length) return null;
      for (let m = 0; m <= horizon; m += STEP) {
        const f = model.footprint(m, ros, hours);
        if (near.some(([x, y]) => model.inside(f, x, y, pad))) return m;
      }
      return null;
    },
    // Densify a polyline so a fast-growing area cannot skip over a segment.
    sample(line, every = 0.25) {
      const out = [];
      for (let i = 0; i < line.length; i++) {
        out.push(line[i]);
        if (i === line.length - 1) break;
        const [x0, y0] = line[i],
          [x1, y1] = line[i + 1],
          n = Math.floor(Math.hypot(x1 - x0, y1 - y0) / every);
        for (let k = 1; k <= n; k++) out.push([x0 + ((x1 - x0) * k) / (n + 1), y0 + ((y1 - y0) * k) / (n + 1)]);
      }
      return out;
    },
    project(scene, ros) {
      const { origin, wind, roads, care, population } = scene,
        hours = wind?.hours || [],
        events = [];
      const roadState = new Map();
      for (const r of roads || []) {
        const pts = model.sample(r.line.map(([lon, lat]) => model.local(lon, lat, origin)));
        const m = model.contact(pts, ros, hours);
        if (m == null) continue;
        const prev = roadState.get(r.name);
        if (prev == null || m < prev) roadState.set(r.name, m);
      }
      for (const [name, m] of roadState) events.push({ minute: m, kind: 'road', name, detail: name + ' reached' });
      const sites = (care || []).map((c) => {
        const p = model.local(c.lon, c.lat, origin);
        return {
          ...c,
          x: p[0],
          y: p[1],
          d: Math.hypot(...p),
          near: model.contact([p], ros, hours, BUFFER),
          in: model.contact([p], ros, hours),
        };
      });
      for (const s of sites) {
        if (s.near != null && s.near !== s.in)
          events.push({ minute: s.near, kind: 'care-near', name: s.name, detail: s.name + ' within ' + BUFFER + ' km of the area' });
        if (s.in != null) events.push({ minute: s.in, kind: 'care-in', name: s.name, detail: s.name + ' inside the area' });
      }
      // nearest care site outside the area, measured from the origin
      let last = null;
      for (let m = 0; m <= HORIZON; m += STEP) {
        const open = sites.filter((s) => s.in == null || s.in > m).sort((a, b) => a.d - b.d)[0];
        if (open && last && open.id !== last.id)
          events.push({
            minute: m,
            kind: 'care-shift',
            name: open.name,
            detail: 'Nearest care site outside the area is now ' + open.name + ', ' + open.d.toFixed(1) + ' km',
          });
        last = open || last;
      }
      // residents
      const reached = [];
      for (const mark of [1000, 10000, 50000, 100000, 250000]) {
        for (let m = STEP; m <= HORIZON; m += STEP) {
          const f = model.footprint(m, ros, hours),
            p = model.people(Math.sqrt(f.a * f.b), population?.counts);
          if (p == null) break;
          if (p >= mark) {
            reached.push(mark);
            events.push({ minute: m, kind: 'people', name: fmt(mark) + ' residents', detail: 'About ' + fmt(mark) + ' residents inside the area' });
            break;
          }
        }
      }
      const order = { road: 0, 'care-near': 1, 'care-in': 2, 'care-shift': 3, people: 4 };
      events.sort((a, b) => a.minute - b.minute || order[a.kind] - order[b.kind] || a.name.localeCompare(b.name));
      return { events, sites, roads: roadState };
    },
  };

  /* ---------- data ---------- */
  const cache = new Map();
  function get(url, ttl = 600000) {
    const hit = cache.get(url);
    if (hit && Date.now() - hit.at < ttl) return hit.p;
    const p = fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20000) }).then((r) => {
      if (!r.ok) throw Error('HTTP ' + r.status);
      return r.json();
    });
    p.catch(() => cache.delete(url));
    cache.set(url, { at: Date.now(), p });
    return p;
  }
  const tilePos = (lon, lat, z) => [
    ((lon + 180) / 360) * 2 ** z,
    ((1 - Math.asinh(Math.tan(lat * rad)) / Math.PI) / 2) * 2 ** z,
  ];
  const tileLon = (x, z) => (x / 2 ** z) * 360 - 180;
  const tileLat = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) / rad;
  function roadTiles(o, km) {
    const dLat = km / 110.57,
      dLon = km / (111.32 * Math.cos(o.lat * rad)),
      [x0, y0] = tilePos(o.lon - dLon, o.lat + dLat, 9).map(Math.floor),
      [x1, y1] = tilePos(o.lon + dLon, o.lat - dLat, 9).map(Math.floor),
      out = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push('/api/roads/9/' + x + '/' + y);
    return out.slice(0, 6);
  }

  function createForesight(api) {
    const esc = api.esc;
    const pt = (o) => o.lat.toFixed(4) + ',' + o.lon.toFixed(4);

    /* ======================= Consequences ======================= */
    function consequences(stage, inspector, origin) {
      let ros = 1,
        t = 0,
        playing = false,
        raf = 0,
        closed = false,
        result = null,
        base = null,
        redrawAt = [],
        drawnStep = -1,
        lastDomMinute = -1,
        lastEventMinute = -1;
      const scene = { origin, wind: undefined, roads: undefined, care: undefined, population: undefined };
      stage.innerHTML =
        '<div class="labTitle"><div><small>Modelled spread · no verified perimeter</small><h2>Consequences</h2><p class="fsWhere">' +
        esc(origin.title || pt(origin)) +
        '</p></div></div>' +
        '<div id="fsMap" class="fsMap"><canvas aria-label="Projected area, roads and care sites over the next six hours"></canvas>' +
        '<svg class="fsMoving" aria-hidden="true" width="100%" height="100%" style="position:absolute;inset:0;pointer-events:none"></svg><span class="fsEnvelope" aria-hidden="true"></span>' +
        '<a class="fsCredit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>' +
        '<div class="fsCompass" id="fsCompass" aria-hidden="true"><i></i><span></span></div>' +
        '<ol class="fsKey" aria-label="Map key"><li><i class="k-area"></i>Projected area</li><li><i class="k-ghost"></i>Later outlines</li><li><i class="k-road"></i>Road reached</li><li><i class="k-care"></i>Care sites · select for details</li></ol>' +
        '<div class="fsPins" role="group" aria-label="Inspect mapped care facilities"></div><section class="fsPopup" id="fsDetails" aria-label="Care site details" hidden></section>'+
        '<section class="mapScan" role="status" aria-label="Loading projection inputs"><div class="scanLines"><i></i><i></i><i></i></div><span class="loadRows"><i></i><i></i><i></i><i></i></span><strong>Loading wind, roads, care sites and population</strong></section></div>' +
        '<div class="fsTimeline"><button id="fsPlay" aria-label="Play the next six hours"><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg></button>' +
        '<label class="fsRange"><span class="sr">Time after now</span><input id="fsTime" type="range" min="0" max="' +
        HORIZON +
        '" step="' +
        STEP +
        '" value="0"><span class="fsTicks" aria-hidden="true"></span></label><b id="fsClock">+0:00</b></div>';
      inspector.innerHTML =
        '<div class="detailBox"><small>Assumptions</small>' +
        '<label for="fsSpread">Head spread rate</label><select id="fsSpread"><option value="0.3">0.3 km/h · slow</option><option value="1" selected>1 km/h · moderate</option><option value="2.5">2.5 km/h · fast</option><option value="5">5 km/h · extreme</option></select>' +
        '<p id="fsWind" role="status">Loading wind forecast</p></div>' +
        '<div class="opsStats fsStats"><div><small>Residents inside</small><strong id="fsPeople">–</strong></div><div><small>Roads reached</small><strong id="fsRoads">–</strong></div><div><small>Care sites at risk</small><strong id="fsCare">–</strong></div></div>' +
        '<p class="fsNearest">Nearest care site outside the area: <b id="fsNearest">–</b></p>' +
        '<h3>What could be in range</h3><ol id="fsChain" class="fsChain" aria-label="Projected sequence"><li class="loadRows"><i></i><i></i><i></i><i></i></li></ol>' +
        '<div class="labBtns"><button id="fsExport">Export projection ↓</button><button id="fsAttach">Attach to case</button></div>' +
        '<p class="fsLimits">This model uses your spread rate and a wind forecast. It cannot confirm a fire or predict its behaviour. No fuel, slope, moisture, suppression or spotting. Wind uses the 10 m forecast averaged over elapsed time. Residents assume even spread within each published radius. Reaching a road does not mean it is closed. Use official forecasts and incident command for decisions.</p>';
      const q = (s) => stage.querySelector(s) || inspector.querySelector(s);
      const canvas = q('#fsMap canvas'),
        ctx = canvas.getContext('2d', {alpha:false}),
        slider = q('#fsTime'),
        motion = q('.fsMoving'),
        shape = q('.fsEnvelope');
      let growth, growthStart;
      let W = 0,
        H = 0,
        dpr = 1,
        view = { s: 10, cx: 0, cy: 0 };

      /* load inputs */
      const point = pt(origin);
      const settle = (p) => p.then((v) => v, () => null);
      const rosMax = 5;
      const playButton = q('#fsPlay'), playIcon = playButton.innerHTML;
      const exports = [q('#fsExport'), q('#fsAttach')];
      exports.forEach(button => button.disabled = true);
      let queued = false;
      const pending = new Set(['wind', 'roads', 'care sites', 'population']);
      function showPending() {
        const label = q('#fsMap .mapScan strong');
        if (closed || !label) return;
        label.textContent = (queued ? 'Playback queued · ' : '') +
          (pending.size ? 'Waiting for ' + [...pending].join(', ') : 'Preparing map');
      }
      function input(key, promise) {
        return promise.then(value => {
          if (closed) return value;
          pending.delete(key);
          if (key === 'wind') {
            scene.wind = value?.hours?.length ? value : null;
            q('#fsWind').innerHTML = windText();
          }
          showPending();
          return value;
        });
      }
      Promise.all([
        input('wind', settle(get('/api/ops/wind/' + point, 1800000))),
        input('population', settle(get('/api/ops/population/' + point, 3600000))),
        input('care sites', settle(get('/api/hospitals/around/' + point + '/25', 1800000))),
        input('roads', Promise.all(roadTiles(origin, (rosMax * HORIZON) / 60 * 0.6 + 4).map((u) => settle(get(u, 1800000))))),
      ]).then(([wind, population, care, tiles]) => {
        if (closed) return;
        scene.wind = wind && wind.hours?.length ? wind : null;
        scene.population = population;
        scene.care = care ? care.items || [] : null;
        const got = tiles.filter(Boolean);
        if (got.length) {
          const seen = new Set();
          scene.roads = got.flatMap((d) => d.items || []).filter((r) => {
            if (!Array.isArray(r?.line) || r.line.length < 2) return false;
            const k = r.id + ':' + r.line[0];
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
          });
        } else scene.roads = null;
        scene.roadsAt = got.map((d) => d.base || d.at).filter(Boolean)[0];
        q('#fsMap .mapScan')?.remove();
        recompute();
        exports.forEach(button => button.disabled = false);
        loadBasemap();
        if (queued) {
          queued = false;
          play();
        }
      });

      function windText() {
        const w = scene.wind;
        if (!w) return 'No wind forecast available. The area grows evenly in all directions.';
        const now = w.hours[0],
          later = w.hours[Math.min(6, w.hours.length - 1)];
        return (
          'Wind from ' + compass(now.from) + ' at ' + Math.round(now.speed) + ' km/h now, from ' + compass(later.from) + ' at ' + Math.round(later.speed) +
          ' km/h in 6 h · ' + esc(w.source || 'Open-Meteo') + ' 10 m model'
        );
      }
      function recompute() {
        result = model.project({ ...scene, roads: scene.roads || [], care: scene.care || [] }, ros);
        q('#fsWind').innerHTML = windText();
        renderChain();
        // Only these transitions change the labels, ghost outlines or roads.
        redrawAt = [...new Set([60, 180, 360,
          ...Array.from(result.roads.values()).flatMap(m => [m, m + 25]),
          ...result.sites.flatMap(site => [site.near, site.in])
        ].filter(Number.isFinite))].sort((a,b) => a-b);
        buildBase();
        update(true);
        draw();
      }
      function renderChain() {
        const ev = result.events;
        q('#fsChain').innerHTML = ev.length
          ? ev
              .map(
                (e, i) =>
                  '<li><button data-event="' +
                  esc(e.detail) +
                  '" data-minute="' +
                  e.minute +
                  '" data-kind="' +
                  e.kind +
                  '" data-i="' +
                  i +
                  '" aria-current="false"><time>' +
                  clock(e.minute) +
                  '</time><span>' +
                  esc(e.detail) +
                  '</span></button></li>',
              )
              .join('')
          : '<li class="fsQuiet">Nothing mapped is reached within six hours at this rate.</li>';
      }
      q('#fsChain').addEventListener('click', (e) => {
        const b = e.target.closest('[data-minute]');
        if (!b) return;
        stop();
        setTime(+b.dataset.minute);
        for (const x of q('#fsChain').querySelectorAll('[data-minute]')) x.setAttribute('aria-current', String(x === b));
        const ev = result.events[+b.dataset.i];
        pulseAt(ev);
      });
      q('#fsSpread').onchange = (e) => {
        ros = +e.target.value;
        if (result) recompute();
      };
      slider.oninput = () => {
        const v = +slider.value;
        if (playing) stop();
        if (!result) {
          t = v;
          q('#fsClock').textContent = clock(t);
          return;
        }
        setTime(v);
      };
      playButton.onclick = () => {
        if (result) return playing ? stop() : play();
        queued = !queued;
        playButton.setAttribute('aria-label', queued ? 'Cancel queued playback' : 'Play the next six hours');
        playButton.innerHTML = queued
          ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/></svg>'
          : playIcon;
        showPending();
      };

      /* stats + chain state for the current time */
      function writeText(node, value) {
        if (node.textContent === value) return;
        if (node.firstChild?.nodeType === Node.TEXT_NODE) node.firstChild.data = value;
        else node.textContent = value;
      }
      function update(force) {
        if (!result) return;
        const m = Math.floor(t / STEP) * STEP;
        if (!force && m === lastDomMinute) return;
        lastDomMinute = m;
        writeText(q('#fsClock'), clock(m));
        slider.value = String(m);
        const f = model.footprint(t, ros, scene.wind?.hours);
        const people = model.people(Math.sqrt(f.a * f.b), scene.population?.counts);
        writeText(q('#fsPeople'), people == null ? 'Unavailable' : fmt(people));
        writeText(q('#fsRoads'), scene.roads === null ? 'Road layer unavailable' : String([...result.roads.values()].filter((v) => v <= t).length));
        writeText(q('#fsCare'), scene.care === null ? 'Unavailable' : String(result.sites.filter((s) => s.near != null && s.near <= t).length));
        const open = result.sites.reduce((best, s) => (s.in == null || s.in > t) && (!best || s.d < best.d) ? s : best, null);
        writeText(q('#fsNearest'), open ? open.name + ' · ' + open.d.toFixed(1) + ' km' : scene.care === null ? 'Care layer unavailable' : 'None mapped within 25 km');
        let cur = null;
        for (const b of q('#fsChain').querySelectorAll('[data-minute]')) {
          const reached = +b.dataset.minute <= t;
          b.classList.toggle('done', reached);
          if (reached) cur = b;
        }
        const w = model.meanWind(scene.wind?.hours, t / 60);
        const cmp = q('#fsCompass');
        if (cmp.hidden !== !scene.wind) cmp.hidden = !scene.wind;
        cmp.querySelector('i').style.transform = 'rotate(' + (w.to / rad).toFixed(0) + 'deg)';
        writeText(cmp.querySelector('span'), Math.round(w.speed) + ' km/h');
      }
      function setTime(v) {
        t = Math.max(0, Math.min(HORIZON, v));
        update(true);
        draw();
      }

      /* view and base layer (basemap + all roads), redrawn only on resize or new data */
      function size() {
        const r = canvas.getBoundingClientRect();
        dpr = Math.min(2, devicePixelRatio || 1);
        W = r.width;
        H = r.height;
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
        // Fit the final projected area, the origin and the care sites that matter, with a margin.
        const end = model.footprint(HORIZON, ros, scene.wind?.hours),
          ex = Math.hypot(end.a * Math.sin(end.theta), end.b * Math.cos(end.theta)),
          ey = Math.hypot(end.a * Math.cos(end.theta), end.b * Math.sin(end.theta)),
          pts = [[0, 0], [end.cx - ex, end.cy - ey], [end.cx + ex, end.cy + ey]];
        const open = (result?.sites || []).filter((s) => s.in == null).sort((a, b) => a.d - b.d)[0];
        for (const s of result?.sites || []) if (s.near != null || s === open) pts.push([s.x, s.y]);
        const xs = pts.map((p) => p[0]),
          ys = pts.map((p) => p[1]),
          x0 = Math.min(...xs),
          x1 = Math.max(...xs),
          y0 = Math.min(...ys),
          y1 = Math.max(...ys);
        view.cx = (x0 + x1) / 2;
        view.cy = (y0 + y1) / 2;
        view.s = Math.min((W * 0.78) / Math.max(2, x1 - x0), (H * 0.72) / Math.max(2, y1 - y0));
      }
      const sx = (x) => W / 2 + (x - view.cx) * view.s,
        sy = (y) => H / 2 - (y - view.cy) * view.s;
      const tiles = new Map();
      function loadBasemap() {
        if (!W) return;
        const z = Math.max(5, Math.min(16, Math.round(Math.log2((view.s * 40075 * Math.cos(origin.lat * rad)) / 256)))),
          halfW = W / 2 / view.s,
          halfH = H / 2 / view.s,
          toLon = (x) => origin.lon + x / (111.32 * Math.cos(origin.lat * rad)),
          toLat = (y) => origin.lat + y / 110.57,
          [x0, y0] = tilePos(toLon(view.cx - halfW), toLat(view.cy + halfH), z).map(Math.floor),
          [x1, y1] = tilePos(toLon(view.cx + halfW), toLat(view.cy - halfH), z).map(Math.floor);
        let pending = 0;
        for (let x = x0; x <= x1; x++)
          for (let y = y0; y <= y1; y++) {
            const key = z + '/' + x + '/' + y;
            if (tiles.has(key)) continue;
            const img = new Image();
            pending++;
            img.onload = img.onerror = () => {
              // Tiles change the backing pixels only. Keep the existing
              // interactive overlay, selection and playback animation intact.
              if (--pending === 0 && !closed && base)buildBase(true);
            };
            img.src = (window.VIGIA_API || '') + '/api/basemap/' + key;
            tiles.set(key, { img, x, y, z });
          }
      }
      function buildBase(tilesOnly=false) {
        if(!tilesOnly){
          drawnStep = -1;
          size();
        }
        base = canvas;
        const b = ctx;
        b.setTransform(dpr, 0, 0, dpr, 0, 0);
        b.fillStyle = '#0b1014';
        b.fillRect(0, 0, W, H);
        b.save();
        b.filter = 'grayscale(1) invert(1) brightness(.83) contrast(.96)';
        for (const { img, x, y, z } of tiles.values()) {
          if (!img.complete || !img.naturalWidth) continue;
          const [ax, ay] = model.local(tileLon(x, z), tileLat(y, z), origin),
            [bx, by] = model.local(tileLon(x + 1, z), tileLat(y + 1, z), origin);
          b.drawImage(img, sx(ax), sy(ay), sx(bx) - sx(ax) + 0.5, sy(by) - sy(ay) + 0.5);
        }
        b.restore();
        b.fillStyle = 'rgba(27,56,78,.23)';
        b.fillRect(0,0,W,H);
        // graticule-free scale bar
        const km = [1, 2, 5, 10, 20].find((k) => k * view.s > 70) || 20;
        b.strokeStyle = '#9fb3c4';
        b.lineWidth = 1;
        b.beginPath();
        b.moveTo(16, H - 18);
        b.lineTo(16 + km * view.s, H - 18);
        b.moveTo(16, H - 22);
        b.lineTo(16, H - 14);
        b.moveTo(16 + km * view.s, H - 22);
        b.lineTo(16 + km * view.s, H - 14);
        b.stroke();
        b.fillStyle = '#c9d6e2';
        b.font = '12px -apple-system,Segoe UI,sans-serif';
        b.fillText(km + ' km', 22 + km * view.s, H - 14);
        // all major roads, quiet
        b.strokeStyle = 'rgba(190,205,220,.34)';
        b.lineWidth = 1.1;
        b.beginPath();
        for (const r of scene.roads || [])
          r.line.forEach(([lon, lat], i) => {
            const [x, y] = model.local(lon, lat, origin);
            i ? b.lineTo(sx(x), sy(y)) : b.moveTo(sx(x), sy(y));
          });
        b.stroke();
        if(tilesOnly)return;
        roadPaths = (scene.roads || [])
          .filter((r) => result?.roads.has(r.name))
          .map((r) => ({ name: r.name, m: result.roads.get(r.name), pts: r.line.map(([lon, lat]) => model.local(lon, lat, origin)) }));
        buildMarks();
        if (playing) animateGrowth();
      }
      let roadPaths = [];

      /* frame */
      // The basemap stays on a single static canvas. Cache paths and labels at
      // map scale, then change only the features crossed by the playhead.
      let marks = [],activePin=null;
      function closePin(restore){
        q('.fsPopup').hidden=true;
        activePin?.setAttribute('aria-expanded','false');
        if(restore)activePin?.focus({preventScroll:true});
        activePin=null;
      }
      q('#fsMap').addEventListener('keydown',e=>{
        if(e.key==='Escape' && activePin){e.preventDefault();e.stopPropagation();closePin(true);}
      });
      q('#fsMap').addEventListener('click',e=>{
        if(!e.target.closest('.fsPin,.fsPopup'))closePin(false);
      });
      function buildMarks() {
        const selectedCare=activePin?._site;
        const layer = document.createElementNS(motion.namespaceURI, 'g');
        layer.setAttribute('fill', 'none');
        layer.setAttribute('font-family', 'system-ui, sans-serif');
        layer.setAttribute('font-size', '12');
        marks = [];
        function add(tag, attrs, parent = layer) {
          const el = document.createElementNS(motion.namespaceURI, tag);
          for (const [k,v] of Object.entries(attrs)) el.setAttribute(k, v);
          parent.append(el);
          return el;
        }
        function visible(el, yes) {
          if (el.style.display !== (yes ? '' : 'none')) el.style.display = yes ? '' : 'none';
        }
        const labels=[[sx(0)-15,sy(0)+6]];
        for (const minute of [60,180,360]) {
          const f = model.footprint(minute, ros, scene.wind?.hours);
          const x = sx(f.cx), y = sy(f.cy);
          const group = add('g', {});
          add('ellipse', {cx:x,cy:y,rx:Math.max(.5,f.b*view.s),ry:Math.max(.5,f.a*view.s),
            transform:'rotate('+f.theta/rad+' '+x+' '+y+')', stroke:'#ffbe78',
            'stroke-opacity':.52,'stroke-dasharray':'5 5'},group);
          const tx=sx(f.cx+f.a*Math.sin(f.theta))+4,ty=sy(f.cy+f.a*Math.cos(f.theta))-4;
          if(tx>=4 && tx<W-34 && ty>=18 && ty<H-10 &&
             labels.every(([a,b])=>Math.abs(a-tx)>37||Math.abs(b-ty)>20)){
            labels.push([tx,ty]);
            add('text', {x:tx,y:ty,
            fill:'#ffd59b','font-size':12,stroke:'#0b1014','stroke-width':4,'paint-order':'stroke'},group).textContent = '+'+minute/60+' h';
          }
          marks.push(() => visible(group,t<minute));
        }
        for (const r of roadPaths) {
          const path = add('polyline',{points:r.pts.map(([x,y])=>sx(x)+','+sy(y)).join(' ')});
          let state;
          marks.push(() => {
            const next = t<r.m ? 0 : t<r.m+25 ? 1 : 2;
            if (next === state) return;
            state = next;
            visible(path,!!state);
            path.setAttribute('stroke',state===1?'#ffcf8a':'#ff5a3c');
            path.setAttribute('stroke-width',state===1?3:2.2);
          });
        }
        const link = add('line',{x1:sx(0),y1:sy(0),stroke:'#dfe7ee','stroke-dasharray':'3 4'});
        let nearest;
        marks.push(() => {
          const next = result.sites.reduce((best,s)=>(s.in==null||s.in>t)&&(!best||s.d<best.d)?s:best,null);
          if(next===nearest) return;
          nearest = next;
          visible(link,!!next);
          if(next) {
            link.setAttribute('x2',sx(next.x));
            link.setAttribute('y2',sy(next.y));
          }
        });
        // Lay out only once per projection. Each collision becomes one accessible
        // group anchored on a real site. Model distances always use original points.
        const pins=q('.fsPins'), popup=q('.fsPopup'), groups=[];
        pins.replaceChildren();
        const occupied=[[sx(0)-15,sy(0)-15,30,30]];
        for(const time of layer.querySelectorAll('text'))occupied.push([+time.getAttribute('x')-3,+time.getAttribute('y')-13,35,18]);
        const rect=canvas.getBoundingClientRect();
        for(const node of [q('.fsCredit'),q('.fsCompass'),q('.fsKey')]){
          const box=node.getBoundingClientRect();
          occupied.push([box.left-rect.left,box.top-rect.top,box.width,box.height]);
        }
        occupied.push([0,H-34,156,34]);
        const free=(x,y)=>x>=17 && x<=W-17 && y>=17 && y<=H-17 &&
          !occupied.some(([u,v,w,h])=>x>=u-17 && x<=u+w+17 && y>=v-17 && y<=v+h+17);
        const priority=s=>s.in??(s.near==null?10000+s.d:500+s.near);
        for(const site of [...result.sites].sort((a,b)=>priority(a)-priority(b))){
          const x=sx(site.x),y=sy(site.y);
          if(x<0||y<0||x>W||y>H)continue;
          const same=groups.find(g=>Math.abs(g.ax-x)<34 && Math.abs(g.ay-y)<34);
          if(same){same.sites.push(site);continue;}
          let u=x,v=y;
          if(!free(u,v)){
            search:for(let radius=18;radius<=132;radius+=12){
              for(let i=0;i<16;i++){
                u=x+radius*Math.cos(i*Math.PI/8);
                v=y+radius*Math.sin(i*Math.PI/8);
                if(free(u,v))break search;
              }
            }
            if(!free(u,v)){
              const closest=groups.reduce((a,g)=>!a||Math.hypot(g.ax-x,g.ay-y)<Math.hypot(a.ax-x,a.ay-y)?g:a,null);
              if(closest)closest.sites.push(site);
              continue;
            }
            add('line',{x1:x,y1:y,x2:u,y2:v,stroke:'#b7d4ee','stroke-width':1});
          }
          groups.push({ax:x,ay:y,x:u,y:v,sites:[site]});
          occupied.push([u-15,v-15,30,30]);
        }
        const status=s=>s.in!=null&&s.in<=t?2:s.near!=null&&s.near<=t?1:0;
        function read(g){
          popup.innerHTML='<div><strong>'+g.sites.length+' care site'+(g.sites.length===1?'':'s')+
            '</strong><button class="fsDismiss" aria-label="Close care details">×</button></div><ul>'+
            g.sites.map(s=>'<li><b>'+esc(s.name||s.category||'Unnamed site')+'</b><span>'+
              esc(s.category||'Care site')+' · '+s.d.toFixed(1)+' km from start</span><em>'+
              (s.in!=null?'Inside projection at '+clock(s.in):s.near!=null?'Within 1 km at '+clock(s.near):'Outside the six-hour projection')+
              '</em></li>').join('')+'</ul>';
          popup.querySelector('button').onclick=()=>closePin(true);
          popup.style.left=g.x>W/2?'12px':'auto';
          popup.style.right=g.x>W/2?'auto':'12px';
          popup.hidden=false;
        }
        for(const g of groups){
          const btn=document.createElement('button'), count=g.sites.length;
          btn.className='fsPin';
          btn.style.left=g.x+'px';btn.style.top=g.y+'px';
          btn.textContent=count===1?'+':String(count);
          const title=count===1?g.sites[0].name:count+' care sites · Select to inspect';
          btn.setAttribute('aria-label',title||'Mapped care site');
          btn.setAttribute('aria-expanded','false');
          btn.setAttribute('aria-controls','fsDetails');
          btn.title=title||'Mapped care site';
          btn.onclick=()=>{
            if(activePin===btn)return closePin(true);
            closePin(false);
            activePin=btn;
            btn.setAttribute('aria-expanded','true');
            read(g);
            popup.querySelector('button').focus({preventScroll:true});
          };
          pins.append(btn);
          if(g.sites.includes(selectedCare)){
            activePin=btn;
            btn.setAttribute('aria-expanded','true');
            read(g);
          }
          let state,linked;
          marks.push(()=>{
            const next=g.sites.reduce((v,s)=>Math.max(v,status(s)),0);
            const match=g.sites.includes(nearest);
            if(next!==state){state=next;btn.dataset.level=String(next);}
            if(linked!==match){linked=match;btn.classList.toggle('fsLinked',match);}
          });
          btn._site=g.sites[0];
        }
        if(!activePin?.isConnected)closePin(false);
        const originMark = add('g',{transform:'translate('+sx(0)+' '+sy(0)+')',stroke:'white','stroke-width':1.5});
        add('circle',{r:5},originMark);
        add('path',{d:'M-10 0H-6 M10 0H6 M0 -10V-6 M0 10V6'},originMark);
        motion.querySelector('g')?.remove();
        motion.prepend(layer);
      }
      function envelope(minute) {
        const f = model.footprint(minute, ros, scene.wind?.hours);
        return 'translate3d('+sx(f.cx)+'px,'+sy(f.cy)+'px,0) rotate('+f.theta+'rad) scale('+
          f.b*view.s/64+','+f.a*view.s/64+')';
      }
      // Between hourly wind changes, both axes and the centre are linear in
      // elapsed time. Let the compositor interpolate those segments. Preserve
      // the discontinuity at the first instant of each new wind interval.
      function animateGrowth() {
        growth?.cancel();
        growth = null;
        if (t >= HORIZON || closed || reduce.matches) return;
        const frames = [];
        const add = m => frames.push({offset:(m-t)/(HORIZON-t), transform:envelope(m)});
        add(t);
        for (let h=Math.ceil(t/60)*60;h<HORIZON;h+=60) {
          if (h>t) add(h);
          add(h+.00001);
        }
        add(HORIZON);
        growthStart = t;
        growth = shape.animate(frames,{duration:(HORIZON-t)*25,fill:'forwards'});
      }
      function draw() {
        if (!base || closed) return;
        if (!growth) shape.style.transform = envelope(t);
        let step = 0;
        while (step < redrawAt.length && t >= redrawAt[step]) step++;
        if (drawnStep === step) return;
        drawnStep = step;
        for (const refresh of marks) refresh();
      }
      function pulseAt(e) {
        if (reduce.matches || !e || !result) return;
        let x = null,
          y = null;
        if (e.kind.startsWith('care')) {
          const s = result.sites.find((s) => s.name === e.name);
          if (s) [x, y] = [s.x, s.y];
        } else if (e.kind === 'road') {
          const r = roadPaths.find((r) => r.name === e.name && r.m === e.minute);
          if (r) {
            const f = model.footprint(e.minute, ros, scene.wind?.hours);
            [x, y] = r.pts.reduce((b, p) => (model.inside(f, ...p, 0.3) ? p : b), r.pts[0]);
          }
        }
        if (x == null) return;
        // Rasterize the small beacon once. Scaling a non-scaling SVG stroke
        // inside the map forces paint on every frame of the pulse.
        const mark = document.createElement('span');
        mark.setAttribute('aria-hidden','true');
        mark.className = 'fsContact';
        mark.style.left = sx(x) + 'px';
        mark.style.top = sy(y) + 'px';
        motion.after(mark);
        const pulse = mark.animate([
          { transform:'scale(.19)',opacity:1 },
          { transform:'scale(1)',opacity:0 }
        ],900);
        pulse.onfinish = pulse.oncancel = () => mark.remove();
      }
      function play() {
        if (!result) return;
        if (t >= HORIZON) t = 0;
        playing = true;
        animateGrowth();
        q('#fsPlay').innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';
        q('#fsPlay').setAttribute('aria-label', 'Pause');
        let prev = performance.now(), painted = -Infinity,eventIndex=0,events=result.events;
        while(eventIndex<result.events.length && result.events[eventIndex].minute<=t)eventIndex++;
        lastEventMinute = t;
        const loop = (now) => {
          if (!playing || closed) return;
          t = Math.min(HORIZON, growth ? growthStart + (growth.currentTime || 0) * .04 : t + Math.max(0,now - prev) * .04);
          prev = now;
          if(events!==result.events){events=result.events;eventIndex=0;}
          while(eventIndex<result.events.length && result.events[eventIndex].minute<=t){
            const event=result.events[eventIndex++];
            if(event.minute>lastEventMinute)pulseAt(event);
          }
          lastEventMinute = t;
          if (now - painted >= 32) {
            painted = now;
            update();
            draw();
          }
          if (t >= HORIZON) return stop();
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      }
      function stop() {
        playing = false;
        growth?.cancel();
        growth = null;
        cancelAnimationFrame(raf);
        q('#fsPlay').innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>';
        q('#fsPlay').setAttribute('aria-label', 'Play the next six hours');
        update(true);
        draw();
      }
      const ro = new ResizeObserver(() => {
        if (!result) return;
        buildBase();
        loadBasemap();
        draw();
      });
      ro.observe(q('#fsMap'));

      /* export and case */
      function report() {
        return {
          generated: new Date().toISOString(),
          kind: 'Vigia spread projection',
          origin: { lat: origin.lat, lon: origin.lon, title: origin.title || null },
          assumptions: {
            headSpreadKmH: ros,
            horizonMinutes: HORIZON,
            stepMinutes: STEP,
            shape: 'Elliptical growth from the origin; length-to-breadth ratio after Anderson (1983) from mean 10 m wind × 0.4 adjustment to midflame height, capped at 8',
            careBufferKm: BUFFER,
          },
          wind: scene.wind ? { source: scene.wind.source || 'Open-Meteo', start: scene.wind.start, hours: scene.wind.hours } : { source: null, status: 'unavailable' },
          layers: {
            roads: scene.roads === null ? 'unavailable' : { count: (scene.roads || []).length, source: 'OpenStreetMap contributors, ODbL', at: scene.roadsAt || null },
            care: scene.care === null ? 'unavailable' : { count: (scene.care || []).length },
            population: scene.population ? { year: scene.population.year || 2025, counts: scene.population.counts, source: 'GHS-POP R2023A' } : 'unavailable',
          },
          events: result.events.map((e) => ({ minute: e.minute, clock: clock(e.minute), kind: e.kind, name: e.name, detail: e.detail })),
          limits: q('.fsLimits').textContent,
        };
      }
      q('#fsExport').onclick = () => {
        if (!result) return;
        api.download('vigia-projection-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '') + '.json', JSON.stringify(report(), null, 2));
      };
      q('#fsAttach').onclick = (e) => {
        if (!result) return;
        const at = new Date().toISOString(),
          first = result.events.slice(0, 4).map((v) => clock(v.minute) + ' ' + v.detail).join('; ');
        const record = origin.kind && !origin.area && origin.fields
          ? origin
          : {
              id: 'projection-' + pt(origin) + '-' + at.slice(0, 16),
              title: 'Spread projection · ' + (origin.title || pt(origin)),
              at,
              when: at,
              kind: 'projection',
              status: 'Projection',
              source: 'Vigia analyst projection (not an observation)',
              subtitle: ros + ' km/h head spread, 6 h',
              url: '',
              description: 'Analyst projection under stated assumptions. ' + q('.fsLimits').textContent,
              fields: { Location: origin.lat.toFixed(4) + '°, ' + origin.lon.toFixed(4) + '°', Assumptions: ros + ' km/h head spread over 6 h' },
            };
        api.collect([record], 'Projection ' + at.slice(0, 16) + ' UTC · ' + ros + ' km/h · ' + (first || 'nothing mapped reached'));
        e.target.textContent = 'Saved to ' + api.caseData().name;
        e.target.disabled = true;
      };
      return () => {
        closed = true;
        stop();
        for (const mark of stage.querySelectorAll('.fsContact')) for (const pulse of mark.getAnimations()) pulse.cancel();
        ro.disconnect();
      };
    }


    /* ======================= Imagery ======================= */
    // Satellites still observing. Suomi NPP data ended on 1 Nov 2026 and Terra stopped on 1 Dec 2026.
    const LAYERS = {
      noaa21: 'VIIRS NOAA-21 true colour',
      noaa20: 'VIIRS NOAA-20 true colour',
      aqua: 'MODIS Aqua true colour',
      swir: 'NOAA-21 · vegetation',
      snow: 'NOAA-21 · snow and ice',
    };
    const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
    const worldPx = (lon, lat, z) => [
      ((lon + 180) / 360) * 256 * 2 ** z,
      ((1 - Math.asinh(Math.tan(lat * rad)) / Math.PI) / 2) * 256 * 2 ** z,
    ];
    const fromPx = (x, y, z) => [
      (x / (256 * 2 ** z)) * 360 - 180,
      Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / (256 * 2 ** z)))) / rad,
    ];
    const km = (a, b) => {
      const dLat = (b.lat - a.lat) * rad,
        dLon = (b.lon - a.lon) * rad,
        h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
      return 12742 * Math.asin(Math.sqrt(h));
    };
    const ago = (when) => {
      const h = (Date.now() - Date.parse(when)) / 36e5;
      return h < 1 ? Math.max(1, Math.round(h * 60)) + ' min ago' : Math.round(h) + ' h ago';
    };

    function imagery(stage, inspector, origin, terrain) {
      const home=origin;
      let layer = 'noaa21',
        date = day(1),
        before = day(8),
        z = 7,
        compare = false,
        split = 50,
        upload = null,
        closed = false,
        serial = 0;
      const dates = (sel) =>
        Array.from({ length: 21 }, (_, i) => day(i))
          .map((d, i) => '<option value="' + d + '"' + (d === sel ? ' selected' : '') + '>' + d + (i === 0 ? ' · today, partial' : i === 1 ? ' · yesterday' : '') + '</option>')
          .join('');
      stage.innerHTML =
        '<div class="labTitle"><div><small>Earth observation · NASA GIBS</small><h2>Imagery</h2><p id="imWhere" class="fsWhere">' +
        esc(origin.title || origin.lat.toFixed(4) + ', ' + origin.lon.toFixed(4)) +
        '</p></div><div class="laHint"><span>Choose a point to inspect the area</span><button id="laHome" hidden>Reset view</button></div></div>' +
        '<div id="imView" class="imView" data-state="loading"><canvas class="imAfter" aria-label="Satellite image"></canvas><canvas class="imBefore" hidden aria-label="Earlier satellite image"></canvas>' +
        '<canvas id="imOutput" hidden></canvas><div id="imDates" hidden></div><div id="imLine" hidden></div><div id="imMeasure" hidden></div><div id="imProbe" hidden></div><div class="imMarks" aria-label="Annotations"></div><div id="imCaption" hidden></div>' +
        '<div id="imSwipe" class="imSwipe" role="slider" tabindex="0" aria-label="Compare earlier and later image" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50" hidden><i></i></div>' +
        '<p id="imStatus" class="imStatus" role="status">Loading imagery</p><span class="imTag" hidden></span></div>';
      inspector.innerHTML =
        '<div id="imSource" class="detailBox"><small>Satellite</small>' +
        '<label for="imLayer">Satellite layer</label><select id="imLayer">' +
        Object.entries(LAYERS).map(([k, v]) => '<option value="' + k + '">' + v + '</option>').join('') +
        '</select><p id="imBands" hidden></p><label for="imDate">Date (UTC)</label><select id="imDate">' +
        dates(date) +
        '</select><label for="imZoom">Detail</label><select id="imZoom"><option value="6">Regional, about 600 km</option><option value="7" selected>Area, about 300 km</option><option value="8">Local, about 150 km</option><option value="9">Close, about 75 km</option></select>' +
        '<div class="labBtns"><button id="imCompare" aria-pressed="false">Compare dates</button></div>' +
        '<div id="imBeforeBox" hidden><label for="imBefore">Earlier date</label><select id="imBefore">' +
        dates(before) +
        '</select><button id="imDiff" aria-pressed="false" disabled>Highlight changes</button><div id="imSensitivity" hidden><label for="imThreshold">Minimum brightness change <output>32</output> / 255</label><input id="imThreshold" type="range" min="8" max="192" step="8" value="32"><p>Clouds and lighting can dominate this comparison.</p></div></div></div>' +
        '<div class="detailBox" id="imTools"><small>Image analysis</small>' +
        '<div class="labBtns"><button id="imRead" class="pri" disabled>Inspect pixels</button>' +
        '<button id="imEnhance" aria-pressed="false" disabled>Boost contrast</button></div>' +
        '<div id="imStats" hidden><div class="imRange"><span>Shadows</span><span>Highlights</span></div><canvas width="512" height="96" aria-label="Distribution of pixel brightness"></canvas></div>' +
        '<p id="imSummary" role="status">Select a point to check its colour and nearby reports.</p>' +
        '<div id="imDetail" aria-live="polite"></div>' +
        '<div class="labBtns"><label class="imUpload"><input id="imFile" type="file" accept="image/jpeg,image/png,image/webp"><span>Open local image</span></label>' +
        '<button id="imExport" disabled>Export results</button></div>' +
        '<p class="imNote">Images stay in this browser. People are never marked.</p></div>' +
        '<div id="imLinks" class="detailBox"><small>Check other sources</small><div class="labBtns">' +
        '<a id="imWorld" rel="noopener noreferrer" target="_blank">NASA Worldview ↗</a>' +
        '<a id="imSentinel" rel="noopener noreferrer" target="_blank">Copernicus Browser ↗</a></div></div>' +
        '<p id="imCredit" class="fsLimits"></p>' +
        '<p id="imLimits" class="fsLimits">Clouds, snow, viewing angle and light can all change the image. A bright area or a colour change alone cannot confirm a fire or flood.</p>';
      const q = (s) => stage.querySelector(s) || inspector.querySelector(s);
      const view = q('#imView'),
        after = q('.imAfter'),
        prior = q('.imBefore'),
        marks = q('.imMarks'),
        status = q('#imStatus');
      let W = 0,
        H = 0,
        dpr = 1;
      const images = new Map(),place=q('#imWhere').textContent;
      function center() {
        return worldPx(origin.lon, origin.lat, z);
      }
      function toView(lon, lat) {
        const [cx, cy] = center(),
          [x, y] = worldPx(lon, lat, z);
        return [x - cx + W / 2, y - cy + H / 2];
      }
      function fromView(x, y) {
        const [cx, cy] = center();
        const [lon, lat] = fromPx(x + cx - W / 2, y + cy - H / 2, z);
        return { lon, lat };
      }
      function tilesFor(d) {
        const [cx, cy] = center(),
          x0 = Math.floor((cx - W / 2) / 256),
          x1 = Math.floor((cx + W / 2) / 256),
          y0 = Math.floor((cy - H / 2) / 256),
          y1 = Math.floor((cy + H / 2) / 256),
          list = [];
        for (let y = y0; y <= y1; y++)
          for (let x = x0; x <= x1; x++) {
            const key = [layer, d, z, y, x].join('/');
            if(images.get(key)?.expires<Date.now())images.delete(key);
            if (!images.has(key)) {
              const img = new Image();
              img.decoding = 'async';
              const entry = { img, x, y, ok: null,expires:Date.now()+300000 };
              entry.ready=new Promise(resolve=>{
                img.onload=()=>{entry.ok=true;resolve();};
                img.onerror=()=>{entry.ok=false;images.delete(key);resolve();};
              });
              if(images.size>=128)images.delete(images.keys().next().value);
              img.src = (window.VIGIA_API || '') + '/api/imagery/' + key;
              images.set(key, entry);
            }
            list.push(images.get(key));
          }
        return list;
      }
      // The two mosaics share a generation. A late tile must never overwrite
      // a newer date, or a local file opened while tiles were downloading.
      function mosaic(canvas,d,flag,mine) {
        const list=tilesFor(d);
        return Promise.all(list.map(e=>e.ready)).then(()=>{
          if(closed||mine!==serial)return;
          const c=canvas.getContext('2d',{willReadFrequently:true}),[cx,cy]=center();
          canvas.width=Math.round(W*dpr);
          canvas.height=Math.round(H*dpr);
          for(const e of list) {
            if(!e.ok)continue;
            const x=e.x*256-cx+W/2,y=e.y*256-cy+H/2;
            const i=Math.round(x*dpr),j=Math.round(y*dpr);
            c.drawImage(e.img,i,j,Math.round((x+256)*dpr)-i,Math.round((y+256)*dpr)-j);
          }
          const any=list.some(e=>e.ok);
          view.dataset[flag]=any?'ready':'empty';
          if(!any && flag==='state'){
            status.hidden=false;
            status.textContent='No imagery for this date and layer. Try another day.';
            const e=list[list.length>>1];
            if(e)fetch('/api/imagery/'+[layer,d,z,e.y,e.x].join('/'))
              .then(r=>r.ok||r.status===404?null:r.json()).then(j=>{
                if(j?.error && mine===serial && !closed)status.textContent=j.error;
              }).catch(()=>{});
          }
          return any;
        });
      }
      function credit(){
        q('#imBands').hidden=!['swir','snow'].includes(layer);
        q('#imBands').textContent=layer==='swir'
          ? 'False colour · M11 / I2 / I1. Vegetation often appears green and water dark. Brown areas may be bare ground or burn scars.'
          : 'False colour · M3 / I3 / M11. Snow and ice often appear red. Clouds can also contain ice.';
        q('#imCredit').textContent=upload?'Local image · location unknown':
          'NASA EOSDIS GIBS · '+LAYERS[layer]+' · '+(compare?before+' → ':'')+date+' UTC. Report markers show the last 24 hours, independent of the image date.';
        q('#imWorld').href='https://worldview.earthdata.nasa.gov/?v='+[fromView(0,H).lon,fromView(0,H).lat,fromView(W,0).lon,fromView(W,0).lat].map(x=>x.toFixed(5)).join(',')+'&t='+date;
        q('#imSentinel').href='https://browser.dataspace.copernicus.eu/?lat='+origin.lat+'&lng='+origin.lon+'&zoom='+z;
      }
      async function render(){
        const mine=++serial;
        W=view.clientWidth;H=view.clientHeight;
        if(!W||!H)return;
        dpr=Math.min(2,devicePixelRatio||1);
        q('#imSource').hidden=q('#imLinks').hidden=q('#imLimits').hidden=!!upload;
        q('#imWhere').textContent=upload?'Local image · location unknown':origin.title||place;
        q('#imCompare').setAttribute('aria-pressed',String(compare));
        q('#imBeforeBox').hidden=!compare;
        q('#imCompare').disabled=date===day(20);
        q('#imCompare').textContent=date===day(20)?'No earlier date available':'Compare dates';
        for(const o of q('#imBefore').options)o.disabled=o.value>=date;
        if(compare && before>=date){
          const earlier=q('#imBefore');
          before=earlier.value=[...earlier.options].find(o=>!o.disabled).value;
          earlier.selectedOptions[0].textContent=before;
        }
        const span=km(fromView(0,H/2),fromView(W,H/2));
        for(const o of q('#imZoom').options)o.textContent=o.textContent.split(',')[0]+', ~'+Math.round(span*2**(z-o.value))+' km across';
        resetTools();
        prior.hidden=swipe.hidden=true;
        after.width=0;
        after.style.clipPath='';
        sensorMarks();
        credit();
        if(upload)drawUpload();
        else{
          view.dataset.state='loading';
          view.dataset.before=compare?'loading':'off';
          status.hidden=false;
          status.textContent=compare?'Aligning two dates…':'Retrieving satellite tiles…';
          const [current,earlier]=await Promise.all([mosaic(after,date,'state',mine),compare&&mosaic(prior,before,'before',mine)]);
          if(closed||mine!==serial||!current)return;
          status.hidden=true;
          if(compare&&!earlier)q('#imSummary').textContent='Earlier image unavailable. Choose a different date.';
          if(compare&&earlier){
            prior.hidden=swipe.hidden=false;
            q('#imDates').hidden=false;
            q('#imDates').innerHTML='<span>'+before+'</span><span>'+date+'</span>';
            setSplit(split);
            q('#imDiff').disabled=false;
          }
        }
        q('#imRead').disabled=q('#imEnhance').disabled=false;
        q('#imView').tabIndex=0;
      }
      /* sensor detections as recognition points */
      function recentReports(){
        const now=Date.now();
        return (api.sources()||[]).filter(r=>Date.parse(r.when)>=now-864e5&&Date.parse(r.when)<=now);
      }
      function sensorMarks() {
        for (const m of marks.querySelectorAll('[data-source=sensor]')) m.remove();
        if (upload) return;
        const rows = recentReports().filter((r) => ['heat', 'quake', 'civil'].includes(r.kind) && Number.isFinite(r.lon) && Number.isFinite(r.lat));
        const shown = [];
        for (const r of rows) {
          const [x, y] = toView(r.lon, r.lat);
          if (x < 8 || y < 8 || x > W - 8 || y > H - 8) continue;
          shown.push({ r, x, y });
        }
        shown.sort((a, b) => (parseFloat(b.r.status) || 0) - (parseFloat(a.r.status) || 0));
        const html = shown
          .slice(0, 60)
          .map(
            ({ r, x, y }, i) =>
              '<button class="imMark" data-source="sensor" data-kind="' +
              r.kind +
              '" style="left:' +
              ((x / W) * 100).toFixed(3) +
              '%;top:' +
              ((y / H) * 100).toFixed(3) +
              '%;--d:' +
              i * 30 +
              'ms" aria-label="' +
              esc(({ heat: 'Heat detection', quake: 'Earthquake', civil: 'Fire report' }[r.kind]) + ', ' + ago(r.when)) +
              '"><i class="br"></i><span class="lb">' +
              esc(({ heat: 'Heat', quake: 'Quake', civil: 'Fire report' }[r.kind]) + (r.status ? ' · ' + r.status : '')) +
              '</span></button>',
          )
          .join('');
        marks.insertAdjacentHTML('beforeend', html);
      }

      function support(m) {
        if (upload) return 'Not georeferenced: no sensor cross-check.';
        const p = fromView(m.x * W, m.y * H);
        const reports=recentReports();
        if(!reports.length)return 'No reports loaded for a cross-check.';
        const near = reports.filter(
          (r) => ['heat', 'quake', 'civil'].includes(r.kind) && Number.isFinite(r.lat) && km(p, r) <= 8,
        );
        const heat = near.filter((r) => r.kind === 'heat').length,
          other = near.length - heat;
        if (!near.length) return 'No sensor match within 8 km.';
        return (
          'Near ' +
          [heat && heat + ' heat detection' + (heat > 1 ? 's' : ''), other && other + ' other report' + (other > 1 ? 's' : '')].filter(Boolean).join(' and ') +
          ' in the last 24 hours.'
        );
      }
      // Work only on display pixels. The unmodified mosaics remain available
      // for a swipe, sample or reset. No annotation is baked into the image.
      const output=q('#imOutput'),probe=q('#imProbe'),caption=q('#imCaption');
      let anchor=null,measurement=null,scan=null,sample=null,effect='',probeXY=null;
      const lens=window.createAreaLens({
        view,inspector,esc,get,km,pt,reports:recentReports,terrain,
        clearPin:()=>{
          sample=probeXY=anchor=measurement=null;
          probe.hidden=q('#imMeasure').hidden=q('#imLine').hidden=true;
          q('#imDetail').replaceChildren();
          q('#imExport').disabled=!scan;
        },
        zoom:async(p,city)=>{
          origin={...p,title:city?'Near '+city:pt(p)};
          z=9;
          updateZoom();
          const target=origin;
          await render();
          if(!closed&&!upload&&origin===target&&view.dataset.state==='ready')pin(W/2,H/2);
        }
      });
      function updateZoom(){
        q('#imZoom').value=String(z);
        inspector.scrollTop=inspector.parentElement.scrollTop=0;
      }
      q('#laHome').onclick=()=>{origin=home;z=7;updateZoom();render();};
      function resetTools(){
        lens.reset();
        q('#laHome').hidden=!!upload||origin===home&&z===7;
        q('.laHint span').textContent=upload?'Select a pixel to magnify it':'Choose a point to inspect the area';

        sample=scan=probeXY=null;
        anchor=measurement=null;
        q('#imDates').hidden=q('#imMeasure').hidden=q('#imLine').hidden=true;
        after.style.visibility='';
        effect='';
        view.tabIndex=-1;
        view.setAttribute('aria-label','Image inspection. Click or press Enter to sample. Arrow keys move the sample.');
        q('#imSensitivity').hidden=true;
        output.hidden=probe.hidden=caption.hidden=q('#imStats').hidden=true;
        for(const id of ['imRead','imEnhance','imDiff','imExport'])q('#'+id).disabled=true;
        for(const id of ['imEnhance','imDiff'])q('#'+id).setAttribute('aria-pressed','false');
        q('#imSummary').textContent=upload?'Local preview only. Select an image point to sample it.':
          compare?'Drag the divider or highlight changes across both dates.':'Select a point to check its colour and nearby reports.';
        q('#imDetail').replaceChildren();
      }
      const luma=(d,i)=>Math.round(.2126*d[i]+.7152*d[i+1]+.0722*d[i+2]);
      const usable=(d,i)=>d[i+3]===255&&(upload||d[i]+d[i+1]+d[i+2]>0);
      function inspect(){
        if(scan)return true;
        const w=after.width,h=after.height;
        const pixels=c=>c.getContext('2d').getImageData(0,0,w,h).data;
        const a=pixels(after),b=compare&&view.dataset.before==='ready'?pixels(prior):null;
        let n=0,paired=0,changed=0,sum=0;
        const hist=new Uint32Array(256),threshold=+q('#imThreshold').value;
        for(let i=0;i<a.length;i+=4){
          if(!usable(a,i))continue;
          const val=luma(a,i);
          hist[val]++;sum+=val;n++;
          if(b&&usable(b,i)){
            paired++;
            if(Math.abs(val-luma(b,i))>=threshold)changed++;
          }
        }
        if(!n){
          q('#imSummary').textContent='No usable pixels in this view. Try another image.';
          return false;
        }
        function quantile(p){
          let total=0;
          for(let j=0;j<256;j++)if((total+=hist[j])>=n*p)return j;
        }
        const low=quantile(.02),high=quantile(.98);
        scan={width:w,height:h,pixels:n,meanBrightness:+(sum/n).toFixed(2),low,high,
          paired,changed,threshold,histogram:[...hist]};
        const ctx=q('#imStats canvas').getContext('2d');
        ctx.clearRect(0,0,512,96);
        const max=Math.sqrt(Math.max(...hist));
        hist.forEach((v,i)=>{
          ctx.fillStyle=i<low||i>high?'#6c8aa4':'#92d3ff';
          ctx.fillRect(i*2,96,2,-Math.sqrt(v)/max*92);
        });
        q('#imStats').hidden=false;
        q('#imExport').disabled=false;
        describe();
        return true;
      }
      function describe(){
        const {paired,changed,low,high,pixels,width,height,meanBrightness}=scan;
        const pct=(n,total)=>(100*n/total).toFixed(1)+'%';
        q('#imSummary').textContent=(upload?'Local preview only. ':date+' · '+pct(pixels,width*height)+' usable. ')+
          'Mean brightness '+meanBrightness+'/255. Middle 96% from '+low+' to '+high+'. '+
          (compare?(paired?pct(changed,paired)+' changed by ≥'+scan.threshold+' levels across '+paired.toLocaleString('en-US')+' matched pixels.':'No matched pixels. Choose another date.'):'');
      }
      function display(mode){
        if(!inspect())return;
        if(effect===mode)mode='';
        if(mode==='change'&&!scan.paired)return;
        if(mode==='contrast'&&scan.high===scan.low){
          q('#imSummary').textContent='Too little tonal range to enhance this image.';return;
        }
        effect=mode;
        describe();
        q('#imEnhance').setAttribute('aria-pressed',String(effect==='contrast'));
        q('#imDiff').setAttribute('aria-pressed',String(effect==='change'));
        q('#imSensitivity').hidden=effect!=='change';
        output.hidden=caption.hidden=!effect;
        swipe.hidden=prior.hidden=!!effect||!compare||view.dataset.before!=='ready';
        q('#imDates').hidden=swipe.hidden;
        after.style.visibility=effect?'hidden':'';
        if(!effect)return;
        const {width:w,height:h,low,high}=scan;
        const result=after.getContext('2d').getImageData(0,0,w,h),a=result.data;
        const b=mode==='change'?prior.getContext('2d').getImageData(0,0,w,h).data:null;
        for(let i=0;i<a.length;i+=4){
          if(!usable(a,i)||(b&&!usable(b,i))){a[i+3]=0;continue;}
          if(!b){
            for(let j=i;j<i+3;j++)a[j]=(a[j]-low)*255/(high-low);
          }else{
            const value=luma(a,i),d=value-luma(b,i);
            // Blend with the darker observation to retain underlying terrain.
            const base=Math.min(value,value-d),weight=.45+.5*Math.abs(d)/255;
            const rgb=d>=scan.threshold?[255,160,63]:d<=-scan.threshold?[58,181,255]:null;
            for(let j=0;j<3;j++)a[i+j]=rgb?base*(1-weight)+rgb[j]*weight:value*(.40+.05*j);

          }
        }
        output.width=w;output.height=h;
        output.getContext('2d').putImageData(result,0,0);
        caption.innerHTML=b?'<span>Brighter ≥'+scan.threshold+'</span><span>Darker ≥'+scan.threshold+'</span>Grey · smaller change':'Contrast stretch · '+low+'–'+high+' → 0–255';
      }
      q('#imThreshold').oninput=e=>{q('#imSensitivity output').textContent=e.target.value;};
      q('#imThreshold').onchange=()=>{
        scan=null;effect='';display('change');
      };
      q('#imRead').onclick=()=>{if(inspect())pin(...(probeXY||[W/2,H/2]));};
      q('#imEnhance').onclick=()=>display('contrast');
      q('#imDiff').onclick=()=>display('change');
      function pin(x,y){
        if(q('#imRead').disabled)return;
        x=Math.max(0,Math.min(W-1,x));y=Math.max(0,Math.min(H-1,y));
        probeXY=[x,y];
        const point=upload?null:fromView(x,y);
        const px=Math.floor(x*dpr),py=Math.floor(y*dpr);
        function read(c){
          const d=c.getContext('2d').getImageData(px,py,1,1).data;
          return usable(d,0)?[...d.slice(0,3)]:null;
        }
        const rgb=read(after),earlier=compare&&view.dataset.before==='ready'?read(prior):null;
        const delta=rgb&&earlier?luma(rgb,0)-luma(earlier,0):null;
        if(!anchor)lens.choose({point,x,y,selectedDate:date,upload,source:compare&&!effect&&!prior.hidden&&x<W*split/100?prior:after});
        const nearby=point?support({x:x/W,y:y/H}):'Local image · location unknown';
        sample={px,py,point,rgb,earlier,delta,nearby};
        probe.hidden=false;
        probe.style.left=x+'px';probe.style.top=y+'px';
        const row=(name,v)=>'<div class="imRGB">'+name+'<b>'+(v?'<i style="background:rgb('+v.join(',')+')"></i> RGB '+v.join(' · '):'No pixel')+'</b></div>';
        q('#imDetail').innerHTML='<div class="selectionNote">'+
          (point?point.lat.toFixed(4)+'°, '+point.lon.toFixed(4)+'°':'Preview pixel '+px+', '+py)+
          (compare?row(before,earlier):'')+row(upload?'Original':date,rgb)+
          (delta!=null?'<div>Brightness change '+(delta>0?'+':'')+delta+'</div>':'')+
          '<p>'+esc(nearby)+'</p>'+(point?'<button id="imRuler">'+(anchor?'Clear measurement':'Measure from here')+'</button>':'')+'</div>';
        if(point){
          const ruler=q('#imRuler'),line=q('#imLine'),label=q('#imMeasure');
          function measure(){
            label.hidden=!anchor;
            line.hidden=true;
            measurement=null;
            if(!anchor)return;
            label.textContent='Select a second point';
            const dx=x-anchor.x,dy=y-anchor.y;
            if(!dx&&!dy)return;
            measurement={start:anchor.point,end:point,km:km(anchor.point,point)};
            label.textContent=measurement.km.toFixed(1)+' km · straight line';
            line.hidden=false;
            Object.assign(line.style,{left:anchor.x+'px',top:anchor.y+'px',width:Math.hypot(dx,dy)+'px',transform:'rotate('+Math.atan2(dy,dx)+'rad)'});
          }
          ruler.onclick=()=>{
            anchor=anchor?null:{x,y,point};
            ruler.textContent=anchor?'Clear measurement':'Measure from here';
            if(q('#laMeasure'))q('#laMeasure').textContent=anchor?'Clear ruler':'Measure';
            if(!anchor&&measurement){pin(x,y);return;}
            measure();
            view.focus({preventScroll:true});
          };
          measure();
        }
        q('#imExport').disabled=false;
      }
      view.addEventListener('click',e=>{
        if(e.target.closest('#imSwipe,.imTag'))return;
        const mark=e.target.closest('.imMark');
        if(mark)return pin(mark.offsetLeft,mark.offsetTop);
        const rect=view.getBoundingClientRect();
        pin(e.clientX-rect.left-view.clientLeft,e.clientY-rect.top-view.clientTop);
      });
      view.addEventListener('keydown',e=>{
        if(e.target!==view)return;
        const move={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,-1],ArrowDown:[0,1],Enter:[0,0]}[e.key];
        if(!move)return;
        e.preventDefault();
        const [x,y]=probeXY||[W/2,H/2],step=e.shiftKey?10:1;
        pin(x+step*move[0],y+step*move[1]);
      });
      q('#imExport').onclick=()=>{
        if(!inspect())return;
        const report={created:new Date().toISOString(),source:upload?'Local preview':{
          provider:'NASA EOSDIS GIBS',layer:LAYERS[layer],date,earlier:compare?before:null,z,
          nw:fromView(0,0),se:fromView(W,H),worldview:q('#imWorld').href},
          method:'Displayed RGB before enhancement. Brightness = round(0.2126 R + 0.7152 G + 0.0722 B). Only opaque pixels, excluding black satellite pixels. Absolute difference >= scan.threshold on paired pixels. Clouds, lighting and gaps can affect comparison. No incident classification.',
          scan,sample,measurement,area:lens.evidence()};
        const a=document.createElement('a');
        a.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
        a.download='Vigia-imagery-'+(upload?'local':date)+'.json';
        a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
      };
      /* own image */
      function drawUpload() {
        const c = after.getContext('2d'),
          img = upload.img,
          k = Math.min(W / img.naturalWidth, H / img.naturalHeight),
          w = img.naturalWidth * k,
          h = img.naturalHeight * k;
        upload.rect = { x: (W - w) / 2, y: (H - h) / 2, w, h };
        after.width = Math.round(W * dpr);
        after.height = Math.round(H * dpr);
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.drawImage(img, upload.rect.x, upload.rect.y, w, h);
        view.dataset.state = 'ready';
        status.hidden = true;
      }
      let fileId=0;
      q('#imFile').onchange=e=>{
        const f=e.target.files[0];
        if(!f)return;
        e.target.value='';
        const id=++fileId;
        if(!['image/jpeg','image/webp','image/png'].includes(f.type)||f.size>32*1024*1024){
          q('#imSummary').textContent='Choose a JPEG, PNG or WebP up to 32 MB.';return;
        }
        const img=new Image();
        img.onload=()=>{
          URL.revokeObjectURL(img.src);
          if(closed||id!==fileId)return;
          upload={img};compare=false;
          const tag=q('.imTag');
          tag.hidden=false;
          tag.innerHTML='Local preview <button id="imBack">Back to satellite</button>';
          q('#imBack').onclick=()=>{fileId++;upload=null;tag.hidden=true;render();};
          render();
        };
        img.onerror=()=>{
          URL.revokeObjectURL(img.src);
          if(id===fileId)q('#imSummary').textContent='That file could not be opened as an image.';
        };
        img.src=URL.createObjectURL(f);
      };
      /* compare */
      const swipe = q('#imSwipe');
      function setSplit(v) {
        split = Math.max(0, Math.min(100, Math.round(v)));
        swipe.setAttribute('aria-valuenow', String(split));
        swipe.style.left = split + '%';
        after.style.clipPath = compare ? 'inset(0 0 0 ' + split + '%)' : '';
      }
      function setCompare(on) {
        compare=on&&!upload;
        split=50;
        render();
      }
      q('#imCompare').onclick = () => setCompare(!compare);
      swipe.onkeydown = (e) => {
        const d = { ArrowLeft: -5, ArrowRight: 5, Home: -100, End: 100 }[e.key];
        if (d == null) return;
        e.preventDefault();
        setSplit(split + d);
      };
      swipe.onpointerdown = (e) => {
        swipe.setPointerCapture(e.pointerId);
        const move = (ev) => setSplit(((ev.clientX - view.getBoundingClientRect().left) / W) * 100);
        swipe.onpointermove = move;
        swipe.onpointerup = () => (swipe.onpointermove = null);
      };
      q('#imLayer').onchange = (e) => {
        layer = e.target.value;
        render();
      };
      q('#imDate').onchange = (e) => {
        date = e.target.value;
        if(date===day(20))compare=false;
        render();
      };
      q('#imBefore').onchange = (e) => {
        before = e.target.value;
        render();
      };
      q('#imZoom').onchange = (e) => {
        z = +e.target.value;
        render();
      };
      const ro = new ResizeObserver(() => !closed && render());
      ro.observe(view);
      return {
        dispose() {
          closed = true;
          lens.reset();
          ro.disconnect();
        },
        refresh() {
          if (!closed){ sensorMarks();lens.context(); }
        },
      };
    }

    return { consequences, imagery, model };
  }
  window.createForesight = createForesight;
  window.VigiaForesight = { model };
})();
