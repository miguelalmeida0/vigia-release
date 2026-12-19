/* Front page: the More menu, the Care coverage hero and the server wake-up notice. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fmt = (n) => Math.round(n).toLocaleString('en-GB');

  // ------------------------------------------------------------------ More menu
  const toggle = $('#moreNav'), menu = $('#moreMenu');
  if (toggle && menu) {
    const items = () => [...menu.querySelectorAll('button')];
    const names = { thermal: 'Fire & heat', cyber: 'Cyber' };
    const set = (open, focus) => {
      menu.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      if (open && focus) items()[0].focus();
    };
    toggle.onclick = () => set(menu.hidden, true);
    menu.addEventListener('click', (e) => { if (e.target.closest('button')) set(false); });
    menu.addEventListener('keydown', (e) => {
      const list = items(), i = list.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length].focus();
      } else if (e.key === 'Escape') {
        e.stopPropagation();
        set(false);
        toggle.focus();
      }
    });
    document.addEventListener('pointerdown', (e) => {
      if (!menu.hidden && !e.target.closest('.moreNav')) set(false);
    });
    // Name the active secondary view on the closed button, so the current place stays visible.
    const label = () => {
      const view = document.body.dataset.view, name = names[view];
      $('span', toggle).textContent = name || 'More';
      toggle.setAttribute('aria-pressed', String(!!name));
    };
    new MutationObserver(label).observe(document.body, { attributes: true, attributeFilter: ['data-view'] });
    label();
  }

  // ------------------------------------------------------------------ Care coverage hero
  // The retained Kyiv export: a pair chosen for total reach still leaves people behind.
  let sample = null, loading = null;
  const HIDE = 'vigia-hero-hidden';
  const hidden = () => { try { return localStorage.getItem(HIDE) === '1'; } catch { return false; } };
  async function load() {
    if (sample || loading) return loading;
    loading = fetch('coverage-sample.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d || !Array.isArray(d.cells) || !d.chosen) return null;
        const sum = (c) => d.cells.filter((x) => x.change === c).reduce((a, x) => a + x.residents, 0);
        sample = { d, gained: sum('gained'), lost: sum('lost'), same: sum('same') };
        return sample;
      })
      .catch(() => null);
    return loading;
  }
  function map(d) {
    const W = 380, H = 190, lat0 = d.origin[1] * Math.PI / 180;
    const pts = d.cells.map((c) => [c.lon * Math.cos(lat0), c.lat]);
    const sites = [...d.chosen.ids, ...d.nearest.ids].map((i) => d.sites[i]).filter(Boolean);
    sites.forEach((s) => pts.push([s.coordinates[0] * Math.cos(lat0), s.coordinates[1]]));
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const k = Math.min((W - 16) / (x1 - x0 || 1), (H - 16) / (y1 - y0 || 1));
    const ox = (W - (x1 - x0) * k) / 2, oy = (H - (y1 - y0) * k) / 2;
    const X = (lon) => ox + (lon * Math.cos(lat0) - x0) * k, Y = (lat) => H - oy - (lat - y0) * k;
    // Size each square from the median distance to the nearest other cell.
    const P = d.cells.map((c) => [X(c.lon), Y(c.lat)]);
    const nn = P.map(([a, b], i) => Math.min(...P.map(([u, v], j) => (i === j ? Infinity : Math.hypot(a - u, b - v))))).sort((a, b) => a - b);
    const size = Math.max(3, Math.min(14, (nn[Math.floor(nn.length / 2)] || 6) * 0.86));
    const cells = d.cells.map((c) =>
      `<rect class="hc ${c.change}" x="${(X(c.lon) - size / 2).toFixed(1)}" y="${(Y(c.lat) - size / 2).toFixed(1)}" width="${size.toFixed(1)}" height="${size.toFixed(1)}" rx="1"/>`).join('');
    const mark = (ids, cls) => ids.map((i) => d.sites[i]).filter(Boolean)
      .map((s) => `<circle class="${cls}" cx="${X(s.coordinates[0]).toFixed(1)}" cy="${Y(s.coordinates[1]).toFixed(1)}" r="4.5"/>`).join('');
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Kyiv population cells coloured by the change in access between the nearest pair of care sites and the chosen pair">${cells}${mark(d.nearest.ids, 'hs near')}${mark(d.chosen.ids, 'hs chosen')}</svg>`;
  }
  async function hero(box) {
    if (!box) return;
    if (hidden()) { box.replaceChildren(); return; }
    if (!sample) {
      box.innerHTML = '';
      await load();
      if (!sample || !box.isConnected || hidden()) return;
    }
    const { d, gained, lost } = sample, net = gained - lost;
    box.innerHTML = `<article class="hero" aria-labelledby="heroTitle">
      <div class="heroTop"><small>Care coverage · ${esc(d.area)}</small><button class="link" id="heroHide" aria-label="Hide this analysis">Hide</button></div>
      <h3 id="heroTitle">A better total can still leave people behind</h3>
      <p>The pair of care sites that reaches the most people puts <b>${fmt(net)}</b> more residents within ${d.roadLimitKm} km by road than the two nearest sites. It also takes <b class="lost">${fmt(lost)}</b> out of range.</p>
      ${map(d)}
      <div class="heroKey"><span><i class="hc gained"></i>${fmt(gained)} gain access</span><span><i class="hc lost"></i>${fmt(lost)} lose it</span><span><i class="hc same"></i>Unchanged</span><span><i class="hs chosen"></i>Chosen</span><span><i class="hs near"></i>Nearest</span></div>
      <div class="heroActs"><button class="btn pri" id="heroOpen">Compare sites in Kyiv</button><small>Saved ${esc(d.generated.slice(0, 10))} · ${esc(d.population)} · ${esc(d.careSources)}</small></div>
    </article>`;
    $('#heroHide', box).onclick = () => {
      try { localStorage.setItem(HIDE, '1'); } catch {}
      box.replaceChildren();
    };
    $('#heroOpen', box).onclick = () => window.VigiaCoverage?.open({ city: 'Kyiv' });
  }

  // ------------------------------------------------------------------ wake-up notice
  function waking(box, state) {
    if (!box) return;
    if (!state) { box.hidden = true; box.replaceChildren(); return; }
    const s = Math.round(state.elapsed / 1000);
    box.hidden = false;
    box.innerHTML = `<div class="wakeBar" aria-hidden="true"><i></i></div>
      <b>Starting the live server</b>
      <p>The hosted server sleeps after 15 idle minutes and takes about a minute to start. Reports appear as soon as it answers.</p>
      <small>Waiting ${s} s · Next check in ${Math.max(1, Math.round(state.next / 1000))} s</small>`;
  }

  window.VigiaHome = { hero, waking };
})();
