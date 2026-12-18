function createAnalysis(api) {
  const dlg = document.querySelector('#lab'),
    q = (s) => dlg.querySelector(s),
    qa = (s) => [...dlg.querySelectorAll(s)],
    esc = api.esc,
    H = 3600000,
    clamp = (n, a, b) => Math.max(a, Math.min(b, n)),
    utc = (t) => new Date(t).toISOString().slice(5, 16).replace('T', ' '),
    atHour = () => Math.floor(Date.now() / H) * H;
  let area = null,
    centerOverride = null,
    mode,
    explicit = false,
    dispose = () => {},
    refresh = () => {},
    focus,
    rows = [],
    feeds,
    caseOnly = false,
    cursor = null,
    baseTime = 0,
    timer,
    epoch = 0;
  const known = (k) => feeds.some((s) => s.key === k && s.status === 'Received');
  function shimmer(name) {
    return (
      '<span class="loadRows" role="status" aria-label="' + name + '"><i></i><i></i><i></i><i></i></span>'
    );
  }
  function scan(name) {
    return (
      '<section class="mapScan" role="status" aria-label="' +
      name +
      '"><div class="scanLines"><i></i><i></i><i></i></div>' +
      shimmer(name) +
      '<strong>' +
      name +
      '</strong></section>'
    );
  }
  function snapshot() {
    feeds = api.sources();
    const now = Date.now();
    rows = feeds
      .flatMap((f) => f.rows)
      .filter((r) =>
        r.kind === 'warning'
          ? Date.parse(r.until) > now && Date.parse(r.when) <= now
          : r.kind === 'civil' ||
            (Date.parse(r.when) <= now && now - Date.parse(r.when) < (r.kind === 'station' ? 3 : 24) * H),
      );
    for (const item of api.caseData().items) {
      if (!['live', 'weather', 'thermal', 'cyber'].includes(item.view) || rows.some((r) => r.id === item.id))
        continue;
      rows.push({
        id: item.id,
        title: item.title,
        when: new Date(item.at).toISOString(),
        kind: 'saved',
        status: item.level,
        source: item.source,
        fields: {},
        color: '#bdabff',
        snapshot: true,
        description: item.summary,
      });
    }
    rows.sort((a, b) => Date.parse(b.when) - Date.parse(a.when));
    if (!focus?.area) focus = rows.find((r) => r.id === focus?.id) || null;
  }
  function sync() {
    if (!dlg.open) return;
    if (cursor === null || cursor === baseTime) baseTime = atHour();
    snapshot();
    refresh();
  }
  function open(tab = 'terrain', fromCase = false, here = false) {
    clearInterval(timer);
    mode = null;
    area = null;
    centerOverride = null;
    if (here) {
      const cam = api.getCamera(),
        [lon, lat] = api.unproj(cam.x, cam.y);
      if (lon >= -26 && lon <= 61 && lat >= 32 && lat <= 73)
        centerOverride = { lon, lat, title: 'Map center' };
    }

    api.stop();
    caseOnly = fromCase;
    focus = api.selected();
    explicit = !!focus;
    baseTime = atHour();
    cursor = null;
    snapshot();
    if (fromCase) focus = rows.find((r) => api.caseData().items.some((i) => i.id === r.id));
    const destination = fromCase
      ? 'Cases'
      : focus
        ? 'Report'
        : {
            thermal: 'Fire & heat',
            weather: 'Weather',
            cyber: 'Cyber',
            monitor: 'Exercise',
            fires: 'Archive',
          }[api.getView()] || 'Monitor';
    dlg.innerHTML =
      '<header><button id="leaveLab" aria-label="Vigia home">' +
      document.querySelector('.brand').innerHTML.replace('Vigia', '<span>Vigia</span>') +
      '</button><nav>' +
      [
        ['terrain', 'Terrain'],
        ['connections', 'Connections'],
        ['compare', 'Compare'],
        ['consequences', 'Consequences'],
        ['imagery', 'Imagery'], ['sensors','Sensors'],
      ]
        .map(([k, v]) => '<button data-tab="' + k + '">' + v + '</button>')
        .join('') +
      '</nav><button id="closeLab" aria-label="Return to ' +
      destination +
      '"><svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M17 10H3m6-6-6 6 6 6"/></svg><span>' +
      destination +
      '</span></button></header><main id="labMain"></main>';
    q('#leaveLab').onclick = () => {
      dlg.close();
      api.home();
    };
    q('#closeLab').onclick = () => {
      if (!api.exitAnalysis()) {
        dlg.close();
        if (fromCase) api.cases();
      }
    };
    dlg.oncancel = (e) => {
      if (api.exitAnalysis()) e.preventDefault();
    };
    qa('[data-tab]').forEach((b) => (b.onclick = () => change(b.dataset.tab)));
    dlg.showModal();
    dlg.tabIndex = -1;
    dlg.focus({ preventScroll: true });
    change(tab);
    timer = setInterval(() => {
      if (!document.hidden && Date.now() - baseTime >= H) sync();
    }, 120000);
  }
  function change(tab) {
    if (tab === mode) return;
    if (
      tab === 'compare' &&
      mode !== 'terrain' &&
      focus?.point &&
      ['quake', 'heat'].includes(focus.kind) &&
      Number.isFinite(Date.parse(focus.when))
    )
      cursor = Math.min(baseTime, Math.floor(Date.parse(focus.when) / H) * H);
    if (!explicit && mode === 'connections' && tab !== 'connections' && !focus?.point) {
      focus = null;
      cursor = null;
    }
    if (mode === 'terrain' && area && !focus?.point && tab !== 'terrain') {
      focus = area;
      explicit = true;
    }
    epoch++;
    stopOps();
    dispose();
    dispose = refresh = () => {};
    mode = tab;
    qa('[data-tab]').forEach((b) => b.setAttribute('aria-pressed', String(tab === b.dataset.tab)));
    const currentTab=q('[data-tab][aria-pressed=true]');
    if(currentTab){
      const nav=currentTab.parentNode;
      if(nav.scrollWidth>nav.clientWidth)nav.scrollLeft=currentTab.offsetLeft-(nav.clientWidth-currentTab.offsetWidth)/2;
    }
    const main = q('#labMain');
    main.dataset.mode = tab;
    api.route();
    main.innerHTML = '<section id="stage"></section><aside id="inspector"></aside>';
    main.scrollTop = 0;
    ({ terrain, connections, compare, consequences, imagery, sensors: () => { dispose = window.sensorDesk(q("#stage"),q("#inspector"),foresightOrigin(),()=>rows,esc); } })[tab]();
  }
  dlg.addEventListener('close', () => {
    if (dlg.open) return;
    api.route(true);
    epoch++;
    stopOps();
    dispose();
    clearInterval(timer);
    dlg.replaceChildren();
  });
  function inspect(r, extra = '') {
    if (r?.area)
      return (
        '<div class="detailBox"><small>Search origin</small><h3>' +
        esc(r.title) +
        '</h3><div class="labBtns"><button data-go="terrain">Terrain</button>' +
        (mode === 'compare'
          ? '<button data-go="connections">Connections</button>'
          : '<button data-go="compare">Compare</button>') +
        '</div></div>'
      );
    if (!r) return '<p>Select a report to inspect its evidence.</p>';
    return (
      '<div class="detailBox"><small>' +
      esc(r.source) +
      '</small><h3>' +
      esc(r.title) +
      '</h3><b style="color:' +
      r.color +
      '">' +
      esc(r.status) +
      '</b><p>' +
      esc(r.snapshot ? 'Saved snapshot · ' + api.time(r.when) : api.time(r.when)) +
      '</p>' +
      extra +
      '<div class="labBtns">' +
      (mode !== 'connections' ? '<button data-go="connections">Connections</button>' : '') +
      (r.point && mode !== 'terrain' ? '<button data-go="terrain">Terrain</button>' : '') +
      (r.point && mode !== 'compare' ? '<button data-go="compare">Compare</button>' : '') +
      (r.point && mode !== 'consequences' ? '<button data-go="consequences">Consequences</button>' : '') +
      (r.point && mode !== 'imagery' ? '<button data-go="imagery">Imagery</button>' : '') +
      (!r.snapshot ? '<button data-go="record">Open report</button>' : '') +
      '</div></div>'
    );
  }
  dlg.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]')?.dataset.go;
    if (!go) return;
    if (go === 'record' && focus) {
      const r = focus;
      dlg.close();
      api.show(r);
      return;
    }
    explicit = true;
    if (go === 'compare' && focus?.when)
      cursor = Math.min(baseTime, Math.floor(Date.parse(focus.when) / H) * H);
    if (go === 'connections') caseOnly = false;
    change(go);
  });
  const types = {
    heat: 'Satellite heat',
    quake: 'Earthquake',
    civil: 'Fire report',
    warning: 'Warning',
    station: 'Weather station',
    saved: 'Saved evidence',
    incident: 'Incident article',
    campaign: 'Campaign article',
    extortion: 'Ransomware article',
  };
  const list = (items) =>
    items
      .map(
        (r, i) =>
          '<button data-choice="' +
          i +
          '" aria-pressed="' +
          (r.id === focus?.id) +
          '"><i style="background:' +
          r.color +
          '"></i><span>' +
          esc(r.title) +
          '<small>' +
          esc(types[r.kind]) +
          ' · ' +
          esc(r.status) +
          '</small></span></button>',
      )
      .join('');
  const bind = (items, fn) =>
    qa('[data-choice]').forEach(
      (b) =>
        (b.onclick = () => {
          focus = items[+b.dataset.choice];
          explicit = true;
          fn();
        }),
    );
  const fresh = async (path) => {
    const res = await fetch(path, { cache: 'no-store', signal: AbortSignal.timeout(path.startsWith('/api/cloud/')?22000:14000) });
    if (!res.ok) throw Error('Unavailable');
    const data = await res.json();
    if (
      !Number.isFinite(Date.parse(data.at)) ||
      Math.abs(Date.now() - Date.parse(data.at)) > 300000 ||
      Math.abs(Date.now() - Date.parse(data.serverDate || data.at)) > 300000
    )
      throw Error('Stale');
    return JSON.parse(data.body);
  };
  const rad = Math.PI / 180,
    km = 111.195;
  const distance = (a, b) =>
    12742 *
    Math.asin(
      Math.min(
        1,
        Math.sqrt(
          Math.sin(((a.lat - b.lat) * rad) / 2) ** 2 +
            Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((a.lon - b.lon) * rad) / 2) ** 2,
        ),
      ),
    );
  const pos = (lon, lat, z) => [
    ((lon + 180) / 360) * 2 ** z,
    ((1 - Math.asinh(Math.tan(lat * rad)) / Math.PI) / 2) * 2 ** z,
  ];
  const mapCache = new Map();
  function layer(path) {
    const hit = mapCache.get(path);
    if (hit && Date.now() - hit.t < 600000) return hit.promise;
    const promise = fetch('/api/' + path, { signal: AbortSignal.timeout(28000) })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .catch(() => {
        mapCache.delete(path);
        return null;
      });
    if (mapCache.size >= 12) mapCache.delete(mapCache.keys().next().value);
    mapCache.set(path, { t: Date.now(), promise });
    return promise;
  }
  function nearestRoads(origin, roads) {
    const sx = Math.cos(origin.lat * rad),
      best = new Map();
    for (const r of roads) {
      let prev;
      for (const [lon, lat] of r.line) {
        const x = (lon - origin.lon) * sx,
          y = lat - origin.lat;
        if (prev) {
          const dx = prev.x - x,
            dy = prev.y - y,
            t = clamp(-(x * dx + y * dy) / (dx * dx + dy * dy || 1), 0, 1);
          const d = Math.hypot(x + t * dx, y + t * dy) * km;
          if (d < (best.get(r.name)?.d ?? Infinity))
            best.set(r.name, { ...r, d, lon: lon + (t * dx) / sx, lat: lat + t * dy });
        }
        prev = { x, y };
      }
    }
    return [...best.values()].sort((a, b) => a.d - b.d);
  }
  let radius = 25;
  const operationsCache = new Map(),
    reportsOfCapacity = new Map();
  const keyPoint = (p) => [p.lat.toFixed(4), p.lon.toFixed(4)].join(',');
  function opRequest(path, ttl) {
    const prev = operationsCache.get(path);
    if (prev && Date.now() - prev.time < ttl) return prev.data;
    const data = fetch('/api/ops/' + path, { cache: 'no-store', signal: AbortSignal.timeout(17000) })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const result = await r.json();
        if (
          (path === 'traffic' || (path.startsWith('regional/') && result.live !== false)) &&
          !(Math.abs(Date.now() - Date.parse(result.at)) <= 300000)
        )
          throw Error();
        if (path === 'traffic' || path.startsWith('regional/')) {
          if (!Array.isArray(result.items)) throw Error('Traffic schema');
          for (const item of result.items) {
            for (const field of ['start', 'end']) {
              if (item[field] == null) continue;
              if (typeof item[field] === 'string') item[field] = Date.parse(item[field]);
              if (!Number.isFinite(item[field]) || !Number.isFinite(new Date(item[field]).valueOf()))
                throw Error('Invalid notice time');
            }
            item.type = String(item.type || 'Notice');
          }
        }
        return result;
      })
      .catch(() => {
        if (operationsCache.get(path)?.data === data) operationsCache.delete(path);
        return null;
      });
    if (operationsCache.size > 100) operationsCache.delete(operationsCache.keys().next().value);
    operationsCache.set(path, { time: Date.now(), data });
    return data;
  }
  function drawOperations(ctx, xy, data, factor) {
    if (data.pathLine?.length) {
      ctx.beginPath();
      data.pathLine.forEach(([lon, lat], i) => {
        const a = xy(lon, lat);
        if (i) ctx.lineTo(...a);
        else ctx.moveTo(...a);
      });
      ctx.strokeStyle = '#07121d';
      ctx.lineWidth = 6 * factor;
      ctx.stroke();
      ctx.strokeStyle = '#6bdcff';
      ctx.lineWidth = 3.5 * factor;
      ctx.stroke();
    }
    for (const r of data.notices || []) {
      const [x, y] = xy(r.lon, r.lat);
      ctx.beginPath();
      ctx.arc(x, y, 7 * factor, 0, Math.PI * 2);
      ctx.fillStyle = r.closure ? '#e65349' : '#ffb554';
      ctx.fill();
      ctx.lineWidth = 1.5 * factor;
      ctx.strokeStyle = '#13171c';
      ctx.stroke();
      ctx.fillStyle = '#11161a';
      ctx.fillRect(x - 4 * factor, y - factor, 8 * factor, 2 * factor);
    }
  }
  let stopOps = () => {};
  function impact(panel, origin, paint) {
    stopOps();
    // Natural Earth 1:50m mainland polygon for selecting the national feed.
    const mainland = [
      [-8.777148, 41.941064],
      [-8.682959, 42.008496],
      [-8.589648, 42.052734],
      [-8.538086, 42.069336],
      [-8.322559, 42.115088],
      [-8.266064, 42.137402],
      [-8.213086, 42.133691],
      [-8.204199, 42.111865],
      [-8.173584, 42.069385],
      [-8.139307, 42.039941],
      [-8.12998, 42.018164],
      [-8.21333, 41.9271],
      [-8.224756, 41.89585],
      [-8.18125, 41.836963],
      [-8.173535, 41.819971],
      [-8.15249, 41.811963],
      [-8.094434, 41.814209],
      [-7.990967, 41.851904],
      [-7.92085, 41.883643],
      [-7.896387, 41.870557],
      [-7.693066, 41.888477],
      [-7.644678, 41.873975],
      [-7.612598, 41.857959],
      [-7.512598, 41.835986],
      [-7.403613, 41.833691],
      [-7.268555, 41.864404],
      [-7.209619, 41.895264],
      [-7.19834, 41.929395],
      [-7.195361, 41.955225],
      [-7.17793, 41.97168],
      [-7.147119, 41.981152],
      [-7.099121, 41.964209],
      [-7.030469, 41.950635],
      [-6.865527, 41.945264],
      [-6.833203, 41.96416],
      [-6.777295, 41.958496],
      [-6.703613, 41.93457],
      [-6.618262, 41.942383],
      [-6.575342, 41.913086],
      [-6.55752, 41.874121],
      [-6.552588, 41.789551],
      [-6.558984, 41.704053],
      [-6.542187, 41.67251],
      [-6.484668, 41.664404],
      [-6.391699, 41.665381],
      [-6.308057, 41.642187],
      [-6.243115, 41.601807],
      [-6.22168, 41.560449],
      [-6.2125, 41.532031],
      [-6.244336, 41.515918],
      [-6.289355, 41.455029],
      [-6.403125, 41.375391],
      [-6.565918, 41.303711],
      [-6.690137, 41.214502],
      [-6.775781, 41.107715],
      [-6.882812, 41.062402],
      [-6.915527, 41.038037],
      [-6.928467, 41.009131],
      [-6.857715, 40.87832],
      [-6.835889, 40.77749],
      [-6.818359, 40.654053],
      [-6.829834, 40.619092],
      [-6.835693, 40.483154],
      [-6.852051, 40.443262],
      [-6.847949, 40.410986],
      [-6.821777, 40.37627],
      [-6.810156, 40.343115],
      [-6.858887, 40.300732],
      [-6.948437, 40.251611],
      [-7.014697, 40.20835],
      [-7.032617, 40.16792],
      [-7.027832, 40.142627],
      [-6.916406, 40.056836],
      [-6.896094, 40.021826],
      [-6.911182, 39.937109],
      [-6.975391, 39.798389],
      [-7.036719, 39.713965],
      [-7.047412, 39.705566],
      [-7.117676, 39.681689],
      [-7.454102, 39.680664],
      [-7.535693, 39.661572],
      [-7.524219, 39.644727],
      [-7.445117, 39.536182],
      [-7.362695, 39.47832],
      [-7.335449, 39.465137],
      [-7.305762, 39.338135],
      [-7.172412, 39.135205],
      [-7.042969, 39.10708],
      [-6.997949, 39.056445],
      [-7.00625, 38.985254],
      [-7.046045, 38.907031],
      [-7.125488, 38.826953],
      [-7.219922, 38.770508],
      [-7.281543, 38.714551],
      [-7.286377, 38.649365],
      [-7.305957, 38.566846],
      [-7.335791, 38.501465],
      [-7.343018, 38.457422],
      [-7.106396, 38.181006],
      [-6.974805, 38.194434],
      [-6.957568, 38.187891],
      [-6.981104, 38.121973],
      [-7.022852, 38.044727],
      [-7.07251, 38.030029],
      [-7.185449, 38.006348],
      [-7.292236, 37.906445],
      [-7.378906, 37.786377],
      [-7.443945, 37.728271],
      [-7.503516, 37.585498],
      [-7.496045, 37.523584],
      [-7.467187, 37.428027],
      [-7.406152, 37.179443],
      [-7.493604, 37.168311],
      [-7.834131, 37.005713],
      [-7.939697, 37.00542],
      [-8.136768, 37.077051],
      [-8.484326, 37.100049],
      [-8.597656, 37.121338],
      [-8.739111, 37.074609],
      [-8.848437, 37.075684],
      [-8.935352, 37.016016],
      [-8.997803, 37.032275],
      [-8.92627, 37.166064],
      [-8.81416, 37.430811],
      [-8.818555, 37.592432],
      [-8.791846, 37.732812],
      [-8.822656, 37.871875],
      [-8.878955, 37.958691],
      [-8.802246, 38.183838],
      [-8.810937, 38.299756],
      [-8.881104, 38.44668],
      [-8.668311, 38.424316],
      [-8.733984, 38.482422],
      [-8.798877, 38.518164],
      [-8.861621, 38.509961],
      [-8.914795, 38.512109],
      [-9.095996, 38.455225],
      [-9.186719, 38.438184],
      [-9.213281, 38.448096],
      [-9.203369, 38.538965],
      [-9.250391, 38.656738],
      [-9.177832, 38.687793],
      [-9.093311, 38.69668],
      [-9.021484, 38.746875],
      [-8.977051, 38.80293],
      [-9.000488, 38.903027],
      [-8.938086, 38.998096],
      [-8.791602, 39.078174],
      [-8.86748, 39.065967],
      [-8.954297, 39.016064],
      [-9.091016, 38.834668],
      [-9.135791, 38.742773],
      [-9.252295, 38.712793],
      [-9.356738, 38.6979],
      [-9.410205, 38.70752],
      [-9.474121, 38.730859],
      [-9.479736, 38.798779],
      [-9.474756, 38.85293],
      [-9.431445, 38.960449],
      [-9.414355, 39.112109],
      [-9.352832, 39.248145],
      [-9.357227, 39.284277],
      [-9.374756, 39.338281],
      [-9.319629, 39.391113],
      [-9.251416, 39.426025],
      [-9.148291, 39.542578],
      [-9.004053, 39.820557],
      [-8.837842, 40.115674],
      [-8.851318, 40.151807],
      [-8.886621, 40.179443],
      [-8.872656, 40.259082],
      [-8.772412, 40.605664],
      [-8.731592, 40.650928],
      [-8.684619, 40.752539],
      [-8.673975, 40.916504],
      [-8.655566, 41.029492],
      [-8.659814, 41.086279],
      [-8.674609, 41.154492],
      [-8.738379, 41.284668],
      [-8.805664, 41.56001],
      [-8.81084, 41.651953],
      [-8.75542, 41.698389],
      [-8.846387, 41.705176],
      [-8.887598, 41.7646],
      [-8.878223, 41.83208],
      [-8.777148, 41.941064],
    ];
    let pt = false;
    for (let i = 1; i < mainland.length; i++) {
      const [x, y] = mainland[i - 1],
        [a, b] = mainland[i];
      if (y > origin.lat !== b > origin.lat && origin.lon < x + ((a - x) * (origin.lat - y)) / (b - y))
        pt = !pt;
    }
    const state = { hs: [], notices: [], pathLine: [] };
    let current = 'overview',
      pop,
      traffic,
      wards,
      roads = [],
      chosen = null,
      simulation = '',
      busy = false,
      scope = '',
      lastRadius = radius;
    const wrap = panel.querySelector('#impact'),
      assets = panel.querySelector('#assets');
    let demand = 0,
      threshold = 60,
      lostFacility = '';
    let job = 0,
      preferred = null,
      careKind = '',
      pageSize = 25;
    const rank = (h) =>
      h.referenceOnly
        ? 5
        : h.category === 'Hospital' || !h.category
          ? h.emergency === 'yes'
            ? 0
            : 1
          : h.category === 'Urgent care'
            ? 2
            : h.category === 'Clinic'
              ? 3
              : 4;
    const slots = () =>
      [...state.hs]
        .filter((h) => h.id === preferred || rank(h) < 4)
        .sort(
          (a, b) => (a.id === preferred ? -1 : rank(a)) - (b.id === preferred ? -1 : rank(b)) || a.d - b.d,
        )
        .slice(0, 3);
    async function runTrips() {
      const targets = slots();
      if (!targets.length || busy) return;
      const id = ++job;
      busy = true;
      planHidden = false;
      roads = [];
      chosen = null;
      render();
      publish();
      const failed = [];
      for (const h of targets) {
        if (!panel.isConnected || id !== job) return;
        const result = await opRequest('journey/' + keyPoint(origin) + '/' + keyPoint(h), 1800000);
        if (!panel.isConnected || id !== job) return;
        if (result?.line?.length) {
          const trip = { h, ...result };
          roads.push(trip);
          chosen ??= trip;
        } else failed.push({ h });
        if (!wrap.querySelector('details[open]')) render();
        publish();
        if (h !== targets.at(-1)) await new Promise((r) => setTimeout(r, 1050));
      }
      if (!panel.isConnected || id !== job) return;
      roads.push(...failed);
      busy = false;
      if (!wrap.querySelector('details[open]')) render();
      publish();
    }
    function autoCare() {
      if (current === 'care' && state.ready && !busy && !roads.length && slots().length) runTrips();
    }
    function scenario() {
      let places = 0,
        baseline = 0,
        unknown = 0,
        removed = 0;
      for (const r of roads) {
        if (!r.line || r.minutes > threshold) continue;
        const c = capacity(r.h);
        if (c) baseline += c.beds;
        if ((simulation && r.refs.includes(simulation)) || lostFacility === r.h.id) {
          removed++;
          continue;
        }
        if (c) places += c.beds;
        else unknown++;
      }
      return {
        demand,
        threshold,
        excludedFacility: lostFacility || null,
        places,
        lostPlaces: baseline - places,
        unknown,
        removed,
        unallocated: Math.max(0, demand - places),
      };
    }
    function balance() {
      const value = scenario();
      return (
        value.places +
        ' reported places · ' +
        value.lostPlaces +
        ' places excluded by this scenario' +
        (value.demand ? ' · ' + value.unallocated + ' unallocated' : '') +
        (value.unknown ? ' · ' + value.unknown + ' unknown capacity' : '')
      );
    }
    const capacity = (h) => {
      const c = reportsOfCapacity.get(h.id);
      return c && Date.now() - c.time < 1800000 ? c : null;
    };
    function nearby() {
      state.notices = (traffic?.items || [])
        .filter((r) => r.end == null || r.end > Date.now())
        .map((n) => ({ ...n, d: distance(origin, n) }))
        .filter((n) => n.d <= radius)
        .sort((a, b) => a.d - b.d);
    }
    const tones = ['#62deff', '#ce9bff', '#ffbf57'];
    let planHidden = false;
    const surface = q('#landView') || q('#localMap');
    const watcher = new ResizeObserver(() => {
      if (panel.isConnected && state.activePath) plan();
    });
    if (surface) watcher.observe(surface);
    function plan() {
      const host = q('#landView') || q('#localMap');
      if (!host || !panel.isConnected) return;
      q('#routePlan')?.remove();
      if (!state.activePath) {
        if ((busy || (!state.ready && !state.failed)) && ['care', 'routes'].includes(current)) {
          host.insertAdjacentHTML(
            'beforeend',
            '<section id="routePlan">' + scan(busy ? 'Tracing routes' : 'Locating facilities') + '</section>',
          );
        }
        return;
      }
      const box = document.createElement('section');
      box.id = 'routePlan';
      host.append(box);
      box.classList.toggle('folded', planHidden);
      box.onpointerdown = box.ondblclick = (e) => e.stopPropagation();
      box.onclick = (e) => {
        e.stopPropagation();
        const b = e.target.closest('[data-trip]');
        if (!b) return;
        if (b.dataset.trip === 'toggle') {
          planHidden = !planHidden;
          plan();
          return;
        }
        chosen = roads[+b.dataset.trip];
        render();
        publish();
      };
      const routes = roads.filter((r) => r.line?.length),
        letter = (i) => 'ABC'[i],
        index = roads.indexOf(chosen);
      const toggle =
        '<button data-trip="toggle">' + (planHidden ? 'Compare paths ↗' : 'Regional view') + '</button>';
      if (planHidden) {
        box.innerHTML = toggle;
        return;
      }
      const width = Math.max(280, host.clientWidth),
        height = Math.max(220, host.clientHeight);
      const geography = routes
        .flatMap((r) => r.line.concat([[r.h.lon, r.h.lat]]))
        .concat([[origin.lon, origin.lat]]);
      const xs = geography.map((p) => pos(...p, 0)[0]),
        ys = geography.map((p) => pos(...p, 0)[1]);
      const left = Math.min(...xs),
        right = Math.max(...xs),
        top = Math.min(...ys),
        bottom = Math.max(...ys);
      const span = Math.min(
        256 * 2 ** 18,
        (width - 98) / Math.max(1e-8, right - left),
        (height - 204) / Math.max(1e-8, bottom - top),
      );
      const scale = span / (40075017 * Math.cos(origin.lat * rad));
      const zoom = clamp(Math.floor(Math.log2(span / 256)), 5, 18);
      const tileWidth = span / 2 ** zoom;
      const west = ((left + right) * span) / 2 - width / 2,
        north = ((top + bottom) * span) / 2 - height / 2;
      const xy = (p) => pos(...p, 0).map((v, i) => +(v * span - (i ? north : west)).toFixed(1));
      const d = (line) => 'M' + line.map((p) => xy(p).join(',')).join('L');
      const track = (r, i) =>
        '<path d="' +
        d(r.line) +
        '" data-trip="' +
        i +
        '" stroke="' +
        tones[i] +
        '" stroke-width="' +
        (6 + 6 * (routes.length - i - 1)) +
        '"/>';
      const start = xy([origin.lon, origin.lat]);
      const used = [start];
      const ends = routes
        .map((r, i) => {
          const [x, y] = xy([r.h.lon, r.h.lat]);
          let a = x,
            b = y;
          for (let t = 0; t < 24 && used.some(([u, v]) => Math.hypot(u - a, v - b) < 38); t++) {
            a = clamp(x + Math.sin(t * 2.4) * (42 + t * 3), 22, width - 22);
            b = clamp(y + Math.cos(t * 2.4) * (42 + t * 3), 74, height - 74);
          }
          used.push([a, b]);
          return (
            '<g data-trip="' +
            i +
            '"><path stroke="' +
            tones[i] +
            '" stroke-width="2" d="M' +
            x +
            ',' +
            y +
            ' L' +
            a +
            ',' +
            b +
            '"/><circle cx="' +
            a +
            '" cy="' +
            b +
            '" r="15" fill="' +
            tones[i] +
            '" stroke="' +
            (chosen === r ? 'white' : '#101418') +
            '" stroke-width="3"/><text x="' +
            a +
            '" y="' +
            (b + 5) +
            '" text-anchor="middle" fill="#091118" font-size="14" font-weight="700">' +
            letter(i) +
            '</text></g>'
          );
        })
        .join('');
      const metres = 10 ** Math.floor(Math.log10(95 / scale)),
        unit = metres * scale < 28 ? metres * 3 : metres;
      box.innerHTML =
        '<div class="mapBase"></div>' +
        '<svg viewBox="0 0 ' +
        width +
        ' ' +
        height +
        '" fill="none" stroke-linecap="round" stroke-linejoin="round"><path class="roadsFallback" stroke="#394852" stroke-width="1.5" d="' +
        (state.lines || []).map((r) => d(r.line)).join('') +
        '"/>' +
        routes.map(track).join('') +
        routes
          .map(
            (r, i) =>
              '<path d="M' +
              start +
              ' L' +
              xy(r.line[0]) +
              ' M' +
              xy(r.line.at(-1)) +
              ' L' +
              xy([r.h.lon, r.h.lat]) +
              '" stroke="' +
              tones[i] +
              '" stroke-width="1.6" stroke-dasharray="2 5"/>',
          )
          .join('') +
        '<path class="march" d="' +
        d(chosen.line) +
        '" stroke="#101720" stroke-width="2" stroke-dasharray="4 11" pointer-events="none"/><circle r="8" cx="' +
        start[0] +
        '" cy="' +
        start[1] +
        '" fill="white" stroke="#13171a" stroke-width="4"/>' +
        ends +
        '</svg><header>' +
        routes
          .map(
            (r, i) =>
              '<button data-trip="' +
              i +
              '" aria-pressed="' +
              (r === chosen) +
              '" style="--ink:' +
              tones[i] +
              '"><b>' +
              letter(i) +
              '</b> ' +
              r.minutes +
              ' min</button>',
          )
          .join('') +
        toggle +
        '</header><footer><div style="--ink:' +
        tones[index] +
        '"><b>' +
        letter(index) +
        ' · ' +
        chosen.km +
        ' km</b> ' +
        esc(VigiaNames.name(chosen.h)) +
        '</div><small>● Start　↑ N　 OSRM · OpenFreeMap · © OpenStreetMap</small><span style="width:' +
        unit * scale +
        'px">' +
        (unit >= 1000 ? unit / 1000 + ' km' : unit + ' m') +
        '</span></footer>';
      box.insertAdjacentHTML('beforeend',scan('Drawing street map'));
      VigiaStreets.draw(box.querySelector('.mapBase'),{
        width,height,left:west,top:north,span,avoid:used.map(([x,y])=>[x,y,18,18]),
        done:status=>{
          box.querySelector('.mapScan')?.remove();
          if(status==='ready')box.classList.add('mapped');
          else box.insertAdjacentHTML('beforeend','<small class="tileFail">Map tiles incomplete</small>');
        }
      });
    }

    function publish() {
      if (!state.path || !panel.isConnected) return;
      state.activePath = ['care', 'routes'].includes(current) ? chosen : null;
      state.pathLine = state.activePath?.line || [];
      state.flags = state.activePath ? screen(chosen) : [];
      paint(state);
      plan();
    }
    function screen(r) {
      if (!r.line) return ['No model result'];
      const issues = [];
      if (lostFacility === r.h.id) issues.push('Simulated facility loss');
      if (r.minutes > threshold) issues.push('Beyond time limit');
      if (r.snap > 300)
        issues.push('Road access is up to ' + r.snap + ' m from a selected point. Check the last stretch.');
      if (capacity(r.h)?.beds === 0) issues.push('No reported places');
      if (simulation && r.refs.includes(simulation)) issues.push('Scenario conflict');
      if (!traffic || traffic.live === false) issues.push('Live traffic unverified');
      if (traffic) {
        for (const n of traffic.items) {
          if (n.end != null && n.end <= Date.now()) continue;
          if (distance(n, origin) > r.km + 2) continue;
          const near = nearestRoads(n, [{ name: 'path', line: r.line }])[0];
          if (near?.d <= 0.25)
            issues.push(
              (traffic.live === false ? 'Mapped works' : n.closure ? 'Closure notice' : 'Traffic notice') +
                ' near ' +
                n.name,
            );
        }
      }
      return [...new Set(issues)];
    }
    const number = (n) => (n == null ? '—' : Math.round(n).toLocaleString('en-GB'));
    function render() {
      if (!panel.isConnected) return;
      const n = pop?.counts?.[radius],
        events = state.notices,
        list = state.hs;
      const stamp = traffic
        ? (traffic.source || 'Infraestruturas de Portugal') +
          ' · ' +
          utc(traffic.at) +
          ' UTC · ' +
          (traffic.live === false
            ? 'Mapped works only' + (traffic.capped ? ' · Partial sample' : '')
            : !traffic.source
              ? traffic.layers + '/3 layers'
              : 'Road bulletins')
        : traffic === null
          ? 'Source unavailable'
          : 'Checking road data…';
      const noticeCount = traffic ? events.length : traffic === undefined ? '…' : '—';
      const group =
        wards?.items
          .map((r) => ({ ...r, d: distance(origin, r) }))
          .sort((a, b) => a.d - b.d)
          .slice(0, 3) || [];
      const card = (title, value) => '<div><small>' + title + '</small><strong>' + value + '</strong></div>';
      assets.hidden = current !== 'overview';
      const labels = { overview: 'Area', traffic: 'Traffic', care: 'Care', routes: 'Access' };
      const tabs =
        '<div class="opsTabs">' +
        Object.entries(labels)
          .map(
            ([k, v]) =>
              '<button data-ops="' + k + '" aria-pressed="' + (current === k) + '">' + v + '</button>',
          )
          .join('') +
        '</div>';
      let detail = '';
      if (current === 'overview') {
        detail =
          '<div class="opsStats">' +
          card('Residents', n == null ? (pop === undefined ? '…' : '—') : '≈ ' + number(n)) +
          card('Care sites', state.ready ? list.length : '—') +
          card(traffic?.live === false ? 'Mapped works' : 'Notices', noticeCount) +
          '</div><p>' +
          (n == null
            ? 'Population estimate unavailable'
            : '<a target="_blank" rel="noopener" href="https://human-settlement.emergency.copernicus.eu/ghs_pop2023.php">GHSL 2025</a> · Residents inside ' +
              radius +
              ' km. Actual exposure depends on the hazard footprint.') +
          '</p><button id="reviewAccess">Find care and routes <span>→</span></button>';
      }
      if (current === 'traffic') {
        detail =
          '<div class="pair"><b>Road notices</b><button id="refreshOps">Refresh</button></div><p>' +
          stamp +
          '</p>' +
          events
            .map(
              (e) =>
                '<details><summary><strong>' +
                esc(e.name) +
                '</strong> · ' +
                (e.closure ? 'Full closure mentioned' : esc(e.type.replace(/([a-z])([A-Z])/g, '$1 $2'))) +
                ' · ' +
                e.d.toFixed(1) +
                ' km</summary><p>' +
                esc(e.note) +
                '</p><small>' +
                esc(e.direction || '') +
                ' · ' +
                (e.start ? new Date(e.start).toISOString().slice(0, 10) : 'Start unknown') +
                ' → ' +
                (e.end ? new Date(e.end).toISOString().slice(0, 10) : 'End unknown') +
                '</small></details>',
            )
            .join('') +
          (events.length
            ? ''
            : traffic
              ? traffic.live === false
                ? '<p>No mapped works found in the returned sample.</p>'
                : '<p>No notices in this radius from the available layers.</p>'
              : '') +
          (traffic === undefined
            ? '<span class="sk"><i></i><i></i></span>'
            : traffic?.live === false
              ? '<p>Amber marks mapped construction centres. Live traffic is unverified. Confirm conditions with local authorities.</p>'
              : '<p>Red indicates a closure mention. Check schedules and direction before travel. Missing reports cannot confirm access.</p>') +
          (pt && !traffic?.source
            ? '<a target="_blank" rel="noopener" href="https://servicos.infraestruturasdeportugal.pt/pt-pt/viajar-na-estrada/transito-em-tempo-real">Infraestruturas de Portugal ↗</a>'
            : traffic
              ? '<a target="_blank" rel="noopener" href="' +
                esc(traffic.url) +
                '">' +
                esc(traffic.source) +
                ' ↗</a>'
              : '');
      }
      if (current === 'care') {
        const visible = list
          .map((h, i) => ({ h, i }))
          .filter(({ h }) => !careKind || h.category === careKind)
          .sort((a, b) => rank(a.h) - rank(b.h) || a.h.d - b.h.d);
        const categories = [...new Set(list.map((h) => h.category || 'Hospital'))].sort();
        const choices = categories
          .map(
            (c) =>
              '<option ' +
              (c === careKind ? 'selected' : '') +
              ' value="' +
              esc(c) +
              '">' +
              esc(c) +
              ' · ' +
              list.filter((h) => h.category === c).length +
              '</option>',
          )
          .join('');
        const mapped = state.directory;
        if (!wrap.dataset.sync) {
          wrap.dataset.sync = 'yes';
          wrap.addEventListener(
            'toggle',
            (e) => {
              if (
                current === 'care' &&
                e.target.matches('.facility') &&
                e.target.isConnected &&
                !wrap.querySelector('.facility[open]')
              )
                render();
            },
            true,
          );
        }
        detail =
          (!state.ready
            ? state.failed
              ? '<p>Facility directory unavailable. Coverage is unknown.</p><button id="careRetry">Retry search</button>'
              : shimmer('Finding care facilities')
            : '') +
          (busy
            ? '<div class="building" role="status">Mapping drives · ' +
              roads.length +
              ' of ' +
              slots().length +
              '</div>'
            : '') +
          (roads.length
            ? '<div class="careRoutes">' +
              roads
                .map(
                  (r, i) =>
                    '<button data-path="' +
                    i +
                    '" style="--ink:' +
                    tones[i] +
                    '" aria-pressed="' +
                    (r === chosen) +
                    '" ' +
                    (!r.line ? 'disabled' : '') +
                    '><b>' +
                    'ABC'[i] +
                    '</b><strong>' +
                    esc(VigiaNames.name(r.h)) +
                    '</strong><span>' +
                    (r.line ? r.minutes + ' min · ' + r.km + ' km' : 'Route unavailable') +
                    '</span></button>',
                )
                .join('') +
              '</div>'
            : '') +
          (chosen
            ? '<div class="careTrip"><a target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&amp;origin=' +
              keyPoint(origin) +
              '&amp;destination=' +
              keyPoint(chosen.h) +
              '&amp;travelmode=driving">Open directions ↗</a><button id="scenarioLink">Test outages →</button></div><p>' +
              (chosen.h.authority === 'CQC England' ? 'Approximate postcode. Confirm the entrance. ' : '') +
              esc(screen(chosen).join(' · ') || 'Modelled drive · Confirm access before travel') +
              '</p>'
            : '') +
          '<div class="pair"><b>Care directory</b><small>' +
          list.length +
          ' within ' +
          radius +
          ' km</small></div>' +
          (mapped
            ? '<p>' +
              esc((mapped.sources || ['OpenStreetMap']).join(' · ')) +
              (mapped.base ? ' · ' + esc(mapped.base.slice(0, 10)) : '') +
              ' · Coverage may be incomplete.</p>'
            : '') +
          '<select id="careKind" aria-label="Facility type"><option value="">All facility types</option>' +
          choices +
          '</select>' +
          (state.ready && !slots().length && list.length
            ? '<p>No hospital or clinic matched. Choose a facility below to map a drive.</p>'
            : '') +
          '<p>OSRM estimates car trips to nearby hospitals and clinics. Confirm emergency services and availability directly.</p>' +
          (visible.length
            ? ''
            : state.ready
              ? '<p>No matching sites in the returned directory.</p>' +
                (radius < 50 ? '<button id="extendCare">Expand to 50 km</button>' : '')
              : '') +
          visible
            .slice(0, pageSize)
            .map(({ h, i }) => {
              const c = capacity(h);
              return (
                '<details class="facility"><summary>' +
                esc(VigiaNames.name(h)) +
                '<small>' +
                esc(h.category || 'Hospital') +
                ' · ' +
                h.d.toFixed(1) +
                ' km' +
                (h.emergency === 'yes' ? ' · Emergency tag' : '') +
                (c ? ' · ' + c.beds + ' confirmed by operator' : '') +
                '</small></summary>' +
                (VigiaNames.name(h)!==h.name?'<p>Directory name · <bdi>'+esc(h.name)+'</bdi></p>':'') +
                (h.address ? '<p>' + esc(VigiaNames.address(h.address,h.countryKey)) + '</p>' : '') +
                (h.hours ? '<p>Listed hours · ' + esc(h.hours) + '</p>' : '') +
                (h.registry
                  ? '<a href="' +
                    esc(h.registry) +
                    '" target="_blank" rel="noopener">' +
                    esc(h.authority || 'Kartverket') +
                    ' record ↗</a> '
                  : '') +
                (h.referenceOnly
                  ? '<p>Registered place name only. Current service unverified.</p>'
                  : '<button data-drive="' +
                    i +
                    '">Map drive here</button> ' +
                    (h.authority
                      ? ''
                      : '<a href="https://www.openstreetmap.org/' +
                        esc(h.id) +
                        '" target="_blank" rel="noopener">Map record ↗</a>')) +
                (rank(h) > 3
                  ? ''
                  : (c
                      ? '<p>' +
                        esc(c.source) +
                        ' · ' +
                        utc(c.time) +
                        ' UTC</p><button data-clear-bed="' +
                        i +
                        '">Withdraw</button>'
                      : '') +
                    '<form data-bed="' +
                    i +
                    '"><b>Log a capacity check</b><p>Only enter numbers confirmed by the facility. This local note expires in 30 minutes. Leave out patient details.</p><label>Patients they can accept now<input aria-label="Patients they can accept now" type="number" min="0" max="9999" placeholder="e.g. 4" required></label><label>Who confirmed it?<input aria-label="Who confirmed it?" maxlength="80" placeholder="e.g. Admissions desk by phone" required></label><button>Save confirmation</button></form>') +
                '</details>'
              );
            })
            .join('') +
          (visible.length > pageSize ? '<button id="moreCare">Show more facilities</button>' : '') +
          (!pt
            ? '<p>Local capacity needs direct facility confirmation. No inpatient feed connected here.</p>'
            : '<h4>Regional inpatient context</h4>' +
              (group.length
                ? '<p>' +
                  esc(wards.month) +
                  ' · SNS reporting units by mapped proximity. Occupancy cannot establish available emergency beds.</p>' +
                  group
                    .map(
                      (g) =>
                        '<div class="opsItem">' +
                        esc(VigiaNames.name(g)) +
                        '<small>' +
                        number(g.beds) +
                        ' beds · ' +
                        (g.occupancy ?? '—') +
                        '% occupancy</small></div>',
                    )
                    .join('')
                : '<p>No regional release available.</p>') +
              '<a target="_blank" rel="noopener" href="https://transparencia.sns.gov.pt/explore/dataset/ocupacao-do-internamento/">SNS source ↗</a>');
      }
      if (current === 'routes') {
        const refs = [...new Set(roads.flatMap((r) => r.refs || []))].sort();
        const affected = roads.filter((r) => r.line && screen(r).length);
        detail =
          '<b>Hospital access screen</b><p>Compare the three nearest mapped facilities. Running this sends the origin and facility coordinates to the public OSRM car routing service.</p>' +
          (busy
            ? '<span class="sk" role="status" aria-label="Comparing paths"><i></i><i></i><i></i></span>'
            : '') +
          '<button id="testAccess" ' +
          (busy || !list.length ? 'disabled' : '') +
          '>' +
          (busy ? 'Checking paths…' : roads.length ? 'Recheck paths' : 'Compare paths') +
          '</button>' +
          '<p>' +
          stamp +
          ' · No traffic adjustment. Estimates exclude evacuation demand and queues.</p>' +
          (refs.length
            ? '<label>Test a road outage</label><select id="outage" aria-label="Road outage"><option value="">Baseline · no assumed outage</option>' +
              refs
                .map(
                  (ref) => '<option ' + (ref === simulation ? 'selected' : '') + '>' + esc(ref) + '</option>',
                )
                .join('') +
              '</select>'
            : '') +
          (roads.length
            ? '<label>Test facility loss</label><select id="lostFacility" aria-label="Facility loss"><option value="">All facilities included</option>' +
              roads
                .map(
                  (r) =>
                    '<option value="' +
                    esc(r.h.id) +
                    '" ' +
                    (lostFacility === r.h.id ? 'selected' : '') +
                    '>' +
                    esc(VigiaNames.name(r.h)) +
                    '</option>',
                )
                .join('') +
              '</select><div class="opsInputs"><label>People needing care<input type="number" min="0" max="1000000" id="demand" placeholder="Enter count" value="' +
              (demand || '') +
              '"></label><label>Time limit<select id="threshold" aria-label="Time limit">' +
              [15, 30, 45, 60, 90, 120]
                .map(
                  (v) =>
                    '<option value="' +
                    v +
                    '" ' +
                    (threshold === v ? 'selected' : '') +
                    '>' +
                    v +
                    ' min</option>',
                )
                .join('') +
              '</select></label></div><p class="opsImpact">' +
              (simulation || lostFacility ? 'Scenario' : 'Baseline') +
              ' · ' +
              affected.length +
              ' of ' +
              roads.filter((r) => r.line).length +
              ' modelled paths flagged for review.<br><b id="balance">' +
              balance() +
              '</b></p><p>Counts include flagged paths within the time limit. Only simulated outages remove paths. Unallocated means no reported place in this sample.</p>'
            : '') +
          roads
            .map((r, i) => {
              const c = capacity(r.h),
                issues = screen(r);
              return (
                '<button data-path="' +
                i +
                '" aria-pressed="' +
                (chosen === r) +
                '" ' +
                (!r.line ? 'disabled' : '') +
                '><strong><span style="color:' +
                tones[i] +
                '">' +
                'ABC'[i] +
                '　</span>' +
                esc(VigiaNames.name(r.h)) +
                '</strong><small>' +
                (r.line ? r.minutes + ' min · ' + r.km + ' km' : 'Path unavailable') +
                ' · ' +
                (c ? c.beds + ' reported places' : 'Capacity unknown') +
                '</small><span>' +
                esc(issues.join(' · ') || 'No detected conflict in checked data') +
                '</span></button>'
              );
            })
            .join('') +
          '<p>A, B and C mark modelled drives. Dashes follow your selection. Traffic checks flag notices within 250 m. Road scenarios match reported road references and do not reroute. Confirm all paths and receiving arrangements.</p><a href="https://project-osrm.org/" target="_blank" rel="noopener">OSRM · © OpenStreetMap contributors</a>';
      }
      wrap.innerHTML =
        tabs +
        '<div class="opsBody">' +
        (state.directory?.partial && current !== 'traffic'
          ? '<p class="limited">Partial care directory · Additional facilities may exist.</p>' : '') +
        detail +
        '</div>' +
        (current !== 'overview' ? '<button id="opsExport">Download assessment ↓</button>' : '');
      if (roads.some(r=>r.line) && ['care','routes'].includes(current)) {
        const action=document.createElement('button');
        action.className='toOps';
        action.textContent='Test routes in Operations →';
        action.onclick=()=>window.VigiaOps.open({area:{title:origin.title||origin.name||keyPoint(origin), origin:[+origin.lon,+origin.lat],
          at:new Date().toISOString(),routes:roads.filter(r=>r.line).map(({line,h,km,minutes,snap,refs,at})=>({line,h,km,minutes,snap,refs,at}))}});
        wrap.querySelector('.opsBody').prepend(action);
      }
      function select(k) {
        current = k;
        autoCare();
        render();
        publish();
        if (innerWidth < 901) (k === 'care' ? surface : wrap)?.scrollIntoView({ block: 'start' });
      }
      wrap.querySelectorAll('[data-ops]').forEach((b) => (b.onclick = () => select(b.dataset.ops)));
      if (q('#reviewAccess')) q('#reviewAccess').onclick = () => select('care');
      if (q('#refreshOps')) q('#refreshOps').onclick = () => loadTraffic(true);
      if (q('#demand')) {
        q('#demand').oninput = (e) => {
          demand = clamp(Math.trunc(+e.target.value), 0, 1000000);
          q('#balance').textContent = balance();
        };
        q('#lostFacility').onchange = (e) => {
          lostFacility = e.target.value;
          render();
          publish();
        };
        q('#threshold').onchange = (e) => {
          threshold = +e.target.value;
          render();
          publish();
        };
      }
      if (q('#outage'))
        q('#outage').onchange = (e) => {
          simulation = e.target.value;
          chosen = roads.find((r) => r.refs?.includes(simulation)) || roads.find((r) => r.line);
          render();
          publish();
        };
      if (q('#testAccess')) q('#testAccess').onclick = runTrips;
      if (q('#careKind'))
        q('#careKind').onchange = (e) => {
          careKind = e.target.value;
          pageSize = 25;
          render();
        };
      if (q('#moreCare'))
        q('#moreCare').onclick = () => {
          pageSize += 40;
          render();
        };
      if (q('#scenarioLink')) q('#scenarioLink').onclick = () => select('routes');
      if (q('#extendCare'))
        q('#extendCare').onclick = () => {
          q('#radius').value = '50';
          q('#radius').dispatchEvent(new Event('change'));
        };
      if (q('#careRetry')) q('#careRetry').onclick = () => q('#radius').dispatchEvent(new Event('change'));
      qa('[data-drive]').forEach(
        (b) =>
          (b.onclick = () => {
            preferred = list[+b.dataset.drive].id;
            scope = slots()
              .map((h) => h.id)
              .join('|');
            busy = false;
            runTrips();
          }),
      );
      qa('[data-path]').forEach(
        (b) =>
          (b.onclick = () => {
            chosen = roads[+b.dataset.path];
            planHidden = false;
            render();
            publish();
            if (innerWidth < 901) (q('#landView') || q('#localMap'))?.scrollIntoView({ block: 'center' });
          }),
      );
      qa('[data-bed]').forEach(
        (f) =>
          (f.onsubmit = (e) => {
            e.preventDefault();
            const [places, source] = f.querySelectorAll('input');
            if (!source.value.trim()) return;
            reportsOfCapacity.set(list[+f.dataset.bed].id, {
              time: Date.now(),
              source: source.value.trim(),
              beds: +places.value,
            });
            render();
          }),
      );
      qa('[data-clear-bed]').forEach(
        (b) =>
          (b.onclick = () => {
            reportsOfCapacity.delete(list[+b.dataset.clearBed].id);
            render();
          }),
      );
      if (q('#opsExport'))
        q('#opsExport').onclick = () =>
          download(
            'vigia-assessment.json',
            JSON.stringify(
              {
                generated: new Date().toISOString(),
                area: keyPoint(origin),
                radiusKm: radius,
                residentsGHSL2025: n ?? null,
                careCoverage: !state.ready ? 'unknown' : state.directory.partial ? 'partial' : 'listed facilities only',
                careSources: state.directory?.sources || [],
                trafficSource: stamp,
                notices: events,
                inpatientSNS: wards ? { month: wards.month, units: group } : null,
                facilities: list.map((h) => ({ id: h.id, name: h.name, display: VigiaNames.name(h), operatorCheck: capacity(h) })),
                scenario: scenario(),
                hypotheticalOutage: simulation || null,
                paths: roads.map((r) => ({
                  name: r.h.name, display: VigiaNames.name(r.h),
                  km: r.km,
                  minutes: r.minutes,
                  checks: screen(r),
                  references: r.refs,
                })),
                limits:
                  'Planning estimates only. OSRM / OpenStreetMap contributors. Verify traffic, hospital availability and route safety independently. Directory may be incomplete.',
              },
              null,
              2,
            ),
          );
    }
    let trafficJob = 0, trafficExpiry;
    function scheduleNotices() {
      clearTimeout(trafficExpiry);
      if (!traffic || !panel.isConnected) return;
      const now = Date.now();
      const until = traffic.live === false ? Infinity : Date.parse(traffic.at) + 300000;
      if (now >= until) {
        traffic = null;
        return;
      }
      const next = traffic.items.reduce((t, n) => n.end > now ? Math.min(t, n.end) : t, until);
      if (Number.isFinite(next)) trafficExpiry = setTimeout(() => {
        if (!panel.isConnected) return;
        scheduleNotices();
        nearby();
        if (current !== 'care') render();
        publish();
      }, Math.max(1, next - now));
    }
    async function loadTraffic(force = false) {
      const token = ++trafficJob;
      const endpoint = pt ? 'traffic' : 'regional/' + keyPoint(origin);
      if (force) operationsCache.delete(endpoint);
      let fresh = await opRequest(endpoint, 115000);
      if (pt && !fresh) fresh = await opRequest('regional/' + keyPoint(origin), 115000);
      if (token !== trafficJob || !panel.isConnected) return;
      traffic = fresh;
      scheduleNotices();
      nearby();
      if (current !== 'care' && !wrap.querySelector('input:focus,[aria-expanded=true]')) render();
      publish();
    }
    function update(data) {
      Object.assign(state, data);
      nearby();
      const next = slots()
        .map((h) => h.id)
        .join('|');
      if (next !== scope || lastRadius !== radius) {
        job++;
        scope = next;
        careKind = '';
        pageSize = 25;
        lastRadius = radius;
        roads = [];
        chosen = null;
        busy = false;
        simulation = '';
        lostFacility = '';
      }
      autoCare();
      if (current !== 'care' || !wrap.querySelector('details[open]')) render();
      publish();
    }
    opRequest('population/' + keyPoint(origin), 3600000).then((r) => {
      pop = r;
      if (current === 'overview') render();
    });
    if (pt)
      opRequest('wards', 3600000).then((r) => {
        wards = r;
        if (current === 'care' && !wrap.querySelector('details[open]')) render();
      });
    loadTraffic();
    const interval = setInterval(() => {
      if (!document.hidden && panel.isConnected) loadTraffic();
    }, 120000);
    const expiry = setInterval(() => {
      if (!panel.isConnected) return;
      for (const [id, c] of reportsOfCapacity)
        if (Date.now() - c.time >= 1800000) {
          reportsOfCapacity.delete(id);
          render();
        }
    }, 15000);
    const resume = () => {
      if (!document.hidden && panel.isConnected) loadTraffic();
    };
    document.addEventListener('visibilitychange', resume);
    stopOps = () => {
      watcher.disconnect();
      q('#routePlan')?.remove();
      document.removeEventListener('visibilitychange', resume);
      clearInterval(interval);
      clearInterval(expiry);
      clearTimeout(trafficExpiry);
    };
    return update;
  }

  function access(origin, z = 8, paint = () => {}) {
    const box = q('#access');
    if (!box) return;
    const [x, y] = pos(origin.lon, origin.lat, z).map(Math.floor),
      path = [z, x, y].join('/');
    const panel = document.createElement('section');
    box.replaceChildren(panel);

    let hospitals,
      roads,
      selected,
      all = false,
      emergency = false;
    panel.innerHTML =
      '<div class="pair"><h3>Nearby infrastructure</h3><select id="radius" aria-label="Search radius">' +
      [5, 10, 25, 50]
        .map(
          (n) => '<option ' + (radius === n ? 'selected' : '') + ' value="' + n + '">' + n + ' km</option>',
        )
        .join('') +
      '</select></div><div id="impact"></div><div id="assets"></div>';
    const updateImpact = impact(panel, origin, paint);
    const render = () => {
      if (!panel.isConnected) return;
      const hs = (hospitals?.items || [])
        .map((h) => ({ ...h, d: distance(h, origin) }))
        .filter((h) => h.d <= radius && (!emergency || h.emergency === 'yes'))
        .sort(
          (a, b) =>
            Number(!['Hospital', 'Clinic', undefined].includes(a.category)) -
              Number(!['Hospital', 'Clinic', undefined].includes(b.category)) || a.d - b.d,
        );
      const rs = nearestRoads(origin, roads?.items || []).filter((r) => r.d <= radius);
      const items = [...hs, ...rs];
      const status = (data, count) =>
        data === undefined
          ? '<span class=sk><i></i></span>'
          : data === null
            ? 'Layer unavailable'
            : count + ' in range';
      const section = (data, label, values) =>
        '<div class="pair assetHead"><b>' +
        label +
        '</b><small>' +
        status(data, values.length) +
        '</small></div>' +
        values
          .slice(0, all ? Infinity : 3)
          .map(
            (v) =>
              '<button data-asset="' +
              items.indexOf(v) +
              '" aria-pressed="' +
              (v.id === selected?.id) +
              '"><span>' +
              esc(VigiaNames.name(v)) +
              '<small>' +
              esc(v.road || 'Facility · ' + (v.category || 'Hospital')) +
              '</small></span><b>' +
              v.d.toFixed(1) +
              ' km</b></button>',
          )
          .join('');
      const sources = [hospitals, roads].filter(Boolean).map((d) => Date.parse(d.base || d.at));
      const [u, v] = pos(origin.lon, origin.lat, z);
      const edge =
        (Math.min(u - x, 1 - u + x, v - y, 1 - v + y) * 40075 * Math.cos(origin.lat * rad)) / 2 ** z;
      const note =
        (edge < radius ? 'Partial coverage. Search extends beyond this tile. ' : '') +
        (hospitals?.partial ? 'Partial care directory. ' : 'Care listings may be incomplete. ') +
        'Roads use the terrain tile. Confirm road closures, emergency services and capacity locally.';
      const point = origin.lat.toFixed(4) + '°, ' + origin.lon.toFixed(4) + '°';
      const citation =
        '© OpenStreetMap contributors · ODbL' +
        (sources.length ? ' · ' + utc(Math.min(...sources)) + ' UTC' : '');
      q('#assets').innerHTML =
        '<div id="accessStatus"><small>' +
        point +
        '</small>' +
        (edge < radius
          ? '<p class="limited">Road layer only · tile edge ≈ ' + edge.toFixed(1) + ' km away</p>'
          : '') +
        (hospitals?.partial ? '<p class="limited">Partial care directory · Other facilities may exist in this area.</p>' : '') +
        section(hospitals, 'Care sites', hs) +
        '<label><input type="checkbox" id="emergency" ' +
        (emergency ? 'checked' : '') +
        '> Emergency tagged yes only</label>' +
        section(roads, 'Major roads', rs) +
        '</div>' +
        (selected
          ? '<div class="selectionNote"><b>' +
            esc(VigiaNames.name(selected)) +
            '</b> · ' +
            selected.d.toFixed(1) +
            ' km <a target="_blank" rel="noopener" href="' +
            esc(selected.registry || 'https://www.openstreetmap.org/' + selected.id) +
            '">Map record ↗</a>' +
            (origin.kind && !origin.area ? '<button id="attachAsset">Attach to case</button>' : '') +
            '</div>'
          : '') +
        '<div class="labBtns">' +
        (hs.length > 3 || rs.length > 3
          ? '<button id="allAssets">' + (all ? 'Show fewer' : 'Show all') + '</button>'
          : '') +
        (roads === null || hospitals === null ? '<button id="retryAccess">Retry</button>' : '') +
        (sources.length ? '<button id="briefAccess">Export brief ↓</button>' : '') +
        '</div><p>' +
        note +
        '</p><a target="_blank" rel="noopener" href="https://www.openstreetmap.org/copyright">' +
        citation +
        '</a>';
      q('#emergency').onchange = (e) => {
        emergency = e.target.checked;
        selected = null;
        render();
      };
      if (q('#attachAsset'))
        q('#attachAsset').onclick = (e) => {
          api.collect(
            [origin],
            VigiaNames.name(selected) +
              ' · ' +
              selected.d.toFixed(1) +
              ' km from ' +
              point +
              ' · ' +
              (selected.road || 'Emergency tag ' + selected.emergency) +
              ' · ' +
              (selected.registry || 'https://www.openstreetmap.org/' + selected.id) +
              ' · ' +
              citation +
              ' · ' +
              note,
          );
          e.target.textContent = 'Saved to ' + api.caseData().name;
          e.target.disabled = true;
        };
      if (q('#allAssets'))
        q('#allAssets').onclick = () => {
          all = !all;
          render();
        };
      if (q('#retryAccess')) q('#retryAccess').onclick = () => access(origin, z, paint);
      if (q('#briefAccess'))
        q('#briefAccess').onclick = () =>
          download(
            'vigia-access.txt',
            [
              'Vigia · Local access assessment',
              new Date().toISOString(),
              origin.title || 'Selected point',
              point + ' · ' + radius + ' km',
              origin.source || '',
              origin.when || '',
              note,
              'Hospitals · ' + status(hospitals, hs.length) + (emergency ? ' · emergency tagged only' : ''),
              'Major roads · ' + status(roads, rs.length),
              ...items.map(
                (v) =>
                  VigiaNames.name(v) +
                  ' · ' +
                  v.d.toFixed(2) +
                  ' km · ' +
                  (v.road || 'Emergency tag ' + v.emergency) +
                  ' · ' +
                  (v.registry || 'https://www.openstreetmap.org/' + v.id),
              ),
              citation,
              'https://www.openstreetmap.org/copyright',
            ].join('\n'),
          );
      qa('[data-asset]').forEach(
        (b) =>
          (b.onclick = () => {
            const v = items[+b.dataset.asset];
            selected = v.id === selected?.id ? null : v;
            render();
            if (innerWidth < 901 && mode === 'terrain') q('#landView').scrollIntoView({ block: 'center' });
          }),
      );
      updateImpact({
        origin,
        hs,
        rs,
        selected,
        lines: roads?.items || [],
        path,
        directory: hospitals,
        failed: hospitals === null,
        ready: !!hospitals,
      });
    };
    let lookup = 0;
    function search() {
      const id = ++lookup;
      hospitals = undefined;
      selected = null;
      render();
      const supplement = z >= 8 ? layer('hospitals/' + path) : Promise.resolve(null);
      layer('hospitals/around/' + keyPoint(origin) + '/' + radius).then(async (d) => {
        if (id !== lookup || !panel.isConnected) return;
        const more = d ? null : await supplement;
        if (id !== lookup || !panel.isConnected) return;
        hospitals = d || (more?.items?.length ? { ...more, partial: true, sources: ['OSM hospital layer'] } : null);
        render();
        if (!d?.sources) return;
        const extra = await supplement;
        if (!extra?.items?.length || id !== lookup || !panel.isConnected) return;
        const byId = new Map((d?.items || []).map((h) => [h.id, h]));
        const registered = (d?.items || []).filter((h) => h.authority && h.category === 'Hospital');
        for (const h of extra.items) {
          if (distance(h, origin) > radius || registered.some((v) => distance(v, h) < 0.2)) continue;
          byId.set(h.id, { ...byId.get(h.id), ...h, category: 'Hospital' });
        }
        if (!byId.size) return;
        const merge = () => {
          if (id !== lookup || !panel.isConnected) return;
          if (panel.querySelector('.facility[open]')) {
            panel.addEventListener('toggle', merge, { capture: true, once: true });
            return;
          }
          hospitals = {
            ...d,
            at: d?.at || extra.at,
            items: [...byId.values()],
            sources: [...(d?.sources || []), 'OSM hospital layer'],
          };
          render();
        };
        merge();
      });
    }
    q('#radius').onchange = (e) => {
      radius = +e.target.value;
      search();
    };
    search();
    (z < 8 ? Promise.resolve(null) : layer('roads/' + path)).then((d) => {
      roads = d;
      render();
    });
  }
  function download(name, body) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([body], { type: 'text/plain;charset=utf-8' }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  function localMap(origin, matches, data, limit) {
    const { lines, hs, selected } = data;
    const host = q('#localMap');
    if (!host) return;
    const w = host.clientWidth,
      h = host.clientHeight;
    const canvas = document.createElement('canvas'),
      ratio = Math.min(2, devicePixelRatio);
    canvas.width = w * ratio;
    canvas.height = h * ratio;
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    const scale = (0.43 * h) / Math.max(radius, limit);
    const xy = (lon, lat) => [
      w / 2 + (lon - origin.lon) * km * Math.cos(origin.lat * rad) * scale,
      h / 2 - (lat - origin.lat) * km * scale,
    ];
    const dot = (x, y, r, color) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    };
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const kind of ['primary', 'secondary', 'trunk', 'motorway']) {
      ctx.beginPath();
      for (const r of lines)
        if (r.road === kind)
          r.line.forEach(([lon, lat], i) => {
            const [x, y] = xy(lon, lat);
            if (i) ctx.lineTo(x, y);
            else ctx.moveTo(x, y);
          });
      ctx.lineWidth = ['primary', 'secondary'].includes(kind) ? 1.1 : 2;
      ctx.strokeStyle = ctx.lineWidth < 2 ? '#766952' : '#c3a66f';
      ctx.stroke();
    }
    drawOperations(ctx, xy, data, 1);
    dot(w / 2, h / 2, limit * scale, '#438be11c');
    ctx.setLineDash([4, 5]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#8cc6ffad';
    ctx.stroke();
    ctx.setLineDash([]);
    const pins = [],
      labels = [];
    function label(x, y, name, color) {
      ctx.font = '500 12px system-ui';
      const width = ctx.measureText(name).width + 10;
      const left = x + width + 9 > w ? x - width - 9 : x + 9;
      if (
        left < 0 ||
        left + width > w ||
        y < 12 ||
        y > h - 12 ||
        labels.some(([a, b, c]) => Math.abs(y - b) < 22 && left < a + c && left + width > a)
      )
        return;
      labels.push([left, y, width]);
      ctx.fillStyle = '#0d1115e6';
      ctx.fillRect(left, y - 10, width, 20);
      ctx.fillStyle = color;
      ctx.fillText(name, left + 5, y + 4);
    }
    if (selected) {
      const [x, y] = xy(selected.lon, selected.lat);
      dot(x, y, 13, '#fff');
      label(x, y, VigiaNames.name(selected), '#fff');
    }
    for (const v of hs) {
      const [x, y] = xy(v.lon, v.lat);
      dot(x, y, 8, '#175bc2');
      ctx.fillStyle = 'white';
      ctx.fillRect(x - 4, y - 1, 8, 2);
      ctx.fillRect(x - 1, y - 4, 2, 8);
      pins.push({ x, y, v });
      label(x, y, VigiaNames.name(v), '#93caff');
    }
    for (const { r } of matches)
      if (r.point) {
        const [x, y] = xy(r.lon, r.lat);
        dot(x, y, 5, '#0d1115');
        dot(x, y, 3.8, r.color);
        pins.push({ x, y, v: r });
        label(x, y, r.title, '#dfe5eb');
      }
    dot(w / 2, h / 2, 7, 'white');
    dot(w / 2, h / 2, 4, '#0d1115');
    ctx.font = '500 12px system-ui';
    ctx.fillStyle = '#c9d6e5';
    ctx.fillRect(15, h - 19, (scale * limit) / 2, 2);
    ctx.fillText(limit / 2 + ' km', 15, h - 25);
    ctx.fillText('N ↑', w - 32, 21);
    host.replaceChildren(canvas, ...host.querySelectorAll('#routePlan'));
    function hit(e) {
      return pins.find((p) => Math.hypot(p.x - e.offsetX, p.y - e.offsetY) < 10)?.v;
    }
    canvas.onmousemove = (e) => {
      const v = hit(e);
      canvas.style.cursor = v ? 'pointer' : 'default';
      canvas.title = v?.title || VigiaNames.name(v) || '';
    };
    canvas.onclick = (e) => {
      const v = hit(e);
      if (!v) return;
      if (v.title) q('[data-pair="' + matches.findIndex((m) => m.r === v) + '"]')?.click();
      else {
        const i = hs.indexOf(v);
        if (!q('[data-asset="' + i + '"]')) q('#allAssets')?.click();
        q('[data-asset="' + i + '"]')?.click();
      }
    };
  }
  function connections() {
    const c = api.caseData(),
      saved = (r) => c.items.some((v) => v.id === r.id);
    let term = '';
    const facts = (r) => {
      const f = r.fields,
        a = [
          ['Published by', r.source.split(' · ')[0]],
          ['Report type', types[r.kind]],
        ];
      if (f.Station) a.push(['Measured at', r.title + ' · ' + f.Station]);
      if (f.Satellite)
        a.push([
          'Detected by',
          r.key === 'modis'
            ? { A: 'Aqua', T: 'Terra' }[f.Satellite] || f.Satellite
            : r.source.split(' · ').at(-1),
        ]);
      if (f.Agency) a.push(['Reporting agency', String(f.Agency)]);
      if (f.Area) a.push(['Warning area', String(f.Area)]);
      if (saved(r)) a.push(['Filed in', c.name]);
      for (const v of (c.links || []).filter((v) => v.id === r.id)) a.push([v.type + ' · analyst', v.label]);
      return a;
    };
    const key = (pair) => pair.join(' · ');
    const cyber = (r) => ['campaign', 'incident', 'extortion'].includes(r.kind);
    const terms = (r) => [
      ...new Set(
        (r.title.toLowerCase().match(/[\p{L}\d-]{4,}/gu) || []).filter(
          (w) =>
            ![
              'data',
              'breach',
              'attack',
              'attacks',
              'with',
              'cyber',
              'hackers',
              'reports',
              'from',
              'after',
              'ransomware',
              'against',
              'over',
              'into',
              'using',
              'says',
              'security',
              'campaign',
              'malware',
              'cyberattack',
              'more',
              'than',
              'targets',
              'that',
              'this',
              'target',
            ].includes(w),
        ),
      ),
    ];
    let cleanup = () => {};
    dispose = () => cleanup();
    let limit = radius,
      maxHours = 24,
      different = false,
      pairId = null,
      trail = [],
      more = 12;
    q('#stage').innerHTML =
      '<div class="labTitle"><div><small id="scope"></small><h2>Connections</h2></div><div class="labBtns"><button id="trail" class="goBack">Previous report</button><button id="pickRoot">Change report</button></div></div><div id="net"></div>';
    q('#inspector').innerHTML =
      '<div id="nodeInfo"></div><div id="access"></div><div id="picker"><h3>Choose a report</h3><input id="findRoot" type="search" placeholder="Search title or source" aria-label="Search title or source"><div class="choices" id="roots"></div></div>';
    q('#trail').onclick = () => {
      focus = trail.pop();
      pairId = null;
      draw();
    };
    q('#pickRoot').onclick = () => {
      q('#findRoot').focus();
      q('#picker').scrollIntoView({ block: 'start' });
    };
    q('#findRoot').oninput = (e) => {
      term = e.target.value.toLowerCase();
      more = 12;
      picker();
    };
    const pool = () => rows.filter((r) => !caseOnly || saved(r));
    function pivot(r) {
      if (focus) trail.push(focus);
      focus = r;
      explicit = true;
      pairId = null;
      draw();
      q('#stage').scrollTop = 0;
      q('#labMain').scrollTop = 0;
    }
    function picker() {
      const available = pool().filter((r) => (r.title + ' ' + r.source).toLowerCase().includes(term));
      q('#roots').innerHTML =
        list(available.slice(0, more)) +
        (available.length > more
          ? '<button id="moreRoot">More reports (' + (available.length - more) + ')</button>'
          : '') +
        (available.length ? '' : '<p>No reports found.</p>');
      if (q('#moreRoot'))
        q('#moreRoot').onclick = () => {
          more += 30;
          picker();
        };
      qa('[data-choice]').forEach((b) => (b.onclick = () => pivot(available[+b.dataset.choice])));
    }
    function draw() {
      cleanup();
      const items = pool();
      if (!focus || (!explicit && api.getView() === 'cyber' && !cyber(focus)))
        focus = api.getView() === 'cyber' && !caseOnly ? items.find(cyber) : items[0];
      const root = focus;
      picker();
      q('#trail').hidden = !trail.length;
      q('#scope').textContent = caseOnly ? 'Saved evidence · ' + c.name : 'Report analysis · UTC';
      const net = q('#net');
      q('#access').replaceChildren();
      q('#nodeInfo').innerHTML = inspect(root);
      if (!root) {
        net.innerHTML =
          '<p>No matching reports available. Check Sources for feed status or choose another report.</p>';
        return;
      }

      const words = terms(root),
        annotations = facts(root)
          .filter((a) => a[0].includes('analyst'))
          .map(key);
      const matches = [];
      for (const r of items) {
        if (r.id === root.id || (different && r.source === root.source)) continue;
        const hours = Math.abs(Date.parse(root.when) - Date.parse(r.when)) / H;
        const shared = facts(r)
          .map(key)
          .filter((a) => annotations.includes(a));
        const d = root.point && r.point ? distance(root, r) : null;
        const reason = [...shared];
        if (!shared.length && hours > maxHours) continue;
        if (d !== null && d <= limit) reason.push(d.toFixed(1) + ' km away');
        if (cyber(root) && cyber(r)) {
          const overlap = terms(r).filter((w) => words.includes(w));
          if (overlap.length) reason.push('Shared words · ' + overlap.join(', '));
        }
        if (root.fields.Area && root.fields.Area === r.fields.Area)
          reason.push('Same warning area · ' + r.fields.Area);
        if (!reason.length) continue;
        matches.push({
          r,
          d,
          hours,
          reason: reason.join(' / '),
          score: shared.length * 100 + (d == null ? reason.join('').length : -d),
        });
      }
      matches.sort((a, b) => b.score - a.score || a.hours - b.hours);
      const selected = matches.find((v) => v.r.id === pairId);
      const option = (arr, value, suffix) =>
        arr
          .map(
            (n) =>
              '<option value="' + n + '" ' + (n === value ? 'selected' : '') + '>' + n + suffix + '</option>',
          )
          .join('');
      const heading =
        '<div class="rootLabel"><small>' +
        esc(root.source) +
        ' · ' +
        utc(root.when) +
        '</small><h3>' +
        esc(root.title) +
        '</h3>' +
        annotations.map((a) => '<p>' + esc(a) + '</p>').join('') +
        '</div>';
      const elapsed = (h) =>
        (h < 1 ? Math.round(h * 60) + ' min' : h.toFixed(1) + ' h') + (root.area ? ' ago' : ' apart');
      if (selected) {
        const { r, reason, hours } = selected;
        net.innerHTML =
          '<button id="returnMatches" class="goBack">All matches</button><h3>' +
          esc(reason) +
          '</h3><p>' +
          elapsed(hours) +
          ' · ' +
          (root.source === r.source ? 'Same source' : 'Different sources') +
          '</p><div class="pairEvidence">' +
          [root, r]
            .map(
              (v) =>
                '<article><small>' +
                esc(v.source) +
                ' · ' +
                utc(v.when) +
                ' UTC</small><h3>' +
                esc(v.title) +
                '</h3><strong>' +
                esc(v.status || v.source) +
                '</strong><p>' +
                esc(v.description || v.subtitle || '') +
                '</p>' +
                Object.entries(v.fields)
                  .map(([k, val]) => '<p>' + esc(k) + ' · ' + esc(String(val)) + '</p>')
                  .join('') +
                (/^https:\/\//.test(v.url)
                  ? '<a href="' + esc(v.url) + '" target="_blank" rel="noopener">Original source ↗</a>'
                  : '') +
                '</article>',
            )
            .join('') +
          '</div><div class="labBtns"><button id="savePair">Save both to case</button><button data-node>Follow second report →</button></div>';
        q('#returnMatches').onclick = () => {
          pairId = null;
          draw();
        };
        if (root.area) q('#savePair').textContent = 'Save report to case';
        q('#savePair').onclick = (e) => {
          api.collect(
            root.area ? [r] : [root, r],
            'Compared ' +
              root.title +
              ' with ' +
              r.title +
              ' · ' +
              reason +
              ' · ' +
              elapsed(hours) +
              '. Cause unverified.',
          );
          e.target.textContent = 'Saved to ' + c.name;
          e.target.disabled = true;
        };
        q('[data-node]').onclick = () => pivot(r);
      } else {
        net.innerHTML =
          heading +
          '<div class="labBtns filters">' +
          (root.point
            ? '<select id="near" aria-label="Match radius">' +
              option([5, 10, 25, 50, 100], limit, ' km') +
              '</select>'
            : '') +
          '<select id="within" aria-label="Time difference">' +
          option([1, 3, 6, 12, 24], maxHours, ' h apart') +
          '</select><label><input id="different" type="checkbox" ' +
          (different ? 'checked' : '') +
          '> Other sources only</label></div><p id="edgeHint">' +
          (root.point
            ? 'Within ' + limit + ' km'
            : cyber(root)
              ? 'Shared headline terms'
              : 'Shared area or analyst links') +
          ' · ' +
          matches.length +
          (matches.length === 1 ? ' match. ' : ' matches. ') +
          (annotations.length ? 'Analyst links bypass time and distance filters. ' : '') +
          'A match does not establish a common cause.</p><div id="ranked"></div>';
        if (q('#near'))
          q('#near').onchange = (e) => {
            limit = +e.target.value;
            draw();
          };
        q('#within').onchange = (e) => {
          maxHours = +e.target.value;
          draw();
        };
        q('#different').onchange = (e) => {
          different = e.target.checked;
          draw();
        };
        let count = 12;
        function rank() {
          q('#ranked').innerHTML =
            matches
              .slice(0, count)
              .map(
                ({ r, reason, hours }, i) =>
                  '<div class="matchRow"><button data-node="' +
                  i +
                  '"><small>' +
                  esc(reason) +
                  ' · ' +
                  elapsed(hours) +
                  '</small><strong>' +
                  esc(r.title) +
                  '</strong><span>' +
                  esc(r.status) +
                  ' · ' +
                  esc(r.source) +
                  ' · ' +
                  utc(r.when) +
                  '</span></button><button data-pair="' +
                  i +
                  '">Compare</button></div>',
              )
              .join('') +
            (matches.length > count ? '<button id="nextMatches">Show more matches</button>' : '') +
            (matches.length
              ? ''
              : '<p>No supporting match in the available reports. Try a wider time window or choose another report.</p>');
          if (q('#nextMatches'))
            q('#nextMatches').onclick = () => {
              count += 24;
              rank();
            };
          qa('[data-node]').forEach((b) => (b.onclick = () => pivot(matches[+b.dataset.node].r)));
          qa('[data-pair]').forEach(
            (b) =>
              (b.onclick = () => {
                pairId = matches[+b.dataset.pair].r.id;
                draw();
                q('#returnMatches').focus();
                q('#stage').scrollTop = 0;
                q('#labMain').scrollTop = 0;
              }),
          );
        }
        rank();
      }
      if (root.point) {
        if (!selected) {
          q('.rootLabel').insertAdjacentHTML(
            'afterend',
            '<div id="localMap"></div><p id="localLegend">◎ Search origin · Dashed circle shows report radius · ✚ Hospital · Gold roads</p>',
          );
        }
        let current;
        access(root, 8, (data) => {
          current = data;
          localMap(root, matches, data, limit);
        });
        if (q('#localMap')) {
          const ro = new ResizeObserver(() => {
            if (current) localMap(root, matches, current, limit);
          });
          ro.observe(q('#localMap'));
          cleanup = () => ro.disconnect();
        }
      }
      if (!saved(root) && !root.area) {
        q('#nodeInfo').insertAdjacentHTML('beforeend', '<button id="collect">Save to case</button>');
        q('#collect').onclick = () => {
          api.collect([root]);
          draw();
        };
      }
      if (saved(root)) {
        const links = (c.links || []).filter((v) => v.id === root.id);
        q('#nodeInfo').insertAdjacentHTML(
          'beforeend',
          '<details class="linkForm"><summary>Link case evidence</summary><p>Analyst annotations stay on this device. Add up to two per item.</p>' +
            links
              .map((v, i) => '<button data-unlink="' + i + '">Remove ' + esc(v.label) + ' ×</button>')
              .join('') +
            (links.length < 2
              ? '<form><select aria-label="Entity type"><option>Organization</option><option>Infrastructure</option></select><input aria-label="Entity name" required maxlength="52" placeholder="Entity name"><button>Add link</button></form>'
              : '') +
            '</details>',
        );
        const form = q('.linkForm form');
        if (form)
          form.onsubmit = (e) => {
            e.preventDefault();
            const label = form.querySelector('input').value.trim(),
              type = form.querySelector('select').value;
            if (!label || links.some((v) => v.label === label && v.type === type)) return;
            (c.links ??= []).push({ id: root.id, label, type });
            api.save();

            draw();
          };
        qa('[data-unlink]').forEach(
          (b) =>
            (b.onclick = () => {
              c.links = c.links.filter((v) => v !== links[+b.dataset.unlink]);
              api.save();

              draw();
            }),
        );
      }
    }
    refresh = draw;
    draw();
  }
  function compare() {
    const stamp = epoch;
    let moved = false,
      changes = false,
      autoPair = cursor == null || cursor === baseTime,
      request = 0;
    let history = null,
      historyState = 'Loading station history…',
      play = 0,
      offset = cursor == null ? 23 : clamp(23 + Math.floor((cursor - baseTime) / H), 1, 23),
      gap = Math.min(6, offset),
      weather = 'temperature',
      layers = { quake: true, heat: true, station: true };
    let center = focus?.point ? { x: focus.x, y: focus.y } : api.proj(-8.1, 39.6),
      zoom = focus?.key === 'aviation' ? 0.35 : focus?.point ? 1.25 : 1;
    if (!focus && rows.some((r) => r.series)) {
      center = { x: 715, y: 470 };
      zoom = 0.096;
    }
    if (Array.isArray(center)) center = { x: center[0], y: center[1] };
    q('#stage').innerHTML =
      `<div class="labTitle"><div><small>Hourly comparison · UTC</small><h2>Compare hours</h2></div><div class="labBtns"><button id="swapView">Station changes</button><button id="eu">Europe</button><button id="pt">Portugal</button><button id="minus" aria-label="Zoom out">−</button><button id="plus" aria-label="Zoom in">+</button></div></div>
  <div id="compareLegend"></div><div id="compareSurface"><div id="twins">${['A', 'B'].map((k) => '<div><canvas aria-label="Map ' + k + '"></canvas><b></b><small></small></div>').join('')}</div></div>
  <div id="activity"></div><div class="scrubber"><button id="timePlay">Play</button><label>Earlier <input type="range" min="0" max="22" id="early"></label><label>Later <input type="range" min="1" max="23" id="late"></label><button id="latestPair">Latest pair</button></div>
  <p id="pairNotice" role="status"></p>`;
    q('#inspector').innerHTML =
      shimmer('Matching readings') +
      '<small>Layers</small><div class="labBtns" id="layersLab"><button data-layer="quake">Quakes</button><button data-layer="heat">Heat</button><button data-layer="station">Stations</button></div><select id="variable" aria-label="Station measurement"><option value="temperature">Temperature · °C</option><option value="wind">Wind · km/h</option><option value="rain">Hourly rain · mm</option></select><div id="changeList"></div><p id="historyState"></p><div id="comparisonInfo"></div><div id="traces"></div>';
    const T = (i) => baseTime + (i - 23) * H,
      canvases = qa('#twins canvas'),
      sets = [[], []],
      modes = {
        temperature: ['temperatura', '°C', -5, 35],
        wind: ['intensidadeVentoKM', 'km/h', 0, 80],
        rain: ['precAcumulada', 'mm', 0, 20],
      };
    const top = (k) => q('#' + k);
    function stop() {
      clearInterval(play);
      play = 0;
      top('timePlay').textContent = 'Play';
    }
    function metrics(ms) {
      const data = history?.[new Date(ms).toISOString().slice(0, 16)],
        m = modes[weather];
      return rows.flatMap((r) => {
        if (!r.point || !layers[r.kind]) return [];
        if (r.kind === 'station') {
          const v = data?.[r.fields.Station]?.[m[0]];
          if (!Number.isFinite(v) || v === -99) return [];
          return [
            {
              ...r,
              value: v,
              sample: ms,
              color: 'hsl(' + (213 - 158 * clamp((v - m[2]) / (m[3] - m[2]), 0, 1)) + ',86%,67%)',
            },
          ];
        }
        const t = Date.parse(r.when);
        return t >= ms && t < ms + H ? [r] : [];
      });
    }
    function available(i) {
      if (!history || !layers.station) return new Set();
      const samples = history[new Date(T(i)).toISOString().slice(0, 16)] || {};
      return new Set(
        Object.keys(samples).filter((k) => {
          const v = samples[k]?.[modes[weather][0]];
          return Number.isFinite(v) && v !== -99;
        }),
      );
    }
    function latest() {
      if (!layers.station) {
        offset = 23;
        return true;
      }
      const slots = Array.from({ length: 24 }, (_, i) => available(i));
      if (
        slots.filter((set) => [...set].some((k) => !k.startsWith('model-'))).length >= 2 &&
        (!focus || focus.key === 'stations' || center.x < api.proj(-6, 40)[0])
      )
        for (const set of slots) for (const k of set) if (k.startsWith('model-')) set.delete(k);
      for (let b = 23; b >= 1; b--) {
        if (!slots[b].size) continue;
        const earlier = Array.from({ length: b }, (_, a) => a).sort(
          (a, c) => Math.abs(b - a - gap) - Math.abs(b - c - gap),
        );
        for (const a of earlier) {
          if ([...slots[a]].some((k) => slots[b].has(k))) {
            offset = b;
            gap = b - a;
            return true;
          }
        }
      }
      return false;
    }
    function draw() {
      const waiting =
        layers.station &&
        (historyState.startsWith('Loading') ||
          (!rows.some((r) => r.kind === 'station') &&
            feeds.some((f) => ['models', 'stations'].includes(f.key) && f.status === 'Checking')));
      for (const [i, c] of canvases.entries()) {
        const parent = c.parentElement,
          old = parent.querySelector('.mapScan');
        parent.setAttribute('aria-busy', waiting);
        if (waiting && !old) parent.insertAdjacentHTML('beforeend', scan('Matching hour ' + (i ? 'B' : 'A')));
        if (!waiting && old) old.remove();
      }
      q('#inspector').classList.toggle('matching', waiting);
      const times = [T(offset - gap), T(offset)];
      cursor = times[1];
      const m = modes[weather];
      top('compareLegend').innerHTML =
        '<span style="color:#88c7ff">◆ Earthquake</span><span style="color:#ff9856">▲ Heat detection</span><span>● Station　○ City model</span><span class="meter">' +
        esc(top('variable').selectedOptions[0].text) +
        '　' +
        m[2] +
        ' <i><em>' +
        (m[2] + m[3]) / 2 +
        '</em></i> ' +
        m[3] +
        '</span>';
      top('early').max = offset - 1;
      top('late').setAttribute('aria-valuetext', utc(times[1]) + ' UTC');
      top('early').setAttribute('aria-valuetext', utc(times[0]) + ' UTC');
      top('early').value = offset - gap;
      top('late').value = offset;
      qa('[data-layer]').forEach((b) => b.setAttribute('aria-pressed', layers[b.dataset.layer]));
      const counts = [];
      canvases.forEach((canvas, i) => {
        const w = canvas.clientWidth,
          h = canvas.clientHeight;
        if (!w || !h) return;
        const dp = Math.min(devicePixelRatio, 2),
          x = canvas.getContext('2d'),
          k = Math.min(w / 137, h / 201) * zoom;
        canvas.width = w * dp;
        canvas.height = h * dp;
        canvas.k = k;
        x.setTransform(dp * k, 0, 0, dp * k, dp * (w / 2 - center.x * k), dp * (h / 2 - center.y * k));
        const dx = w / (2 * k),
          dy = h / (2 * k);
        for (const c of api.cellsIn(k, center.x - dx, center.y - dy, center.x + dx, center.y + dy)) {
          x.fillStyle = '#192630';
          x.fill(c.fill);
          x.lineWidth = 0.9 / k;
          x.strokeStyle = '#587487';
          x.stroke(c.coast);
        }
        x.strokeStyle = '#40586a';
        x.stroke(api.getBorders());
        x.setTransform(dp, 0, 0, dp, 0, 0);
        x.lineWidth = 1;
        sets[i] = metrics(times[i])
          .map((r) => ({ ...r, sx: (r.x - center.x) * k + w / 2, sy: (r.y - center.y) * k + h / 2 }))
          .filter((r) => r.sx >= 0 && r.sx < w && r.sy >= 0 && r.sy < h);
        for (const r of sets[i]) {
          x.fillStyle = r.kind === 'quake' ? '#88c7ff' : r.kind === 'heat' ? '#ff9856' : r.color;
          x.strokeStyle = '#071119';
          x.beginPath();
          const a = r.sx,
            b = r.sy;
          if (r.kind === 'quake') {
            x.moveTo(a, b - 6);
            x.lineTo(a + 5, b);
            x.lineTo(a, b + 6);
            x.lineTo(a - 5, b);
            x.closePath();
          } else if (r.kind === 'heat') {
            x.moveTo(a, b - 5);
            x.lineTo(a + 5, b + 4);
            x.lineTo(a - 5, b + 4);
            x.closePath();
          } else {
            x.arc(a, b, r.series ? 5 : zoom < 0.5 ? 2.6 : 4, 0, Math.PI * 2);
            if (r.series) {
              x.moveTo(a + 2, b);
              x.arc(a, b, 2, 0, Math.PI * 2, true);
            }
          }
          x.fill();
          x.stroke();
          if (r.id === focus?.id) {
            x.beginPath();
            x.arc(r.sx, r.sy, 9, 0, 7);
            x.strokeStyle = '#fff';
            x.stroke();
          }
        }
        const count = (k) => sets[i].filter((r) => r.kind === k).length;
        counts[i] = [count('quake'), count('heat'), count('station')];
        canvas.nextSibling.textContent =
          (i ? 'B' : 'A') + '   ' + utc(times[i]) + (times[i] === baseTime ? ' · partial' : '');
        const tag = canvas.parentElement.querySelector('small');
        const noReadings =
          layers.station &&
          (!(known('stations') || known('models')) || !available(i ? offset : offset - gap).size);
        tag.classList.toggle('missing', noReadings);
        tag.hidden = waiting;
        tag.textContent = noReadings
          ? (history ? 'No station readings for this hour' : historyState) +
            (sets[i].length ? ' · ' + sets[i].length + ' other marks' : '')
          : sets[i].length
            ? sets[i].length + ' visible marks'
            : Object.values(layers).some(Boolean)
              ? 'No marks in view'
              : 'All layers hidden';
      });
      if (counts.length !== 2) return;
      const bins = Array.from({ length: 24 }, () => [0, 0]);
      for (const r of rows) {
        if (!['quake', 'heat'].includes(r.kind) || !layers[r.kind]) continue;
        const c = canvases[0];
        if (
          Math.abs(r.x - center.x) * c.k > c.clientWidth / 2 ||
          Math.abs(r.y - center.y) * c.k > c.clientHeight / 2
        )
          continue;
        const j = Math.floor((Date.parse(r.when) - T(0)) / H);
        if (bins[j]) bins[j][r.kind === 'heat' ? 1 : 0]++;
      }
      const peak = Math.max(1, ...bins.map(([a, b]) => a + b));
      top('activity').innerHTML =
        '<div class="histCaption"><small>' +
        utc(T(0)) +
        '</small><small><span style="color:#88c7ff">◆ Quakes</span> + <span style="color:#ff9856">▲ Heat</span> · hourly</small><small>' +
        utc(T(23)) +
        '</small></div><div class="labHistory">' +
        bins
          .map(([a, b], j) => {
            const tip =
              utc(T(j)) +
              ' · ' +
              (layers.quake && known('seismic') ? a : '—') +
              ' quakes · ' +
              (layers.heat && ['noaa20', 'noaa21', 'modis'].some(known) ? b : '—') +
              ' heat signals';
            return (
              '<button data-interval="' +
              j +
              '" title="' +
              tip +
              '" aria-label="' +
              tip +
              '" aria-pressed="' +
              (j === offset - gap || j === offset) +
              '"><i style="height:' +
              (100 * b) / peak +
              '%;background:#ff9856"></i><i style="height:' +
              (100 * a) / peak +
              '%;background:#88c7ff"></i></button>'
            );
          })
          .join('') +
        '</div>';
      function moveTime(j) {
        autoPair = false;
        stop();
        const a = offset - gap;
        if (j === a || j === offset) return;
        if (j < a || Math.abs(j - a) < Math.abs(j - offset)) gap = offset - j;
        else {
          offset = j;
          gap = offset - a;
        }
        draw();
      }
      qa('[data-interval]').forEach((btn) => (btn.onclick = () => moveTime(+btn.dataset.interval)));
      const sat = ['noaa20', 'noaa21', 'modis'].filter(known).length;
      top('changeList').innerHTML =
        '<div class="compareCount"><span>In view</span><b>A</b><b>B</b></div>' +
        ['Quakes', 'Heat detections', 'Weather points']
          .map((name, i) => {
            const show = (j) =>
              !layers[Object.keys(layers)[i]] ||
              !(i === 0
                ? known('seismic')
                : i === 1
                  ? sat
                  : (known('stations') || known('models')) &&
                    history?.[new Date(times[j]).toISOString().slice(0, 16)])
                ? '—'
                : counts[j][i] + (i === 1 && sat < 3 ? '+' : '');
            return (
              '<div class="compareCount"><span>' +
              name +
              '</span><b>' +
              show(0) +
              '</b><b>' +
              show(1) +
              '</b></div>'
            );
          })
          .join('');
      top('historyState').classList.toggle('pending', waiting);
      top('historyState').textContent = historyState + ' · — unavailable or off · + partial coverage';
      const before = new Map(sets[0].filter((r) => r.kind === 'station').map((r) => [r.id, r.value]));
      const delta = sets[1]
        .filter((r) => before.has(r.id))
        .map((r) => ({ ...r, d: r.value - before.get(r.id) }))
        .sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
      const missing = qa('#twins .missing').length;
      q('#pairNotice').textContent = historyState.startsWith('Loading')
        ? 'Matching hourly observations and model data…'
        : (missing
            ? 'Station data missing · choose Latest pair or another hour.'
            : layers.station
              ? (autoPair ? 'Latest available pair · ' : '') +
                delta.length +
                ' paired stations in view · ' +
                gap +
                ' h apart.'
              : 'Events only · ' + gap + ' h apart.') +
          (changes ? ' Select a station to return to the maps.' : ' Drag or zoom either map to move both.');
      q('#swapView').onclick = () => {
        changes = !changes;
        draw();
      };
      q('#swapView').textContent = changes ? 'Return to maps' : 'Station changes';
      q('#twins').classList.toggle('covered', changes);
      q('#changes')?.remove();
      if (changes) {
        q('#twins').insertAdjacentHTML(
          'afterend',
          '<section id="changes"><div class="pair"><b>' +
            utc(times[0]) +
            ' → ' +
            utc(times[1]) +
            ' UTC · ' +
            esc(m[1]) +
            '</b><button id="exportChanges">Export ↓</button></div><p>Paired weather points in view · Largest absolute changes first</p>' +
            delta
              .map(
                (r, i) =>
                  '<button data-station="' +
                  i +
                  '"><span>' +
                  esc(r.title) +
                  '</span><span>' +
                  before.get(r.id) +
                  ' → ' +
                  r.value +
                  '</span><strong style="color:' +
                  (r.d > 0 ? '#ffb67e' : '#8fc7ff') +
                  '">' +
                  (r.d > 0 ? '+' : '') +
                  r.d.toFixed(1) +
                  '</strong></button>',
              )
              .join('') +
            (!delta.length
              ? '<p>No paired measurements in this area. Check coverage or change the hours.</p>'
              : '') +
            '</section>',
        );
        q('#exportChanges').disabled = !delta.length;
        q('#exportChanges').onclick = () =>
          download(
            'vigia-stations.json',
            JSON.stringify(
              {
                source: historyState,
                measurement: weather,
                unit: m[1],
                times: times.map((t) => new Date(t).toISOString()),
                stations: delta.map((r) => ({
                  name: r.title,
                  source: r.source,
                  earlier: before.get(r.id),
                  later: r.value,
                  change: +r.d.toFixed(2),
                })),
              },
              null,
              2,
            ),
          );
        qa('[data-station]').forEach(
          (btn) =>
            (btn.onclick = () => {
              focus = delta[+btn.dataset.station];
              explicit = true;
              stop();
              changes = false;
              draw();
            }),
        );
      }
      const a = before.get(focus?.id),
        b = sets[1].find((r) => r.id === focus?.id)?.value;
      top('comparisonInfo').innerHTML = focus
        ? inspect(
            focus,
            focus.kind === 'station' ? '<p>A ' + (a ?? '—') + ' → B ' + (b ?? '—') + ' ' + m[1] + '</p>' : '',
          )
        : '<p>Click a point to follow its evidence.</p>';
      if (focus?.kind === 'station' && history) {
        const historyValues = Array.from(
          { length: 24 },
          (_, j) => history[new Date(T(j)).toISOString().slice(0, 16)]?.[focus.fields.Station]?.[m[0]],
        );
        const valid = (v) => Number.isFinite(v) && v !== -99;
        const min = Math.min(...historyValues.filter(valid)),
          max = Math.max(...historyValues.filter(valid));
        const graph = historyValues
          .map(
            (v, j) =>
              '<button data-hist="' +
              j +
              '" title="' +
              utc(T(j)) +
              ' · ' +
              (valid(v) ? v + ' ' + m[1] : 'Unavailable') +
              '" aria-label="' +
              utc(T(j)) +
              ' · ' +
              (valid(v) ? v + ' ' + m[1] : 'Unavailable') +
              '" ' +
              (valid(v) ? '' : 'disabled') +
              ' aria-pressed="' +
              (j === offset || j === offset - gap) +
              '"><i style="height:' +
              (valid(v) ? 15 + (85 * (v - min)) / Math.max(0.01, max - min) : 0) +
              '%"></i></button>',
          )
          .join('');
        top('comparisonInfo').insertAdjacentHTML(
          'beforeend',
          '<small>24 hours · ' +
            (Number.isFinite(min) ? min + ' to ' + max + ' ' + m[1] : 'Unavailable') +
            '</small><div class="labHistory">' +
            graph +
            '</div><p>Choose an hour to move the nearer time marker.</p>',
        );
        qa('[data-hist]').forEach((btn) => (btn.onclick = () => moveTime(+btn.dataset.hist)));
      }
      top('traces').innerHTML =
        '<small>Largest station changes · B − A</small>' +
        delta
          .slice(0, 6)
          .map(
            (r, i) =>
              '<button data-delta="' +
              i +
              '">' +
              esc(r.title) +
              ' <b>' +
              (r.d > 0 ? '+' : '') +
              r.d.toFixed(1) +
              ' ' +
              m[1] +
              '</b></button>',
          )
          .join('') +
        (!delta.length ? '<p>No paired measurements in view.</p>' : '');
      qa('[data-delta]').forEach(
        (b) =>
          (b.onclick = () => {
            explicit = true;
            focus = delta[+b.dataset.delta];
            stop();
            draw();
          }),
      );
    }
    let historyFetch,historyStarted=0;
    async function loadHistory() {
      const id = ++request;
      try {
        // Initial draw, model arrival and refresh can coincide. Share the
        // provider response and isolate each merge with the city series.
        if (!historyFetch || performance.now()-historyStarted>30000) {
          historyStarted=performance.now();
          historyFetch=fresh('/api/history');
        }
        const h = structuredClone(await historyFetch);
        if (epoch !== stamp || request !== id) return;
        if (!Object.keys(h).some((t) => Math.abs(Date.now() - Date.parse(t + 'Z')) < 3 * H))
          throw Error('Stale');
        history = h;
        historyState = 'IPMA hourly observations · Portugal';
      } catch {
        if (epoch !== stamp || request !== id) return;
        historyFetch=null;
        history = null;
        historyState = 'IPMA history unavailable';
      }
      const cities = rows.filter((r) => r.series);
      if (cities.length) {
        history ||= {};
        for (const r of cities)
          for (const [time, v] of Object.entries(r.series)) {
            if (Date.parse(time + 'Z') > baseTime) continue;
            (history[time] ??= {})[r.fields.Station] = {
              temperatura: v[0],
              intensidadeVentoKM: v[1],
              precAcumulada: v[2],
            };
          }
        historyState += ' · ' + cities.length + (cities[0].source?.includes('MET Norway') ? ' MET Norway city forecasts' : ' Open-Meteo city models');
        if (!focus && !moved) {
          center = { x: 715, y: 470 };
          zoom = 0.096;
        }
      }
      if (autoPair) latest();
      draw();
    }
    for (const [i, c] of canvases.entries()) {
      let drag;
      const tip = document.createElement('output');
      tip.className = 'mapTip';
      c.parentElement.append(tip);
      tip.hidden = true;
      c.onpointerleave = () => (tip.hidden = true);
      c.onpointerdown = (e) => {
        stop();
        c.setPointerCapture(e.pointerId);
        drag = [e.clientX, e.clientY, center];
      };
      c.onpointermove = (e) => {
        tip.hidden = true;
        if (!drag) {
          const dist = (r) => Math.hypot(e.offsetX - r.sx, e.offsetY - r.sy);
          const r = sets[i].filter((r) => dist(r) < 13).sort((a, b) => dist(a) - dist(b))[0];
          if (r) {
            tip.hidden = false;
            tip.textContent =
              r.title +
              ' · ' +
              (r.value != null ? r.value + ' ' + modes[weather][1] : r.status) +
              ' · ' +
              r.source;
            tip.style.top = Math.max(8, r.sy - 65) + 'px';
          }
          return;
        }
        moved = true;
        center = { x: drag[2].x - (e.clientX - drag[0]) / c.k, y: drag[2].y - (e.clientY - drag[1]) / c.k };
        draw();
      };
      c.onpointercancel = () => (drag = null);
      c.onpointerup = (e) => {
        if (drag && Math.hypot(e.clientX - drag[0], e.clientY - drag[1]) < 5) {
          const d = (r) => Math.hypot(e.offsetX - r.sx, e.offsetY - r.sy);
          const r = sets[i].filter((r) => d(r) < 14).sort((a, b) => d(a) - d(b))[0];
          if (r) {
            explicit = true;
            focus = r;
            draw();
          }
        }
        drag = null;
      };
      c.onwheel = (e) => {
        e.preventDefault();
        moved = true;
        tip.hidden = true;
        zoom = clamp(zoom * Math.exp(-e.deltaY * 0.002), 0.07, 45);
        draw();
      };
    }
    top('pt').onclick = () => {
      moved = true;
      const [x, y] = api.proj(-8.1, 39.6);
      center = { x, y };
      zoom = 1;
      draw();
    };
    top('eu').onclick = () => {
      moved = true;
      center = { x: 715, y: 470 };
      zoom = 0.096;
      draw();
    };
    top('minus').onclick = () => {
      moved = true;
      zoom = Math.max(0.07, zoom / 1.6);
      draw();
    };
    top('plus').onclick = () => {
      moved = true;
      zoom = Math.min(45, zoom * 1.6);
      draw();
    };
    top('early').oninput = (e) => {
      autoPair = false;
      stop();
      gap = offset - Number(e.target.value);
      draw();
    };
    top('late').oninput = (e) => {
      autoPair = false;
      stop();
      const a = offset - gap;
      offset = +e.target.value;
      gap = Math.max(1, offset - a);
      draw();
    };
    top('latestPair').onclick = () => {
      stop();
      baseTime = atHour();
      autoPair = true;
      latest();
      draw();
      loadHistory();
    };
    top('timePlay').onclick = () => {
      if (play) return stop();
      autoPair = false;
      if (offset === 23 || (layers.station && history && !available(offset + 1).size)) {
        offset = gap;
        while (
          offset < 23 &&
          layers.station &&
          history &&
          (!available(offset - gap).size || !available(offset).size)
        )
          offset++;
      }
      draw();
      top('timePlay').textContent = 'Pause';
      play = setInterval(() => {
        if (document.hidden || offset >= 23) return stop();
        let next = offset + 1;
        if (layers.station && history)
          while (next <= 23 && (!available(next).size || !available(next - gap).size)) next++;
        if (next > 23) return stop();
        offset = next;
        draw();
      }, 1050);
    };
    qa('[data-layer]').forEach(
      (b) =>
        (b.onclick = () => {
          layers[b.dataset.layer] = !layers[b.dataset.layer];
          if (autoPair) latest();
          draw();
        }),
    );
    top('variable').onchange = (e) => {
      weather = e.target.value;
      if (autoPair) latest();
      draw();
    };
    const ro = new ResizeObserver(draw);
    ro.observe(q('#twins'));
    dispose = () => {
      clearInterval(play);
      ro.disconnect();
    };
    refresh = () => {
      if (autoPair) baseTime = atHour();
      draw();
      loadHistory();
    };
    refresh();
  }
  // Consequences and Imagery live in foresight.js; both start from the same origin as Terrain.
  function foresightOrigin() {
    const loc = centerOverride || (focus?.point || focus?.area ? focus : null);
    centerOverride = null;
    return loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lon)
      ? loc
      : { lon: -7.55, lat: 40.33, title: 'Serra da Estrela' };
  }
  let foresight;
  function foresightApi() {
    return (foresight ??= createForesight({ esc, collect: api.collect, caseData: api.caseData, download, sources: () => rows, time: api.time }));
  }
  function consequences() {
    const origin = foresightOrigin();
    q('#inspector').innerHTML = '';
    dispose = foresightApi().consequences(q('#stage'), q('#inspector'), origin);
  }
  function imagery() {
    const origin = foresightOrigin();
    const view = foresightApi().imagery(q('#stage'), q('#inspector'), origin, point=>{
      centerOverride={...point,title:'Selected satellite location'};
      change('terrain');
    });
    dispose = view.dispose;
    refresh = view.refresh;
  }
  function terrain() {
    const stage = q('#stage'),
      TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';
    let cloudPlay = 0;
    const loc = centerOverride || (focus?.point ? focus : null);
    if (focus?.area || centerOverride || !focus?.point) focus = null;
    centerOverride = null;
    let lon = loc?.lon ?? -7.55,
      lat = loc?.lat ?? 40.33,
      z = 8,
      renderer,
      camera,
      scene,
      land,
      sky,
      points,
      grid,
      cloud,
      heights,
      cols,
      tile,
      peak,
      serial = 0,
      frame,
      closed = false,
      angle = -0.22,
      elev = 0.71,
      range = 2.73;
    const tilePos = (lng, lt, l) => [
      ((lng + 180) / 360) * 2 ** l,
      ((1 - Math.asinh(Math.tan((lt * Math.PI) / 180)) / Math.PI) / 2) * 2 ** l,
    ];
    const geographic = (x, y, l) => [
      (x / 2 ** l) * 360 - 180,
      (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** l))) * 180) / Math.PI,
    ];
    let targetRange = range;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const preset = [
      ['Serra da Estrela', -7.55, 40.33],
      ['Lisbon', -9.14, 38.72],
      ['Trondheim', 10.4, 63.43],
      ['Porto', -8.61, 41.15],
      ['Coimbra', -8.42, 40.21],
      ['Mont Blanc', 6.865, 45.83],
      ['Etna', 15, 37.75],
      ['Picos de Europa', -4.85, 43.2],
      ...[
        ['Amsterdam', 4.9, 52.37],
        ['Andorra la Vella', 1.52, 42.51],
        ['Athens', 23.73, 37.98],
        ['Baku', 49.87, 40.41],
        ['Barcelona', 2.17, 41.39],
        ['Belfast', -5.93, 54.6],
        ['Belgrade', 20.46, 44.82],
        ['Bergen', 5.32, 60.39],
        ['Berlin', 13.41, 52.52],
        ['Bern', 7.45, 46.95],
        ['Bordeaux', -0.58, 44.84],
        ['Bratislava', 17.11, 48.15],
        ['Brussels', 4.35, 50.85],
        ['Bucharest', 26.1, 44.43],
        ['Budapest', 19.04, 47.5],
        ['Cardiff', -3.18, 51.48],
        ['Chi\u0219in\u0103u', 28.86, 47.01],
        ['Cologne', 6.96, 50.94],
        ['Copenhagen', 12.57, 55.68],
        ['Dublin', -6.26, 53.35],
        ['Edinburgh', -3.19, 55.95],
        ['Frankfurt', 8.68, 50.11],
        ['Funchal', -16.91, 32.65],
        ['Gibraltar', -5.35, 36.14],
        ['Gothenburg', 11.97, 57.71],
        ['Hamburg', 9.99, 53.55],
        ['Helsinki', 24.94, 60.17],
        ['Istanbul', 28.98, 41.01],
        ['Kazan', 49.12, 55.79],
        ['Kharkiv', 36.23, 49.99],
        ['Kiruna', 20.23, 67.86],
        ['Krak\u00f3w', 19.94, 50.06],
        ['Kyiv', 30.52, 50.45],
        ['Ljubljana', 14.51, 46.06],
        ['London', -0.13, 51.51],
        ['Luxembourg', 6.13, 49.61],
        ['Lviv', 24.03, 49.84],
        ['Lyon', 4.84, 45.76],
        ['Madrid', -3.7, 40.42],
        ['Manchester', -2.24, 53.48],
        ['Marseille', 5.37, 43.3],
        ['Milan', 9.19, 45.46],
        ['Minsk', 27.56, 53.9],
        ['Monaco', 7.42, 43.73],
        ['Moscow', 37.62, 55.75],
        ['Munich', 11.58, 48.14],
        ['Murmansk', 33.08, 68.97],
        ['Naples', 14.27, 40.85],
        ['Nicosia', 33.38, 35.17],
        ['Odesa', 30.72, 46.48],
        ['Oslo', 10.75, 59.91],
        ['Oulu', 25.47, 65.01],
        ['Palermo', 13.36, 38.12],
        ['Paris', 2.35, 48.86],
        ['Perm', 56.23, 58.01],
        ['Podgorica', 19.26, 42.44],
        ['Ponta Delgada', -25.67, 37.74],
        ['Prague', 14.44, 50.08],
        ['Pristina', 21.16, 42.66],
        ['Reykjav\u00edk', -21.94, 64.146],
        ['Riga', 24.11, 56.95],
        ['Rome', 12.5, 41.9],
        ['Saint Petersburg', 30.32, 59.93],
        ['San Marino', 12.45, 43.94],
        ['Sarajevo', 18.41, 43.86],
        ['Seville', -5.98, 37.39],
        ['Skopje', 21.43, 41.99],
        ['Sofia', 23.32, 42.7],
        ['Stockholm', 18.07, 59.33],
        ['Tallinn', 24.75, 59.44],
        ['Tbilisi', 44.79, 41.72],
        ['Thessaloniki', 22.94, 40.64],
        ['Tirana', 19.82, 41.33],
        ['Troms\u00f8', 18.96, 69.65],
        ['T\u00f3rshavn', -6.77, 62.01],
        ['Ume\u00e5', 20.26, 63.825],
        ['Vaduz', 9.52, 47.14],
        ['Valencia', -0.38, 39.47],
        ['Valletta', 14.51, 35.9],
        ['Vatican City', 12.453, 41.903],
        ['Vienna', 16.37, 48.21],
        ['Vilnius', 25.28, 54.69],
        ['Volgograd', 44.52, 48.71],
        ['Warsaw', 21.01, 52.23],
        ['Yerevan', 44.51, 40.18],
        ['Zagreb', 15.98, 45.81],
        ['Z\u00fcrich', 8.54, 47.38],
      ],
    ];
    stage.innerHTML = `<div class="labTitle"><div><small>Terrain &amp; access</small><h2 id="landName"></h2></div><div class="labBtns"><button id="overhead">Top view</button><button id="wider" aria-label="Wider region">−</button><button id="closer" aria-label="Local region">+</button><button id="resetCam">Reset</button></div></div>
  <div class="labBtns layerMenu"><label><input id="roadLayer" type="checkbox" checked> <i>━</i> Major roads</label><label><input id="hospitalLayer" type="checkbox" checked> <b>✚</b> Care sites</label><span>◌ Search area</span><span>⊖ Traffic notices</span></div><div id="landView"><div id="landStatus" class="preparing">${scan('Building terrain')}</div><div id="probe"></div><div id="compass">↑<small>N</small></div></div>
  <div class="landTools"><label>Relief <input type="range" min="1" max="35" value="12" id="relief"><output id="gain"></output></label><label>Clouds <input type="range" min="0" max="100" value="0" id="density"></label><label><button id="cloudPlay" aria-label="Play cloud history">Play</button>UTC <input type="range" min="0" max="23" value="${cursor == null ? 23 : clamp(23 + (cursor - baseTime) / H, 0, 23)}" id="cloudHour"></label></div>
  <p>Click terrain to check access · Select a report marker · Drag to orbit · Double-click to refine</p>`;
    q('#inspector').innerHTML =
      '<small>Navigate</small><select id="regions" aria-label="Region"><option value="">Choose a region</option>' +
      preset.map(([name], i) => '<option value="' + i + '">' + name + '</option>').join('') +
      '</select><div id="landStats"></div><div id="access"></div><div id="landDetail"></div><div id="cloudState">Checking cloud model…</div><div class="choices" id="nearList"></div><p>Elevation · <a target="_blank" rel="noopener" href="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</a> · <a target="_blank" rel="noopener" href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Contributors</a><br>Weather models · <a target="_blank" rel="noopener" href="https://open-meteo.com/">Open-Meteo</a> · CC BY 4.0 · <a href="https://registry.opendata.aws/noaa-gfs-bdp-pds/" target="_blank" rel="noopener">NOAA GFS</a></p>';
    const host = q('#landView'),
      status = q('#landStatus'),
      probe = q('#probe');
    let overlay,
      layerData,
      previousPath = null,
      aimX = 0,
      aimZ = 0,
      goalX = 0,
      goalZ = 0,
      pathTilt = 0;
    const caption = document.createElement('div');
    caption.id = 'pathLabel';
    caption.hidden = true;
    host.append(caption);
    function centerPath(route) {
      if (!route) {
        goalX = goalZ = 0;
        targetRange = 2.73;
        return;
      }
      const path = route.line.map(([x, y]) => tilePos(x, y, tile.z));
      const limits = path.reduce(
        ([l, t, r, b], [x, y]) => [Math.min(l, x), Math.min(t, y), Math.max(r, x), Math.max(b, y)],
        [Infinity, Infinity, -Infinity, -Infinity],
      );
      const [l, t, r, b] = limits;
      goalX = clamp(l + r - 2 * tile.x - 1, -1, 1);
      goalZ = clamp(t + b - 2 * tile.y - 1, -1, 1);
      targetRange = clamp(Math.max(r - l, b - t) * 3.6, 1.14, 2.73);
    }
    let pins = [];
    function placePins() {
      if (!land || !layerData || !tile || tile.route !== layerData.path) return;
      const taken = [];
      for (const { el, h } of pins) {
        const [x, y] = tilePos(h.lon, h.lat, tile.z),
          u = x - tile.x,
          v = y - tile.y;
        if (u < 0 || u > 1 || v < 0 || v > 1) {
          el.hidden = true;
          continue;
        }
        const p = new THREE.Vector3(u * 2 - 1, scaled(sample(u, v)) + 0.025, v * 2 - 1).project(camera);
        const a = ((1 + p.x) * host.clientWidth) / 2,
          b = ((1 - p.y) * host.clientHeight) / 2;
        el.hidden = p.z > 1 || taken.some(([ax, by]) => Math.hypot(ax - a, by - b) < 23);
        if (el.hidden) continue;
        taken.push([a, b]);
        el.style.transform = 'translate(' + Math.round(a - 11) + 'px,' + Math.round(b - 11) + 'px)';
      }
    }
    function hospitalPins() {
      pins.forEach((p) => p.el.remove());
      pins = [];
      if (!layerData || !q('#hospitalLayer').checked) return;
      const { hs, selected } = layerData;
      hs.slice(0, 100).forEach((h, i) => {
        if (h.category && !['Hospital', 'Clinic', 'Urgent care'].includes(h.category)) return;
        const el = document.createElement('button');
        el.className = 'hospitalPin';
        el.hidden = true;
        el.title = VigiaNames.name(h) + ' · ' + h.d.toFixed(1) + ' km';
        el.setAttribute('aria-label', el.title);
        el.setAttribute('aria-pressed', String(selected?.id === h.id));
        el.textContent = '+';
        el.onclick = () => {
          if (!q('[data-asset="' + i + '"]')) q('#allAssets')?.click();
          q('[data-asset="' + i + '"]')?.click();
        };
        host.append(el);
        pins.push({ el, h });
      });
      pins.sort((a, b) => Number(b.h.id === selected?.id) - Number(a.h.id === selected?.id));
    }

    function clearOverlay() {
      if (!overlay) return;
      scene.remove(overlay);
      overlay.material.map.dispose();
      overlay.material.dispose();
      overlay = null;
    }
    function paintAccess(data) {
      layerData = data;
      hospitalPins();
      if (!land || closed || tile.route !== data.path) return;
      const active = data.activePath;
      if (previousPath !== active) {
        centerPath(active);
        previousPath = active;
      }
      caption.hidden = !active && !data.selected;
      if (!active && data.selected)
        caption.innerHTML =
          '<strong>' +
          esc(VigiaNames.name(data.selected)) +
          '</strong><small>' +
          data.selected.d.toFixed(1) +
          ' km · ' +
          esc(data.selected.category || 'Map selection') +
          '</small>';
      if (active) {
        caption.innerHTML =
          '<small>Modelled drive · ' +
          active.minutes +
          ' min · ' +
          active.km +
          ' km</small><strong>' +
          esc(VigiaNames.name(active.h)) +
          '</strong><span>' +
          esc(data.flags.join(' · ') || 'Check access before travel') +
          '</span>';
      }
      clearOverlay();
      const { lines, hs, selected, origin } = data;
      const canvas = document.createElement('canvas'),
        size = 1536;
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d');
      function xy(lon, lat) {
        const [x, y] = pos(lon, lat, tile.z);
        return [(x - tile.x) * size, (y - tile.y) * size];
      }
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (q('#roadLayer').checked) {
        for (const active of [false, true]) {
          if (active && !selected?.road) continue;
          ctx.beginPath();
          for (const r of lines) {
            if (active && r.name !== selected.name) continue;
            r.line.forEach(([lon, lat], i) => {
              const [x, y] = xy(lon, lat);
              if (i) ctx.lineTo(x, y);
              else ctx.moveTo(x, y);
            });
          }
          ctx.lineWidth = active ? 13 : 6;
          ctx.strokeStyle = '#11151bba';
          ctx.stroke();
          ctx.lineWidth = active ? 8 : 3;
          ctx.strokeStyle = active ? '#ffffff' : '#ffce83';
          ctx.stroke();
        }
      }
      drawOperations(ctx, xy, data, 3);
      const [ox, oy] = xy(origin.lon, origin.lat);
      ctx.strokeStyle = '#d5ecff';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.setLineDash([20, 12]);
      ctx.arc(ox, oy, (size * radius * 1000) / tile.width, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(ox, oy, 18, 0, Math.PI * 2);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 5;
      ctx.stroke();
      if (q('#hospitalLayer').checked)
        for (const h of hs.slice(100)) {
          if (h.category && !['Hospital', 'Clinic', 'Urgent care'].includes(h.category)) continue;
          const [x, y] = xy(h.lon, h.lat);
          ctx.beginPath();
          ctx.arc(x, y, 18, 0, Math.PI * 2);
          ctx.fillStyle = '#135ec7';
          ctx.fill();
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 3;
          ctx.stroke();
          ctx.fillStyle = '#fff';
          ctx.fillRect(x - 11, y - 3, 22, 6);
          ctx.fillRect(x - 3, y - 11, 6, 22);
        }
      if (selected) {
        const [x, y] = xy(selected.lon, selected.lat);
        ctx.beginPath();
        ctx.arc(x, y, 29, 0, Math.PI * 2);
        ctx.lineWidth = 6;
        ctx.strokeStyle = '#fff';
        ctx.stroke();
      }
      const map = new THREE.CanvasTexture(canvas);
      map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      map.colorSpace = THREE.SRGBColorSpace;
      overlay = new THREE.Mesh(
        land.geometry,
        new THREE.MeshBasicMaterial({
          map,
          transparent: true,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        }),
      );
      scene.add(overlay);
      overlay.renderOrder = 1;
      draw();
    }
    function assess() {
      if (previousPath) {
        previousPath = null;
        centerPath(null);
      }
      caption.hidden = true;
      layerData = null;
      hospitalPins();
      clearOverlay();
      const origin =
        focus?.point && focus.lon === lon && focus.lat === lat
          ? focus
          : { lon, lat, title: q('#landName').textContent };
      const projected = api.proj(lon, lat);
      area = {
        ...origin,
        id: 'area',
        area: true,
        point: true,
        x: projected.x ?? projected[0],
        y: projected.y ?? projected[1],
        fields: {},
        source: 'Terrain',
        when: new Date().toISOString(),
      };
      access(origin, z, paintAccess);
    }
    function locate(r) {
      lon = r.lon;
      lat = r.lat;
      q('#landName').textContent = r.title;
      q('#regions').value = '';
      assess();
      markers();
      q('#inspector').scrollTop = 0;
    }
    q('#roadLayer').onchange = q('#hospitalLayer').onchange = () => {
      if (layerData) paintAccess(layerData);
    };
    q('#overhead').onclick = () => {
      goalX = goalZ = 0;
      elev = 1.54;
      angle = 0;
      targetRange = 2.65;
      draw();
    };

    function label() {
      q('#landName').textContent =
        loc && loc.lon === lon && loc.lat === lat
          ? loc.title
          : preset.find((v) => v[1] === lon && v[2] === lat)?.[0] ||
            lat.toFixed(2) + '°, ' + lon.toFixed(2) + '°';
    }
    label();
    assess();
    const three = window.THREE
      ? Promise.resolve()
      : new Promise((yes, no) => {
          const s = document.createElement('script');
          s.src = 'three.min.js';
          s.onload = yes;
          s.onerror = no;
          document.head.append(s);
        });
    const textureFields = ['cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high'];
    function disposeObj(o) {
      if (!o) return;
      scene.remove(o);
      o.geometry.dispose();
      o.material.dispose();
    }
    function draw() {
      if (closed || !camera || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (closed) return;
        const w = host.clientWidth,
          h = host.clientHeight;
        if (!w || !h) return;
        if (renderer.domElement.width !== w || renderer.domElement.height !== h)
          renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        if (reduce.matches || Math.abs(targetRange - range) < 0.008) range = targetRange;
        else {
          range += (targetRange - range) * 0.2;
          draw();
        }
        if (reduce.matches || Math.hypot(goalX - aimX, goalZ - aimZ) < 0.002) {
          aimX = goalX;
          aimZ = goalZ;
        } else {
          aimX += (goalX - aimX) * 0.2;
          aimZ += (goalZ - aimZ) * 0.2;
          draw();
        }
        const desired = previousPath ? 1 : 0;
        if (reduce.matches || Math.abs(desired - pathTilt) < 0.002) pathTilt = desired;
        else {
          pathTilt += (desired - pathTilt) * 0.2;
          draw();
        }
        const d = range * Math.max(1, 1.14 / camera.aspect);
        const pitch = Math.min(1.54, elev + pathTilt * 0.53);
        camera.position.set(
          aimX + d * Math.sin(angle) * Math.cos(pitch),
          d * Math.sin(pitch),
          aimZ + d * Math.cos(angle) * Math.cos(pitch),
        );
        camera.lookAt(aimX, 0.01 + pathTilt * 0.14, aimZ + 0.06 * (1 - pathTilt));
        q('#compass').style.transform = 'rotate(' + -angle + 'rad)';
        renderer.render(scene, camera);
        placePins();
      });
    }
    function volume() {
      const T = THREE;
      const pixels = new Uint8Array(100);
      grid = new T.DataTexture(pixels, 5, 5, T.RGBAFormat);
      grid.magFilter = grid.minFilter = T.LinearFilter;
      grid.needsUpdate = true;
      // Integrate three model layers in a bounded volume. No procedural cloud features.
      const shader = new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { layers: { value: grid }, amount: { value: 0.4 } },
        vertexShader: `varying vec3 world;void main(){world=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);}`,
        fragmentShader: `varying vec3 world;uniform sampler2D layers;uniform float amount;
    void main(){vec3 ray=normalize(world-cameraPosition);vec3 p=world+ray*.001;vec4 sum=vec4(0.);
    for(int i=0;i<38;i++){
      if(abs(p.x)>1.001||abs(p.z)>1.001||p.y<.319||p.y>.881)break;
      vec3 cover=texture2D(layers,p.xz*.4+.5).rgb;
      vec3 h=(vec3(p.y)-vec3(.39,.565,.78))/vec3(.068,.095,.096);
      vec3 weights=max(vec3(0.),1.-h*h);
      float fade=1.-smoothstep(.72,1.,max(abs(p.x),abs(p.z)));
      float a=dot(weights,cover)*amount*.18*fade;
      vec3 light=mix(vec3(.39,.62,.76),vec3(.93,.98,1.),(p.y-.32)/.56);
      sum.rgb+=(1.-sum.a)*a*light;sum.a+=(1.-sum.a)*a;
      p+=ray*.038;
    }
    gl_FragColor=vec4(sum.rgb/max(sum.a,.001),sum.a);}`,
      });
      sky = new T.Mesh(new T.BoxGeometry(2, 0.56, 2), shader);
      sky.position.y = 0.6;
      scene.add(sky);
      sky.visible = false;
    }
    function clouds() {
      if (!sky) return;
      const when = baseTime + (Number(q('#cloudHour').value) - 23) * H,
        iso = new Date(when).toISOString().slice(0, 16);
      sky.visible = false;
      const info = q('#cloudState');
      info.innerHTML = '<small>' + utc(when) + ' UTC · '+(cloud?.[0]?.source==='NOAA GFS'?'NOAA GFS · 1° interpolated':'Model')+'</small>';
      const ix = cloud?.[0]?.hourly?.time?.indexOf(iso);
      if (!Array.isArray(cloud) || cloud.length !== 25 || !(ix >= 0)) {
        info.innerHTML +=
          '<p>' +
          (cloud === undefined ? '<span class=sk><i></i><i></i></span>' : 'No cloud data for this hour.') +
          '</p>';
        draw();
        return;
      }
      const totals = [0, 0, 0];
      for (let j = 0; j < 25; j++)
        for (let k = 0; k < 3; k++) {
          const v = cloud[j]?.hourly?.time?.[ix] === iso ? cloud[j]?.hourly?.[textureFields[k]]?.[ix] : null;
          if (!Number.isFinite(v) || v < 0 || v > 100) {
            info.innerHTML += '<p>Incomplete cloud grid.</p>';
            draw();
            return;
          }
          grid.image.data[j * 4 + k] = Math.round((255 * v) / 100);
          totals[k] += v / 25;
        }
      grid.needsUpdate = true;
      sky.material.uniforms.amount.value = +q('#density').value / 100;
      sky.visible = !!land && status.hidden && sky.material.uniforms.amount.value > 0;
      info.innerHTML +=
        '<div class="layerKeys">' +
        ['Low', 'Mid', 'High']
          .map((name, k) => '<span>' + name + ' <b>' + Math.round(totals[k]) + '%</b></span>')
          .join('') +
        '</div><p>Mean cloud cover · 5 × 5 model grid. Layer heights are illustrative. Reports below use the latest feed window.</p>';
      draw();
    }
    function makeLand() {
      const T = THREE,
        g = new T.PlaneGeometry(2, 2, 255, 255);
      g.rotateX(-Math.PI / 2);
      const colors = new Float32Array(heights.length * 3);
      const stops = [
        [0, 0x174266],
        [1, 0x2a594f],
        [350, 0x437763],
        [900, 0x85956f],
        [1600, 0xb7aa86],
        [2400, 0xbfc6bf],
        [3400, 0xf2fbff],
      ].map(([v, c]) => [v, new T.Color(c)]);
      const c = new T.Color();
      for (let i = 0; i < heights.length; i++) {
        const h = heights[i];
        if (h <= 0) c.copy(stops[0][1]);
        else {
          let k = 1;
          while (k < stops.length - 2 && h > stops[k + 1][0]) k++;
          c.copy(stops[k][1]).lerp(
            stops[k + 1][1],
            clamp((h - stops[k][0]) / (stops[k + 1][0] - stops[k][0]), 0, 1),
          );
        }
        c.toArray(colors, i * 3);
      }
      g.setAttribute('color', new T.BufferAttribute(colors, 3));
      land = new T.Mesh(g, new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }));
      scene.add(land);
      const optimal = clamp(Math.round((0.14 * tile.width) / Math.max(1, peak)), 1, 35);
      q('#relief').value = optimal;
      relief();
    }
    const sample = (x, y) =>
      heights[clamp(Math.round(y * 255), 0, 255) * 256 + clamp(Math.round(x * 255), 0, 255)];
    const scaled = (h) => ((Math.max(0, h) * 2) / tile.width) * Number(q('#relief').value);
    let wall;
    function skirt() {
      disposeObj(wall);
      const T = THREE,
        pos = [],
        g = land.geometry.attributes.position;
      const ring = [
        ...Array.from({ length: 256 }, (_, i) => i),
        ...Array.from({ length: 255 }, (_, i) => 255 + (i + 1) * 256),
        ...Array.from({ length: 255 }, (_, i) => 65534 - i),
        ...Array.from({ length: 255 }, (_, i) => (254 - i) * 256),
      ];
      for (let j = 1; j < ring.length; j++) {
        const a = ring[j - 1],
          b = ring[j],
          p = (i) => [g.getX(i), g.getY(i), g.getZ(i)],
          bottom = (i) => [g.getX(i), -0.048, g.getZ(i)];
        pos.push(...p(a), ...p(b), ...bottom(b), ...bottom(b), ...bottom(a), ...p(a));
      }
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      wall = new T.Mesh(geo, new T.MeshLambertMaterial({ color: 0x29414a, side: T.DoubleSide }));
      scene.add(wall);
    }
    function relief() {
      if (!land) return;
      const g = land.geometry;
      for (let i = 0; i < heights.length; i++) g.attributes.position.setY(i, scaled(heights[i]));
      g.attributes.position.needsUpdate = true;
      g.computeVertexNormals();
      g.computeBoundingSphere();
      q('#gain').textContent = q('#relief').value + '×';
      const ceiling = scaled(peak);
      if (sky) sky.position.y = 0.6;
      if (ceiling > 0.31) {
        q('#relief').max = Math.max(1, Math.floor((0.155 * tile.width) / peak));
        if (+q('#relief').value < +q('#gain').textContent.slice(0, -1)) return relief();
      }
      skirt();
      markers();
      draw();
    }
    function markers() {
      if (!land || closed) return;
      const T = THREE;
      disposeObj(points);
      cols = rows
        .filter((r) => r.point)
        .map((r) => {
          const [x, y] = tilePos(r.lon, r.lat, tile.z);
          return { r, u: x - tile.x, v: y - tile.y };
        })
        .filter((a) => a.u >= 0 && a.v >= 0 && a.u < 1 && a.v < 1);
      const pos = [],
        rgb = [];
      cols.forEach(({ r, u, v }) => {
        pos.push(u * 2 - 1, scaled(sample(u, v)) + 0.018, v * 2 - 1);
        rgb.push(...new T.Color(r.id === focus?.id ? '#ffffff' : r.color).toArray());
      });
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new T.Float32BufferAttribute(rgb, 3));
      const mat = new T.PointsMaterial({
        vertexColors: true,
        size: 10,
        sizeAttenuation: false,
        depthTest: false,
        transparent: true,
      });
      mat.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `float d=length(gl_PointCoord-.5);if(d>.49)discard;if(d>.35)outgoingLight=vec3(.007,.018,.032);
    #include <opaque_fragment>`,
        );
      };
      points = new T.Points(geo, mat);
      points.renderOrder = 3;
      scene.add(points);
      const reports = cols.map((a) => a.r);
      q('#landDetail').innerHTML = focus && reports.some((r) => r.id === focus.id) ? inspect(focus) : '';
      q('#nearList').innerHTML =
        '<small>' +
        reports.length +
        ' mapped reports · latest feed' +
        (reports.length > 60 ? ' · first 60 listed' : '') +
        '</small>' +
        list(reports.slice(0, 60));
      bind(reports, () => {
        locate(focus);
        draw();
      });
      draw();
    }
    async function model(id, route) {
      try {
        const next = await fresh('/api/cloud/' + route);
        if (closed || serial !== id) return;
        cloud = next;
      } catch {
        if (closed || serial !== id) return;
        cloud = null;
      }
      clouds();
    }
    async function load() {
      if (closed || !camera) return;
      const previousLevel = tile?.z;
      const id = ++serial,
        [x, y] = tilePos(lon, lat, z).map(Math.floor),
        route = z + '/' + x + '/' + y;
      status.hidden = false;
      status.onclick = null;
      status.className = 'preparing';
      status.innerHTML = scan('Building terrain');
      cloud = undefined;
      clouds();
      probe.textContent = '';
      label();
      if (serial > 1) assess();
      model(id, route);
      q('#wider').disabled = z <= 5;
      q('#closer').disabled = z >= 11;
      try {
        const response = await fetch(
          location.protocol === 'file:' ? TILES + route + '.png' : '/api/dem/' + route,
          { signal: AbortSignal.timeout(14000) },
        );
        if (!response.ok) throw Error('Tile unavailable');
        const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
        if (id !== serial || closed) {
          bitmap.close();
          return;
        }
        const can = document.createElement('canvas');
        can.width = can.height = 256;
        const ctx = can.getContext('2d');
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        const data = ctx.getImageData(0, 0, 256, 256).data;
        const [_, mid] = geographic(x + 0.5, y + 0.5, z);
        tile = { x, y, z, route, width: (40075016.7 * Math.cos((mid * Math.PI) / 180)) / 2 ** z };
        heights = new Float32Array(65536);
        peak = 0;
        for (let i = 0; i < 65536; i++) {
          const j = i * 4;
          heights[i] = data[j] * 256 + data[j + 1] + data[j + 2] / 256 - 32768;
          peak = Math.max(peak, heights[i]);
        }
        if (!reduce.matches)
          range =
            previousLevel === undefined ? 3.6 : previousLevel < z ? 3.45 : previousLevel > z ? 2.54 : range;
        disposeObj(land);
        q('#relief').max = 35;
        makeLand();
        if (layerData) paintAccess(layerData);
        label();
        status.className = '';
        status.hidden = true;
        status.replaceChildren();
        clouds();
        q('#landStats').innerHTML =
          '<div class="layerKeys"><span>Span <b>~' +
          (tile.width / 1000).toFixed(0) +
          ' km</b></span><span>Grid max <b>' +
          Math.round(peak) +
          ' m</b></span></div>';
      } catch {
        if (id === serial && !closed) {
          status.className = '';
          status.textContent = 'Elevation unavailable · Retry';
          status.onclick = load;
          clearOverlay();
          disposeObj(land);
          disposeObj(points);
          disposeObj(wall);
          wall = land = points = null;
          tile = null;
          q('#landStats').innerHTML = q('#nearList').innerHTML = q('#landDetail').innerHTML = '';
          label();
          sky.visible = false;
          draw();
        }
      }
    }
    function interact() {
      const ray = new THREE.Raycaster(),
        canvas = renderer.domElement;
      ray.params.Points.threshold = 0.026;
      function pick(e) {
        if (!land || !tile) return;
        const rect = canvas.getBoundingClientRect();
        ray.setFromCamera(
          {
            x: (2 * (e.clientX - rect.left)) / rect.width - 1,
            y: 1 - (2 * (e.clientY - rect.top)) / rect.height,
          },
          camera,
        );
        const hit = ray.intersectObject(land)[0];
        if (!hit) return;
        const u = (hit.point.x + 1) / 2,
          v = (hit.point.z + 1) / 2;
        return [...geographic(tile.x + u, tile.y + v, tile.z), sample(u, v)];
      }
      let drag;
      canvas.onpointerdown = (e) => {
        canvas.setPointerCapture(e.pointerId);
        drag = [e.clientX, e.clientY, angle, elev];
      };
      canvas.onpointermove = (e) => {
        if (drag) {
          angle = drag[2] - (e.clientX - drag[0]) * 0.009;
          elev = clamp(drag[3] + (e.clientY - drag[1]) * 0.007, 0.23, 1.54);
          draw();
          return;
        }
        const p = pick(e);
        probe.textContent = p
          ? p[1].toFixed(3) + '°  ' + p[0].toFixed(3) + '°   ·   ' + Math.round(p[2]) + ' m'
          : '';
      };
      canvas.onpointercancel = () => (drag = null);
      canvas.onpointerup = (e) => {
        if (drag && Math.hypot(e.clientX - drag[0], e.clientY - drag[1]) < 5 && pick(e)) {
          const hit = ray.intersectObject(points)[0];
          if (hit) {
            explicit = true;
            focus = cols[hit.index].r;
            locate(focus);
          } else {
            const [lng, lt, h] = pick(e);
            q('#regions').value = '';
            focus = null;
            explicit = false;
            locate({ lon: lng, lat: lt, title: 'Selected point · ' + Math.round(h) + ' m' });
          }
        }
        drag = null;
      };
      canvas.ondblclick = (e) => {
        const p = pick(e);
        if (p && z < 11) {
          [lon, lat] = p;
          z++;
          targetRange = 2.73;
          load();
        }
      };
      canvas.onwheel = (e) => {
        e.preventDefault();
        targetRange = clamp(targetRange * Math.exp(e.deltaY * 0.0015), 0.85, 5);
        draw();
      };
      canvas.tabIndex = 0;
      canvas.setAttribute('aria-label', 'Terrain. Use arrow keys to orbit.');
      canvas.onkeydown = (e) => {
        if (!e.key.startsWith('Arrow')) return;
        e.preventDefault();
        angle += (e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0) * 0.15;
        elev = clamp(elev + (e.key === 'ArrowUp' ? 0.12 : e.key === 'ArrowDown' ? -0.12 : 0), 0.23, 1.54);
        draw();
      };
    }
    q('#regions').value = loc ? '' : '0';
    q('#regions').onchange = (e) => {
      if (e.target.value === '') return;
      focus = null;
      explicit = false;
      [, lon, lat] = preset[+e.target.value];
      z = 8;
      targetRange = 2.73;
      load();
    };
    q('#wider').onclick = () => {
      z = Math.max(5, z - 1);
      load();
    };
    q('#closer').onclick = () => {
      z = Math.min(11, z + 1);
      load();
    };
    q('#resetCam').onclick = () => {
      goalX = goalZ = 0;
      angle = -0.22;
      elev = 0.71;
      targetRange = 2.73;
      draw();
    };
    q('#cloudHour').oninput = (e) => {
      cursor = baseTime + (+e.target.value - 23) * H;
      clouds();
    };
    const stopCloud = () => {
      clearInterval(cloudPlay);
      cloudPlay = 0;
      q('#cloudPlay').textContent = 'Play';
    };
    q('#cloudPlay').onclick = () => {
      if (cloudPlay) return stopCloud();
      const slider = q('#cloudHour');
      if (+slider.value === 23) slider.value = 0;
      slider.dispatchEvent(new Event('input'));
      q('#cloudPlay').textContent = 'Pause';
      cloudPlay = setInterval(() => {
        if (document.hidden || +slider.value >= 23) return stopCloud();
        slider.stepUp();
        slider.dispatchEvent(new Event('input'));
      }, 1000);
    };
    q('#density').oninput = clouds;
    q('#relief').oninput = relief;
    const ro = new ResizeObserver(draw);
    ro.observe(host);
    three
      .then(() => {
        if (closed) return;
        const T = THREE;
        renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
        host.prepend(renderer.domElement);
        camera = new T.PerspectiveCamera(50, 1, 0.05, 30);
        scene = new T.Scene();
        scene.add(new T.HemisphereLight(0xd1ebff, 0x6a7286, 1.45));
        const sun = new T.DirectionalLight(0xfff0cc, 2.7);
        sun.position.set(-2, 1.4, -1.3);
        scene.add(sun);
        volume();
        interact();
        draw();
        load();
      })
      .catch(() => {
        status.className = '';
        status.textContent = '3D requires WebGL and the local rendering library. Compare remains available.';
      });
    refresh = () => {
      if (!closed && tile && status.hidden) {
        markers();
        model(serial, tile.route);
      }
    };
    dispose = () => {
      clearInterval(cloudPlay);
      closed = true;
      cancelAnimationFrame(frame);
      ro.disconnect();
      clearOverlay();
      grid?.dispose();
      scene?.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
      renderer?.dispose();
      renderer?.forceContextLoss();
    };
  }
  return { open, sync };
}
