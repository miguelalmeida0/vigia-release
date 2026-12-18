/* Vigia semantic engine, browser side.
   Pushes the current records to the local engine, asks it questions, shows how a question was read,
   offers Sentinel-2 looks and change radar for the place asked about, and draws the answer on the globe.
   Everything degrades to Vigia's plain search when the engine is not running. */
(() => {
  'use strict';
  const BASE = '/api/engine';
  const OFFLINE = 'Semantic engine offline · run python3 engine/server.py';
  const KIND_WORD = {
    heat: 'heat signals',
    civil: 'PT fire reports',
    quake: 'quakes',
    warning: 'warnings',
    station: 'weather points',
  };
  const DAY = 86400000;
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const wait = () => window.VIGIA_ENGINE_MS || 8000;
  const pad = (n) => String(n).padStart(2, '0');
  const day = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const shortDay = (s) =>
    new Date(String(s).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

  async function call(path, body, timeout = wait()) {
    const ctl = new AbortController(),
      t = setTimeout(() => ctl.abort(), timeout);
    try {
      const r = await fetch(BASE + path, {
        method: body ? 'POST' : 'GET',
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
        signal: ctl.signal,
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        const e = new Error(j.error || 'HTTP ' + r.status);
        e.status = r.status;
        throw e;
      }
      return j;
    } finally {
      clearTimeout(t);
    }
  }
  // the person's own clock and offset, so "today" starts at their midnight
  function localIso(d = new Date()) {
    const off = -d.getTimezoneOffset(),
      a = Math.abs(off);
    return (
      day(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) +
      (off >= 0 ? '+' : '-') + pad((a / 60) | 0) + ':' + pad(a % 60)
    );
  }

  // ---------------------------------------------------------------- records
  let pushed = 0, active, pushing, latest;
  function hash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  }
  function slim(r) {
    const o = {
      id: r.id, kind: r.kind, title: r.title, subtitle: r.subtitle, status: r.status,
      country: r.country, source: r.source, when: r.when, until: r.until,
    };
    if (Number.isFinite(r.lon) && Number.isFinite(r.lat)) {
      o.lon = +r.lon.toFixed(4);
      o.lat = +r.lat.toFixed(4);
    }
    if (r.kind !== 'heat' && r.description) o.description = String(r.description).slice(0, 400);
    return o;
  }
  // Called after every feed refresh; sends nothing when the records have not changed.
  async function push(rows) {
    const list = rows.filter((r) => r && r.id && r.kind).map(slim);
    latest = list;
    active = list.map((r) => r.id);
    const print = hash(JSON.stringify(list));
    if (!list.length || print === pushed) return 0;
    pushed = print;
    return (pushing = sendRows(list));
  }
  async function sendRows(list) {
    let calls = 0;
    for (let i = 0; i < list.length; i += 1500) {
      try {
        await call('/records', { rows: list.slice(i, i + 1500) }, 60000);
        calls++;
      } catch {
        pushed = 0; // try again next refresh
        break;
      }
    }
    return calls;
  }

  // ---------------------------------------------------------------- asking
  // Apply explicit constraints before top-k ranking. Relevance cannot override a numeric bound.
  function constrain(q) {
    const text=q.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const bound=text.match(/(?:above|over|greater than|more than|at least|below|under|less than|at most|acima de|abaixo de|>=|<=|>|<|≥|≤)\s*(?:magnitude|mag|m)?\s*(-?\d+(?:[.,]\d+)?)/);
    const plus=text.match(/\bm(?:agnitude)?\s*(\d+(?:[.,]\d+)?)\s*\+/);
    let accepts, label;
    if(plus || (bound && /quake|sism|terremot|magnitude|\bm\s*\d/.test(text) && !/^\s*(?:km|miles|hours|days)\b/.test(text.slice(bound.index+bound[0].length)))) {
      const n=Number((plus||bound)[1].replace(',','.'));
      const op=plus||/^(at least|>=|≥)/.test(bound[0])?'≥':/^(at most|<=|≤)/.test(bound[0])?'≤':/^(under|below|less|abaixo|<)/.test(bound[0])?'<':'>';
      accepts=r=>{
        const m=Number(String(r.status).replace(/^M\s*/i,''));
        return r.kind==='quake' && Number.isFinite(m) && (op==='≥'?m>=n:op==='≤'?m<=n:op==='>'?m>n:m<n);
      };
      label='Magnitude '+op+' '+n;
    } else if (/\b(flood\w*|inunda\w*|cheias?)\b/.test(text)) {
      accepts=r=>r.kind==='warning' && /\b(flood\w*|inunda\w*|cheias?|alluvion\w*|esondazion\w*|hochwasser\w*|crues?)\b/i.test(r.subtitle+' '+r.title);
      label='Explicit flood wording in warning titles only';
    }
    return {ids:accepts && latest ? latest.filter(accepts).map(r=>r.id):active, label};
  }
  async function ask(q) {
    try {
      if (pushing) await Promise.race([pushing, new Promise(r=>setTimeout(r,500))]);
      const {ids,label}=constrain(q);
      const result=await call('/search', { q, now: localIso(), active:ids });
      if(label && ids){
        const allowed=new Set(ids);
        result.records=result.records.filter(hit=>allowed.has(hit.id));
        result.constraint=label;
      }
      return result;
    } catch (e) {
      return {
        offline: true,
        line:
          e.name === 'AbortError'
            ? 'Semantic engine did not answer in ' + Math.round(wait() / 1000) + ' s · plain search'
            : e.status && e.status !== 503 && e.status !== 502
              ? e.message
              : OFFLINE,
      };
    }
  }

  // The question as typed, with the parts the engine understood underlined by role.
  function underline(plan) {
    const q = plan.question || '';
    const spans = (plan.spans || [])
      .filter((s) => ['place', 'time', 'kind', 'concept', 'unknown', 'distance', 'near', 'imagery'].includes(s.role))
      .sort((a, b) => a.start - b.start || b.end - a.end);
    let out = '',
      at = 0;
    for (const s of spans) {
      if (s.start < at) continue;
      out += esc(q.slice(at, s.start)) + '<u data-r="' + s.role + '">' + esc(q.slice(s.start, s.end)) + '</u>';
      at = s.end;
    }
    return out + esc(q.slice(at));
  }
  function reading(plan) {
    const q = plan.question || '',
      said = (role) => [...new Set((plan.spans || []).filter((s) => s.role === role).map((s) => q.slice(s.start, s.end)))];
    const bits = [];
    const p = plan.place;
    if (p) {
      bits.push(
        '<span data-r="place" title="' + esc(p.name + (p.country && p.type === 'city' ? ', ' + p.country : '')) + '">' +
          esc(p.typed ? p.name + ' (you typed ' + p.typed + ')' : p.said || p.name) + '</span>',
      );
      if (plan.radius_km) bits.push('<span data-r="distance">within ' + Math.round(plan.radius_km) + ' km</span>');
    }
    if (plan.time) bits.push('<span data-r="time">' + esc(plan.time.label) + '</span>');
    const kinds = said('kind');
    if (kinds.length) bits.push('<span data-r="kind">' + esc(kinds.join(', ')) + '</span>');
    else if (plan.kinds?.length) bits.push('<span data-r="kind">' + esc(plan.kinds.map((k) => KIND_WORD[k] || k).join(', ')) + '</span>');
    if (plan.imagery && plan.concepts?.length)
      bits.push('<span data-r="concept">looks like ' + esc(plan.concepts[0].label) + '</span>');
    for (const u of plan.unknown || [])
      bits.push('<span data-r="unknown">“' + esc(u) + '” is not on the map · matched by words</span>');
    if (!bits.length) bits.push('<span>by meaning and words</span>');
    return bits.join('<i aria-hidden="true"> · </i>');
  }

  // ---------------------------------------------------------------- satellite looks and change radar
  // One small state machine per answer; `ui` gives back the camera and a re-ask.
  function target(plan) {
    const p = plan.place;
    if (!p) return null;
    if (Number.isFinite(p.lon)) return { lon: p.lon, lat: p.lat, km: Math.min(22.4, Math.max(6.72, (plan.radius_km || 25) * 2)) };
    if (p.bbox) {
      const [w, s, e, n] = p.bbox,
        lat = (s + n) / 2,
        km = Math.max((e - w) * 111.32 * Math.cos((lat * Math.PI) / 180), (n - s) * 111.32);
      return { lon: (w + e) / 2, lat, km: Math.min(22.4, Math.max(6.72, km)) };
    }
    return null;
  }
  // Before and after windows for change radar. The after window spans at least 10 days, because
  // Sentinel-2 sees a place only every 2–5 days and clouds hide many of those looks.
  function windows(plan, now = new Date()) {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const from = plan.time?.from ? new Date(plan.time.from) : null;
    if (from && today - from >= DAY) {
      const f = new Date(Math.min(new Date(from.getFullYear(), from.getMonth(), from.getDate()), today - 10 * DAY));
      return { before: [day(new Date(f - 45 * DAY)), day(new Date(f - DAY))], after: [day(f), day(today)] };
    }
    return { before: [day(new Date(today - 55 * DAY)), day(new Date(today - 15 * DAY))], after: [day(new Date(today - 10 * DAY)), day(today)] };
  }
  async function follow(id, step) {
    const t0 = Date.now();
    for (;;) {
      let j;
      try {
        j = await call('/jobs/' + id);
      } catch (e) {
        return { state: 'error', message: e.message };
      }
      step(j);
      if (j.state === 'done' || j.state === 'error') return j;
      if (Date.now() - t0 > 15 * 60000) return { state: 'error', message: 'Still working after 15 minutes' };
      await new Promise((ok) => setTimeout(ok, window.VIGIA_ENGINE_POLL || 1000));
    }
  }
  const chipUrl = (id) => BASE + '/chip/' + encodeURIComponent(id).replace('%40', '@') + '.png';

  function looks(el, answer, ui) {
    const plan = answer.plan,
      at = target(plan),
      chips = answer.chips || [];
    let html = '';
    if (answer.imageAvailable === false && at) {
      el.hidden = false;
      el.innerHTML = '<p class="lookHint">Satellite comparison is offline. The local MS-CLIP model is unavailable.</p>';
      return;
    }
    if (plan.imagery) {
      html += '<h3>Satellite looks <small>Sentinel-2 · 10 m</small></h3>';
      if (chips.length)
        html +=
          '<p class="lookHint">Ranked by visual similarity. These images alone cannot confirm an event.</p><div class="looks" role="list">' +
          chips
            .map(
              (c, i) =>
                '<button role="listitem" class="look" data-i="' + i + '"><img alt="Sentinel-2 true colour, ' + esc(shortDay(c.date)) +
                '" src="' + chipUrl(c.id) + '" width="112" height="112" loading="lazy"><b>' + esc(shortDay(c.date)) + '</b><small>' +
                esc(c.why?.[0] || '') + '</small></button>',
            )
            .join('') +
          '</div>';
      else if (at) html += '<p class="lookHint" id="lookHint">No Sentinel-2 looks indexed here yet. <button class="link" id="fetchLooks">Fetch looks for this place</button><small>A minute or two · up to two clear scenes</small></p>';
      else html += '<p class="lookHint">Name a place to search its satellite imagery.</p>';
    }
    if (at)
      html +=
        '<div class="radarRow"><button class="link" id="radarBtn">What changed here?</button>' +
        (answer.imagery?.indexed >= 2 ? '<button class="link" id="savedRadar">Compare saved images</button>' : '') + '<small>' +
        (() => {
          const w = windows(plan);
          return esc('Compares ' + shortDay(w.before[0]) + '–' + shortDay(w.before[1]) + ' with ' + shortDay(w.after[0]) + '–' + shortDay(w.after[1]));
        })() +
        '</small></div><div id="radar"></div>';
    el.innerHTML = html;
    el.hidden = !html;
    el.querySelectorAll('.look').forEach((b) => {
      const c = chips[+b.dataset.i];
      b.onclick = () => {
        overlay({ ...current, focus: c.id });
        ui.fit(c.bbox, 6);
      };
    });
    const fetchBtn = el.querySelector('#fetchLooks');
    if (fetchBtn)
      fetchBtn.onclick = async () => {
        const hint = el.querySelector('#lookHint'),
          w = windows(plan);
        hint.textContent = 'Looking for clear Sentinel-2 scenes…';
        let job;
        try {
          job = await call('/chips/index', { lon: at.lon, lat: at.lat, km: at.km, start: plan.time?.from?.slice(0, 10) || w.before[0], end: w.after[1] });
        } catch (e) {
          hint.textContent = e.status === 503 ? OFFLINE : e.message;
          return;
        }
        const j = await follow(job.job, (s) => (hint.textContent = s.message));
        hint.textContent = j.message;
        if (j.state === 'done' && j.added && hint.isConnected) ui.reask();
      };
    const actions = el.querySelectorAll('.radarRow button');
    for (const action of actions) {
      action.onclick = async () => {
        const box = el.querySelector('#radar'),
          w = windows(plan), savedOnly = action.id === 'savedRadar';
        actions.forEach(b => b.disabled = true);
        box.innerHTML = '<p class="lookHint" role="status"></p>';
        const status = box.firstChild;
        status.textContent = savedOnly ? 'Checking saved Sentinel-2 scenes…' : 'Finding a clear look before and after…';
        try {
          const job = await call('/change', { lon: at.lon, lat: at.lat, km: at.km, before: w.before, after: w.after, savedOnly });
          const j = await follow(job.job, (s) => (status.textContent = s.message));
          if (j.state !== 'done' || !j.result) {
            status.textContent = j.message;
          } else if (box.isConnected) radar(box, j, ui);
        } catch (e) {
          status.textContent = e.status === 503 ? OFFLINE : e.message;
        } finally {
          actions.forEach(b => b.disabled = false);
        }
      };
    }
  }
  function inspectPair(box, button, cell) {
    box.querySelector('.scenePair')?.remove();
    box.querySelectorAll('.change').forEach(b=>b.setAttribute('aria-expanded', String(b === button)));
    const pane = document.createElement('section');
    pane.className = 'scenePair';
    pane.setAttribute('aria-label','Inspect satellite comparison');
    const scene = side => {
      const dt = String(cell[side+'_date']).slice(0,16).replace('T',' ');
      const clear = cell[side+'_clear'];
      return '<div><b>'+esc(dt)+' UTC</b><small>'+
        (Number.isFinite(clear) ? Math.round(clear*100)+'% usable · ' : '')+
        esc(cell[side+'_provider'] || 'Sentinel-2 L2A')+'</small><code>'+esc(cell[side+'_scene'] || cell[side+'_id'])+'</code></div>';
    };
    pane.innerHTML = '<header><b>Sentinel-2 · 2.24 km across</b><button type="button" class="link">Close</button></header>'+
      '<div class="sceneSwipe"><img alt="After" src="'+chipUrl(cell.after_id)+'"><img alt="Before" src="'+chipUrl(cell.before_id)+'">'+
      '<i></i><span>'+esc(shortDay(cell.before_date))+'</span><span>'+esc(shortDay(cell.after_date))+'</span></div>'+
      '<input type="range" min="0" max="100" value="50" aria-label="Reveal earlier image">'+
      '<small>Slide to compare · '+cell.lat.toFixed(4)+'°, '+cell.lon.toFixed(4)+'°</small>'+
      '<p>Higher scores mean the images look more different to the model. Season, colour and viewing angle can affect the score. Confirm any incident with a separate source.</p>'+
      '<details><summary>Acquisition details</summary>'+scene('before')+scene('after')+'</details>';
    const input = pane.querySelector('input');
    input.oninput = () => {
      pane.style.setProperty('--swipe',input.value+'%');
      input.setAttribute('aria-valuetext',input.value+'% earlier image');
    };
    input.oninput();
    pane.querySelector('button').onclick = () => {
      pane.remove();
      button.setAttribute('aria-expanded','false');
      button.focus();
    };
    button.after(pane);
    pane.scrollIntoView({block:'nearest'});
  }

  function radar(box, job, ui) {
    const res = job.result,
      cells = res.cells.slice(0, 8);
    box.innerHTML =
      '<p class="note">' + esc(res.note) + '</p><p class="lookHint">' + esc(job.message) + '</p>' +
      (cells.length
        ? '<p class="lookHint">Closest model labels · ranked by image difference. Open a pair to check the original scenes.</p><ol class="changes">' +
          cells
            .map(
              (c, i) =>
                '<li><button class="change" aria-expanded="false" data-i="' + i + '"><span class="pair2"><img alt="Before, ' + esc(shortDay(c.before_date)) + '" src="' +
                chipUrl(c.before_id) + '" width="72" height="72"><img alt="After, ' + esc(shortDay(c.after_date)) + '" src="' + chipUrl(c.after_id) +
                '" width="72" height="72"></span><span><b>' + esc(c.from === c.to ? c.to : c.from + ' → ' + c.to) + '</b><small>' +
                esc(shortDay(c.before_date) + ' → ' + shortDay(c.after_date) + (c.why.length ? ' · ' + c.why.join(' · ') : '')) +
                '</small></span><span class="amt">' + Math.round(c.score * 100) + '<small>score</small></span></button></li>',
            )
            .join('') +
          '</ol>'
        : '<p class="lookHint">Nothing to compare: no place had a clear look in both windows.</p>');
    overlay({ ...current, cells });
    box.querySelectorAll('.change').forEach((b) => {
      const c = cells[+b.dataset.i];
      b.onclick = () => {
        if (b.getAttribute('aria-expanded') === 'true') {
          b.nextElementSibling?.querySelector('button')?.click();
          return;
        }
        inspectPair(box, b, c);
        overlay({ ...current, cells, focus: c.cell });
        ui.fit(c.bbox, 6);
      };
    });
  }

  // ---------------------------------------------------------------- globe overlay
  let current = {},
    G = null;
  function overlay(state) {
    current = state || {};
    G?.set(current);
  }
  function circle(lon, lat, km, n = 72) {
    const out = [],
      d = km / 6371,
      p1 = (lat * Math.PI) / 180,
      l1 = (lon * Math.PI) / 180;
    for (let i = 0; i <= n; i++) {
      const b = (i / n) * 2 * Math.PI,
        p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b)),
        l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
      out.push((l2 * 180) / Math.PI, (p2 * 180) / Math.PI);
    }
    return out;
  }
  function box(b, n = 6) {
    const [w, s, e, nn] = b,
      out = [];
    const edge = (x0, y0, x1, y1) => {
      for (let i = 0; i < n; i++) out.push(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n);
    };
    edge(w, nn, e, nn);
    edge(e, nn, e, s);
    edge(e, s, w, s);
    edge(w, s, w, nn);
    out.push(w, nn);
    return out;
  }
  if (window.VigiaGlobe)
    VigiaGlobe.use('answer', (c) => {
      const T = c.THREE;
      const area = new T.LineSegments(new T.BufferGeometry(), c.lineMaterial([0.62, 0.8, 1], 0.85));
      const prints = new T.LineSegments(new T.BufferGeometry(), c.lineMaterial([1, 0.78, 0.42], 1));
      const hot = new T.LineSegments(new T.BufferGeometry(), c.lineMaterial([1, 1, 1], 1));
      for (const [o, k] of [[area, 4], [prints, 5], [hot, 7]]) {
        o.renderOrder = k;
        o.frustumCulled = false;
        c.scene.add(o);
      }
      let thumbs = [],
        state = {};
      function set(s) {
        state = s || {};
        const p = state.place;
        area.geometry.dispose();
        area.geometry = c.lineGeometry(
          p ? [Number.isFinite(p.lon) && state.radius_km ? circle(p.lon, p.lat, state.radius_km) : p.bbox ? box(p.bbox, 24) : []] : [],
          1.0008,
        );
        const items = [...(state.chips || []).map((x) => ({ key: x.id, bbox: x.bbox, img: x.id })), ...(state.cells || []).map((x) => ({ key: x.cell, bbox: x.bbox, img: x.after_id }))];
        prints.geometry.dispose();
        prints.geometry = c.lineGeometry(items.filter((x) => x.key !== state.focus).map((x) => box(x.bbox)), 1.0009, items.filter((x) => x.key !== state.focus).map(() => 0.75));
        hot.geometry.dispose();
        hot.geometry = c.lineGeometry(items.filter((x) => x.key === state.focus).map((x) => box(x.bbox)), 1.001);
        for (const t of thumbs) t.el.remove();
        thumbs = items.slice(0, 6).map((x) => {
          const el = document.createElement('div');
          el.className = 'gthumb';
          el.innerHTML = '<img alt="" src="' + chipUrl(x.img) + '">';
          el.hidden = true;
          c.hud.append(el);
          return { el, x };
        });
        c.request();
      }
      G = { set };
      set(current);
      return {
        frame: () => 0,
        after() {
          const v = c.view();
          if (v.h > 0.3 || !thumbs.length) return; // thumbnails only once the camera is close
          const size = v.W < 600 ? 48 : 70,
            blocks = [...c.hud.querySelectorAll('.gblock')].map((b) => [b.offsetLeft, b.offsetTop, b.offsetLeft + b.offsetWidth, b.offsetTop + b.offsetHeight]);
          for (const t of thumbs) {
            const [w, , , n] = t.x.bbox,
              s = c.screenOf(w, n);
            if (!s) continue;
            const r = [s[0] + 6, s[1] - size / 2, s[0] + 6 + size, s[1] + size / 2];
            if (blocks.some((b) => r[0] < b[2] && r[2] > b[0] && r[1] < b[3] && r[3] > b[1])) continue; // never under a panel
            t.el.style.setProperty('--s', size + 'px');
            c.label(t.el, s[0], s[1], { dx: 6, w: size, h: size, prio: t.x.key === state.focus ? 40 : 20 });
          }
        },
        probe: () => ({
          answerArea: area.geometry.attributes.position?.count || 0,
          footprints: (prints.geometry.attributes.position?.count || 0) / 2 / 24 + (hot.geometry.attributes.position?.count || 0) / 2 / 24,
          thumbs: thumbs.filter((t) => !t.el.hidden).length,
        }),
      };
    });

  window.VigiaEngine = { push, ask, reading, underline, looks, overlay, windows, target, chipUrl, OFFLINE, localIso };
})();
