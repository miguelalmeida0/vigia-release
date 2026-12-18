/* Vigia globe: the home-screen Earth. Owns one WebGL canvas inside #map.
   Scene units: R = 1 is 6371 km. y points north, lon 0 lies on +x, east is -z,
   which matches three.js SphereGeometry texture coordinates. */
(() => {
  'use strict';
  const D2R = Math.PI / 180,
    R2D = 180 / Math.PI,
    R_KM = 6371;
  const RM = matchMedia('(prefers-reduced-motion: reduce)');
  const HOME = { lon: 15, lat: 43, h: 1.75, tilt: 22 };

  // ---------------------------------------------------------------- math
  const toVec = (lon, lat, r = 1) => {
    const p = lat * D2R,
      l = lon * D2R,
      c = Math.cos(p);
    return [r * c * Math.cos(l), r * Math.sin(p), -r * c * Math.sin(l)];
  };
  const fromVec = (x, y, z) => {
    const r = Math.hypot(x, y, z) || 1;
    return [Math.atan2(-z, x) * R2D, Math.asin(Math.max(-1, Math.min(1, y / r))) * R2D];
  };
  function gcDist(lon1, lat1, lon2, lat2) {
    const p1 = lat1 * D2R,
      p2 = lat2 * D2R,
      dp = p2 - p1,
      dl = (lon2 - lon1) * D2R;
    const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(a)));
  }
  function bearing(lon1, lat1, lon2, lat2) {
    const p1 = lat1 * D2R,
      p2 = lat2 * D2R,
      dl = (lon2 - lon1) * D2R;
    return (
      (Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) *
        R2D +
        360) %
      360
    );
  }
  function destination(lon, lat, brg, km) {
    const d = km / R_KM,
      t = brg * D2R,
      p = lat * D2R,
      l = lon * D2R;
    const p2 = Math.asin(Math.sin(p) * Math.cos(d) + Math.cos(p) * Math.sin(d) * Math.cos(t));
    const l2 = l + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(p), Math.cos(d) - Math.sin(p) * Math.sin(p2));
    return [((((l2 * R2D + 540) % 360) + 360) % 360) - 180, p2 * R2D];
  }
  // Low-precision solar position (Astronomical Almanac), good to ~0.01° in declination.
  function subsolar(date) {
    const d = (+date - Date.UTC(2000, 0, 1, 12)) / 864e5;
    const g = (357.529 + 0.98560028 * d) * D2R,
      q = 280.459 + 0.98564736 * d;
    const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D2R,
      e = (23.439 - 0.00000036 * d) * D2R;
    const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) * R2D,
      dec = Math.asin(Math.sin(e) * Math.sin(L)) * R2D;
    const gmst = 280.46061837 + 360.98564736629 * d;
    return { lon: ((((ra - gmst) % 360) + 540) % 360) - 180, lat: dec };
  }
  const slerp = (a, b, t) => {
    const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])),
      w = Math.acos(dot);
    if (w < 1e-6) return a.slice();
    const s = Math.sin(w),
      ka = Math.sin((1 - t) * w) / s,
      kb = Math.sin(t * w) / s;
    return [a[0] * ka + b[0] * kb, a[1] * ka + b[1] * kb, a[2] * ka + b[2] * kb];
  };
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
  const math = { toVec, fromVec, gcDist, bearing, destination, subsolar, slerp };

  // ---------------------------------------------------------------- state
  const factories = [],
    mods = [];
  let T, el, canvas, renderer, scene, camera, earth, atmo, hud, ctx;
  let shown = false,
    raf = 0,
    timer = 0,
    frames = 0,
    lastFrame = 0,
    soft = false,
    scale = 1,
    W = 0,
    H = 0,
    introDone = false,
    hooks = {},
    records = [],
    selected = null,
    lost = false;
  const cam = { ...HOME, vlon: 0, vlat: 0 };
  let flight = null,
    drag = null,
    interactUntil = 0;
  const sunDir = [1, 0, 0];
  let blocks = [];
  // HUD panels that floating labels must not sit under
  const covered = (x, y) => blocks.some((b) => x > b[0] - 4 && x < b[2] + 4 && y > b[1] - 10 && y < b[3] + 10);
  // Floating labels: modules request a box at an anchor each frame; higher priority wins,
  // a label that would overlap a placed one or sit under a HUD panel is hidden.
  let requests = [];
  const managed = new Set();
  const label = (el, x, y, box) => {
    managed.add(el);
    requests.push({ el, x, y, ...box });
  };
  function layoutLabels() {
    const taken = [];
    requests.sort((a, b) => (b.prio || 0) - (a.prio || 0));
    const shown = new Set();
    for (const q of requests) {
      const r = [q.x + (q.dx || 0), q.y - q.h / 2, q.x + (q.dx || 0) + q.w, q.y + q.h / 2];
      const off = r[0] < 0 || r[2] > W || r[1] < 0 || r[3] > H;
      const hit = off || covered((r[0] + r[2]) / 2, q.y) || taken.some((t) => r[0] < t[2] && r[2] > t[0] && r[1] < t[3] && r[3] > t[1]);
      if (hit) continue;
      taken.push(r);
      shown.add(q.el);
      q.el.style.transform = 'translate(' + q.x.toFixed(1) + 'px,' + q.y.toFixed(1) + 'px)';
    }
    for (const el of managed) el.hidden = !shown.has(el);
    requests = [];
  }

  function use(name, factory) {
    factories.push({ name, factory });
    if (ctx) mods.push(Object.assign({ name }, factory(ctx)));
  }

  // ---------------------------------------------------------------- loading
  function load(src) {
    return new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = ok;
      s.onerror = fail;
      document.head.append(s);
    });
  }
  // Decode off the main thread with createImageBitmap; without a GPU, halve the size first.
  async function texture(url, half) {
    const src = (window.VIGIA_ASSETS && VIGIA_ASSETS[url]) || url;
    let t;
    try {
      const blob = await (await fetch(src)).blob();
      // The packaged textures are 2:1. Set the target once instead of decoding
      // three full-size images twice to discover their dimensions.
      const width = url === 'earth-relief.png' ? 1024 : 2048;
      const bmp = await createImageBitmap(blob, {
        imageOrientation: 'flipY',
        ...(half ? { resizeWidth: width, resizeHeight: width / 2, resizeQuality: 'medium' } : {}),
      });
      t = new T.Texture(bmp);
      t.flipY = false;
    } catch {
      const img = new Image();
      img.decoding = 'async';
      img.src = src;
      await img.decode();
      t = new T.Texture(img);
    }
    t.anisotropy = half ? 1 : 4;
    t.needsUpdate = true;
    return t;
  }

  // ---------------------------------------------------------------- shaders
  const EARTH_V = `
    varying vec2 vUv; varying vec3 vN; varying vec3 vW;
    void main(){ vUv=uv; vN=normalize(position); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz;
      gl_Position=projectionMatrix*viewMatrix*w; }`;
  const EARTH_F = `
    uniform sampler2D dayT, nightT, reliefT; uniform vec3 sun; uniform vec3 eye; uniform float reliefK;
    varying vec2 vUv; varying vec3 vN; varying vec3 vW;
    vec4 cw(float a){ float a2=a*a, a3=a2*a; return vec4(-a3+3.*a2-3.*a+1.,3.*a3-6.*a2+4.,-3.*a3+3.*a2+3.*a+1.,a3)/6.; }
    float cubic(sampler2D t, vec2 uv, vec2 sz){
      vec2 st=uv*sz-.5, i=floor(st), f=st-i; vec4 x=cw(f.x), y=cw(f.y);
      vec4 c=i.xxyy+vec2(-.5,1.5).xyxy; vec4 s=vec4(x.xz+x.yw,y.xz+y.yw);
      vec4 o=(c+vec4(x.yw,y.yw)/s)/sz.xxyy;
      float a=texture2D(t,o.xz).r,b=texture2D(t,o.yz).r,d=texture2D(t,o.xw).r,e=texture2D(t,o.yw).r;
      float sx=s.x/(s.x+s.y), sy=s.z/(s.z+s.w);
      return mix(mix(e,d,sx),mix(b,a,sx),sy); }
    void main(){
      vec3 n=normalize(vN);
    #ifdef SOFT
      vec3 nr=n;
    #else
      float cl=max(length(n.xz),.05);
      vec3 E=normalize(vec3(n.z,0.,-n.x)+vec3(1e-5)); vec3 N=cross(n,E);
      vec2 tx=vec2(1./2048.,1./1024.);
      float hE=texture2D(reliefT,vUv+vec2(tx.x,0.)).r-texture2D(reliefT,vUv-vec2(tx.x,0.)).r;
      float hN=texture2D(reliefT,vUv+vec2(0.,tx.y)).r-texture2D(reliefT,vUv-vec2(0.,tx.y)).r;
      vec3 nr=normalize(n-reliefK*(hE/cl*E+hN*N));
    #endif
      vec4 rel=texture2D(reliefT,vUv);
      float water=rel.g;
      vec3 V=normalize(eye-vW);
      float ndl=dot(n,sun);
      float dayMix=smoothstep(-.09,.13,ndl);
      vec3 day=texture2D(dayT,vUv).rgb;
      float g=dot(day,vec3(.299,.587,.114));
      day=mix(vec3(g),day,.86)*.94;
      float shade=max(dot(nr,sun),0.);
      vec3 col=day*(.07+1.12*pow(mix(shade,max(ndl,0.),water),.6));
      vec3 Rf=reflect(-sun,n);
      col+=vec3(1.,.93,.82)*pow(max(dot(Rf,V),0.),160.)*.32*water*dayMix;
      float phase=ndl/.085;
      float tw=exp(-phase*phase);
      col+=vec3(.55,.24,.08)*tw*.18;
    #ifdef SOFT
      float lights=texture2D(nightT,vUv).r;
    #else
      float lights=cubic(nightT,vUv,vec2(4096.,2048.));
    #endif
      vec3 night=day*.055+vec3(1.,.7,.38)*pow(lights,1.55)*1.45;
      col=mix(night,col,dayMix);
      // The global night texture has no street-scale detail.
      col=mix(vec3(.045,.07,.092)+col*.14,col,smoothstep(.04,.18,length(eye-vW)));
      float rim=pow(1.-max(dot(n,V),0.),3.2);
      col+=vec3(.32,.52,.95)*rim*.45*smoothstep(-.25,.35,ndl);
      gl_FragColor=vec4(col,1.);
    }`;
  const ATMO_V = `varying vec3 vN; varying vec3 vW;
    void main(){ vN=normalize(position); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;
  const ATMO_F = `uniform vec3 sun; uniform vec3 eye; varying vec3 vN; varying vec3 vW;
    void main(){
      vec3 V=normalize(eye-vW); float f=dot(vN,V);
      float edge=clamp(1.+f*1.55,0.,1.);
      float squared=edge*edge;
      float i=squared*squared*edge*smoothstep(-.35,.4,dot(vN,sun));
      gl_FragColor=vec4(vec3(.36,.58,1.)*i*.85,1.);
    }`;
  const LINE_V = `attribute float a; uniform float alpha; varying float va; void main(){ va=a*alpha; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`;
  const LINE_F = `uniform vec3 color; varying float va; void main(){ gl_FragColor=vec4(color,va); }`;

  // A plain line material with raw (unmanaged) colour, used by all modules.
  function lineMaterial(rgb, alpha = 1, extra = {}) {
    return new T.ShaderMaterial({
      uniforms: { color: { value: new T.Vector3(...rgb) }, alpha: { value: alpha } },
      vertexShader: LINE_V,
      fragmentShader: LINE_F,
      transparent: true,
      depthWrite: false,
      ...extra,
    });
  }
  function lineGeometry(segments, r = 1.0006, alphas) {
    // segments: array of flat [lon,lat,lon,lat,...] polylines -> LineSegments geometry
    const pos = [],
      a = [];
    segments.forEach((s, k) => {
      for (let i = 0; i + 3 < s.length; i += 2) {
        pos.push(...toVec(s[i], s[i + 1], r), ...toVec(s[i + 2], s[i + 3], r));
        const v = alphas ? alphas[k] : 1;
        a.push(v, v);
      }
    });
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('a', new T.Float32BufferAttribute(a, 1));
    return g;
  }

  // ---------------------------------------------------------------- mount
  async function mount(container, options = {}) {
    el = container;
    hooks = options;
    try {
      if (!window.THREE) await load('three.min.js');
      T = window.THREE;
      // Let the browser present the overview after parsing the renderer.
      await new Promise(resolve => setTimeout(resolve, 0));
      // Find out first whether WebGL runs in software: there, multisampling and anisotropic
      // filtering multiply the cost of every frame, and the browser reads each frame back.
      if (typeof options.software === 'boolean') soft = options.software;
      else {
        const scout = document.createElement('canvas').getContext('webgl');
        const info = scout && scout.getExtension('WEBGL_debug_renderer_info');
        soft = /swiftshader|llvmpipe|software|basic render/i.test(info ? scout.getParameter(info.UNMASKED_RENDERER_WEBGL) : '');
        scout?.getExtension('WEBGL_lose_context')?.loseContext();
      }
      await new Promise(resolve=>setTimeout(resolve,0));
      canvas = document.createElement('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      el.prepend(canvas);
      const attrs = { antialias: !soft, alpha: false, powerPreference: 'high-performance' };
      const gl2 = canvas.getContext('webgl2', attrs) || canvas.getContext('webgl', attrs);
      if (!gl2) throw new Error('No WebGL');
      await new Promise(resolve=>setTimeout(resolve,0));
      renderer = new T.WebGLRenderer({ canvas, context: gl2, ...attrs });
      await new Promise(resolve => setTimeout(resolve, 0));
    } catch (e) {
      canvas?.remove();
      canvas = null;
      return false;
    }
    renderer.outputColorSpace = T.LinearSRGBColorSpace;
    renderer.setClearColor(0x020304, 1);
    scale = soft ? 0.5 : 1;
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      lost = true;
      stop();
      hooks.onLost?.();
    });
    scene = new T.Scene();
    camera = new T.PerspectiveCamera(30, 1, 0.001, 20);
    hud = document.createElement('div');
    hud.className = 'ghud';
    el.append(hud);

    let day, night, relief;
    try {
      const layers = ['earth-day.jpg', 'earth-night.jpg', 'earth-relief.png'];
      if (soft) {
        // Keep CPU decoding and software GL from competing for three large
        // image buffers at once. Yield between uploads on slower devices.
        const decoded = [];
        for (const url of layers) {
          decoded.push(await texture(url, true));
          await new Promise(resolve => setTimeout(resolve, 0));
        }
        [day, night, relief] = decoded;
      } else [day, night, relief] = await Promise.all(layers.map(url => texture(url, false)));
    } catch (e) {
      renderer.dispose();
      canvas.remove();
      hud.remove();
      return false;
    }
    relief.minFilter = T.LinearFilter;
    relief.generateMipmaps = false;
    earth = new T.Mesh(
      new T.SphereGeometry(1, soft ? 160 : 256, soft ? 80 : 128),
      new T.ShaderMaterial({
        uniforms: {
          dayT: { value: day },
          nightT: { value: night },
          reliefT: { value: relief },
          sun: { value: new T.Vector3(1, 0, 0) },
          eye: { value: new T.Vector3() },
          reliefK: { value: 2.4 },
        },
        vertexShader: EARTH_V,
        fragmentShader: EARTH_F,
        defines: soft ? { SOFT: 1 } : {},
      }),
    );
    earth.renderOrder = 0;
    scene.add(earth);
    atmo = new T.Mesh(
      new T.SphereGeometry(1.035, soft ? 64 : 96, soft ? 32 : 48),
      new T.ShaderMaterial({
        uniforms: { sun: earth.material.uniforms.sun, eye: earth.material.uniforms.eye },
        vertexShader: ATMO_V,
        fragmentShader: ATMO_F,
        side: T.BackSide,
        blending: T.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    scene.add(atmo);

    if (options.borders) {
      const b = new T.LineSegments(lineGeometry(options.borders, 1.0007), lineMaterial([0.86, 0.88, 0.9], 0.2));
      b.renderOrder = 2;
      scene.add(b);
    }
    ctx = {
      THREE: T,
      scene,
      camera,
      el,
      hud,
      math,
      toVec,
      sunDir,
      soft: () => soft,
      places: options.places || [],
      rm: () => RM.matches,
      request,
      lineMaterial,
      lineGeometry,
      screenOf,
      pickRay,
      view: () => ({ ...cam, W, H }),
      flyTo,
      records: () => records,
      selected: () => selected,
      fetchJSON,
      emit: (name, ...a) => hooks[name]?.(...a),
      frameNo: () => frames,
      covered,
      label,
      eye: earth.material.uniforms.eye.value,
      pixelRatio: () => renderer.getPixelRatio(),
    };
    for (const f of factories) mods.push(Object.assign({ name: f.name }, f.factory(ctx)));
    placeCamera();
    // Compile every shader (hidden layers too) and upload the textures before the first frame,
    // one step per task, so no single task carries the whole start-up.
    const hidden = [];
    scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
    });
    try {
      await new Promise(resolve=>setTimeout(resolve,0));
      await renderer.compileAsync(scene, camera);
    } catch {}
    hidden.forEach((o) => (o.visible = false));
    for (const t of [day, night, relief]) {
      await new Promise(resolve=>setTimeout(resolve,0));
      renderer.initTexture(t);
      await new Promise((r) => setTimeout(r, 30));
    }
    // Software GL often defers the first pipeline build to the first
    // composited frame. Warm it on a tiny offscreen target, leaving the
    // working overview in place. Poll progress without blocking a frame.
    const gl = renderer.getContext();
    if (soft && gl.fenceSync) {
      const probe = new T.WebGLRenderTarget(16, 16);
      let fence;
      try {
        renderer.setRenderTarget(probe);
        renderer.render(scene, camera);
        renderer.setRenderTarget(null);
        fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const until = performance.now() + 700;
        do {
          await new Promise(resolve => setTimeout(resolve, 12));
        } while (fence && gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED && performance.now() < until);
      } finally {
        if (fence) gl.deleteSync(fence);
        renderer.setRenderTarget(null);
        probe.dispose();
      }
    }
    new ResizeObserver(resize).observe(el);
    resize();
    bindInput();
    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : request()));
    RM.addEventListener?.('change', () => request());
    return true;
  }

  // Served app: ask the local proxy. Without one (file: or a plain static server) try the provider directly.
  async function fetchJSON(path, direct) {
    let missing = location.protocol === 'file:';
    if (!missing) {
      try {
        const r = await fetch(path, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
        if (r.ok) return await r.json();
        missing = r.status === 404;
      } catch {}
    }
    if (missing && direct) return direct();
    throw new Error('Unavailable');
  }

  // ---------------------------------------------------------------- camera
  let sized = '';
  function resize() {
    if (!renderer) return;
    const previous = W && H && homeView();
    const atHome = previous && !drag && !flight && !selected && ['lon','lat','h','tilt'].every(k => Math.abs(cam[k] - previous[k]) < 0.0001);
    W = el.clientWidth;
    H = el.clientHeight;
    if (!W || !H) return;
    // resizing to the same size would still clear the drawing buffer
    const key = W + 'x' + H + '@' + devicePixelRatio;
    if (key === sized) return;
    sized = key;
    renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1) * scale);
    renderer.setSize(W, H, false);
    if (atHome) Object.assign(cam,homeView());
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    request();
  }
  function basis(lon, lat) {
    const P = toVec(lon, lat),
      p = lat * D2R,
      l = lon * D2R;
    const N = [-Math.sin(p) * Math.cos(l), Math.cos(p), Math.sin(p) * Math.sin(l)];
    const E = [-Math.sin(l), 0, -Math.cos(l)];
    return { P, N, E };
  }
  function placeCamera() {
    const { P, N } = basis(cam.lon, cam.lat),
      t = cam.tilt * D2R,
      c = Math.cos(t),
      s = Math.sin(t),
      h = cam.h;
    camera.position.set(P[0] + h * (c * P[0] - s * N[0]), P[1] + h * (c * P[1] - s * N[1]), P[2] + h * (c * P[2] - s * N[2]));
    camera.up.set(N[0] * c + P[0] * s, N[1] * c + P[1] * s, N[2] * c + P[2] * s);
    camera.lookAt(P[0], P[1], P[2]);
    camera.near = Math.max(0.0005, h * 0.04);
    camera.far = h + 30;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    earth.material.uniforms.eye.value.copy(camera.position);
  }
  const maxTilt = () => (cam.h > 1 ? 24 : cam.h > 0.4 ? 45 : 60);
  function clampCam() {
    cam.h = Math.max(0.02, Math.min(4, cam.h));
    cam.lat = Math.max(-85, Math.min(85, cam.lat));
    cam.lon = ((((cam.lon + 180) % 360) + 360) % 360) - 180;
    cam.tilt = Math.max(0, Math.min(maxTilt(), cam.tilt));
  }
  function flyTo(to, ms = 1400) {
    const from = { lon: cam.lon, lat: cam.lat, h: cam.h, tilt: cam.tilt };
    to = { ...from, ...to };
    if (RM.matches || ms <= 0) {
      Object.assign(cam, to);
      clampCam();
      flight = null;
      request();
      return;
    }
    const arc = gcDist(from.lon, from.lat, to.lon, to.lat) / R_KM;
    flight = {
      from,
      to,
      a: toVec(from.lon, from.lat),
      b: toVec(to.lon, to.lat),
      t0: performance.now(),
      ms,
      bump: Math.min(1.6, arc * 0.9),
    };
    cam.vlon = cam.vlat = 0;
    request();
  }
  function stepFlight(now) {
    if (!flight) return false;
    const u = Math.min(1, (now - flight.t0) / flight.ms),
      k = ease(u);
    const [lon, lat] = fromVec(...slerp(flight.a, flight.b, k));
    const lh = Math.log(flight.from.h) + (Math.log(flight.to.h) - Math.log(flight.from.h)) * k;
    cam.lon = lon;
    cam.lat = lat;
    cam.h = Math.exp(lh) + flight.bump * Math.sin(Math.PI * k) * Math.min(1, flight.to.h + 0.3);
    cam.tilt = flight.from.tilt + (flight.to.tilt - flight.from.tilt) * k;
    if (u >= 1) {
      Object.assign(cam, flight.to);
      const done = flight.done;
      flight = null;
      done?.();
    }
    clampCam();
    return true;
  }
  // Narrow (portrait) map areas need a higher camera to keep Europe's width in view.
  function homeView() {
    if (document.body.classList.contains('phoneMap')) {
      // Frame the monitored region between the filter rail and thumb controls.
      return {lon:14, lat:48, tilt:24, h:Math.min(3.2, Math.max(1.35, 1.52 * H / W))};
    }
    return { ...HOME, h: HOME.h * Math.max(1, 1.2 / Math.max(0.3, W / Math.max(1, H))) };
  }
  function home(animate = true) {
    flyTo(homeView(), animate ? 1300 : 0);
  }
  function zoom(f) {
    flyTo({ h: Math.max(0.02, Math.min(4, cam.h / f)) }, 450);
  }

  // ---------------------------------------------------------------- picking and projection
  const v3 = () => new T.Vector3();
  function screenOf(lon, lat, r = 1.001) {
    if (!camera || !W) return null;
    const p = toVec(lon, lat, r),
      c = camera.position;
    // hidden behind the horizon?
    const dot = p[0] * (c.x - p[0]) + p[1] * (c.y - p[1]) + p[2] * (c.z - p[2]);
    if (dot < 0) return null;
    const v = new T.Vector3(...p).project(camera);
    if (v.z > 1) return null;
    return [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H];
  }
  function pickRay(x, y) {
    const v = new T.Vector3((x / W) * 2 - 1, -(y / H) * 2 + 1, 0.5).unproject(camera);
    const o = camera.position,
      d = v.sub(o).normalize();
    const b = o.dot(d),
      c = o.dot(o) - 1,
      disc = b * b - c;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    if (t < 0) return null;
    return fromVec(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t);
  }

  // ---------------------------------------------------------------- input
  function bindInput() {
    const pts = new Map();
    let pinch = null;
    const local = (e) => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (e.target.closest('button,a,.gstop')) return;
      el.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, local(e));
      flight = null;
      cam.vlon = cam.vlat = 0;
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), h: cam.h };
        drag = null;
        return;
      }
      const [x, y] = local(e);
      drag = { x, y, t: performance.now(), moved: 0, tilt: e.shiftKey || e.button === 2, grab: pickRay(x, y) };
      el.classList.add('drag');
    });
    el.addEventListener('pointermove', (e) => {
      e.stopPropagation();
      const [x, y] = local(e);
      if (pts.has(e.pointerId)) pts.set(e.pointerId, [x, y]);
      if (pinch && pts.size === 2) {
        const [a, b] = [...pts.values()];
        cam.h = pinch.h * (pinch.d / Math.max(10, Math.hypot(a[0] - b[0], a[1] - b[1])));
        clampCam();
        interact();
        return;
      }
      if (!drag) {
        hover(x, y);
        return;
      }
      const dx = x - drag.x,
        dy = y - drag.y,
        now = performance.now(),
        dt = Math.max(8, now - drag.t);
      drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.tilt) {
        cam.tilt += dy * 0.25;
      } else {
        const before = [cam.lon, cam.lat];
        const g = drag.grab && pickRay(x, y);
        if (drag.grab && g) {
          // keep the grabbed ground point under the pointer
          const a = toVec(...g),
            b = toVec(...drag.grab),
            q = new T.Quaternion().setFromUnitVectors(new T.Vector3(...a), new T.Vector3(...b));
          const t = new T.Vector3(...toVec(cam.lon, cam.lat)).applyQuaternion(q);
          [cam.lon, cam.lat] = fromVec(t.x, t.y, t.z);
        } else {
          const k = ((cam.h * Math.tan(15 * D2R) * 2) / H) * R2D;
          cam.lon -= (dx * k) / Math.max(0.2, Math.cos(cam.lat * D2R));
          cam.lat += dy * k;
        }
        let dl = cam.lon - before[0];
        if (dl > 180) dl -= 360;
        if (dl < -180) dl += 360;
        cam.vlon = (dl / dt) * 16;
        cam.vlat = ((cam.lat - before[1]) / dt) * 16;
      }
      drag.x = x;
      drag.y = y;
      drag.t = now;
      clampCam();
      interact();
    });
    const end = (e) => {
      e.stopPropagation();
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      el.classList.remove('drag');
      if (!drag) return;
      const d = drag;
      drag = null;
      if (performance.now() - d.t > 90 || RM.matches) cam.vlon = cam.vlat = 0;
      if (d.moved < 5 && e.type === 'pointerup') {
        const [x, y] = local(e);
        click(x, y);
      }
      request();
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('pointerleave', (e) => {
      e.stopPropagation();
      hooks.onHover?.(null);
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        flight = null;
        const [x, y] = local(e),
          f = Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)),
          g = pickRay(x, y),
          oldH = cam.h;
        cam.h *= f;
        clampCam();
        if (g && cam.h < oldH) {
          const t = 1 - cam.h / oldH;
          [cam.lon, cam.lat] = fromVec(...slerp(toVec(cam.lon, cam.lat), toVec(...g), t));
        }
        clampCam();
        interact();
      },
      { passive: false },
    );
  }
  function interact() {
    interactUntil = performance.now() + 250;
    request();
  }
  function stepInertia(dt) {
    if (drag || flight || (Math.abs(cam.vlon) < 1e-4 && Math.abs(cam.vlat) < 1e-4)) return false;
    const f = dt / 16;
    cam.lon += cam.vlon * f;
    cam.lat += cam.vlat * f;
    const decay = Math.pow(0.9, f);
    cam.vlon *= decay;
    cam.vlat *= decay;
    clampCam();
    return true;
  }
  let hoverId = null;
  function hover(x, y) {
    let best = null;
    for (const m of mods) {
      const h = m.pick?.(x, y);
      if (h && (!best || h.d < best.d)) best = h;
    }
    const id = best ? best.id : null;
    el.style.cursor = id ? 'pointer' : '';
    if (id !== hoverId) {
      hoverId = id;
      hooks.onHover?.(id, x, y);
    } else if (id) hooks.onHover?.(id, x, y);
  }
  function click(x, y) {
    let best = null;
    for (const m of mods) {
      const h = m.pick?.(x, y);
      if (h && (!best || h.d < best.d)) best = h;
    }
    if (best) (best.onPick || hooks.onPick)?.(best.id);
  }

  // ---------------------------------------------------------------- frame loop
  function request() {
    if (!shown || raf || lost || document.hidden || !renderer) return;
    clearTimeout(timer);
    timer = 0;
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    cancelAnimationFrame(raf);
    clearTimeout(timer);
    raf = timer = 0;
  }
  function render() {
    // At rest, resolve street labels at CSS resolution even on a software
    // renderer. Resize in the same task as the draw to keep the canvas filled.
    if (soft) {
      const idle = !drag && !flight && performance.now() >= interactUntil;
      const ratio = Math.min(2, devicePixelRatio || 1) * scale;
      // Only cap the moving surface on software drivers. Labels are DOM
      // elements, so they remain native-resolution throughout a flight.
      const movingRatio = Math.min(ratio, Math.sqrt(112000 / Math.max(1,W*H)));
      const crisp = (cam.h < .12 && W*H < 1800000) || W*H < 360000;
      const target = !idle ? movingRatio : crisp ? Math.max(1, ratio) : ratio;
      if (renderer.getPixelRatio() !== target) renderer.setPixelRatio(target);
    }
    const s = subsolar(new Date());
    const v = toVec(s.lon, s.lat);
    sunDir[0] = v[0];
    sunDir[1] = v[1];
    sunDir[2] = v[2];
    earth.material.uniforms.sun.value.set(v[0], v[1], v[2]);
    placeCamera();
    renderer.render(scene, camera);
    frames++;
  }
  function frame(now) {
    raf = 0;
    if (!shown || lost) return;
    const dt = Math.min(64, now - (lastFrame || now));
    lastFrame = now;
    let fps = 0;
    if (stepFlight(now)) fps = 60;
    if (stepInertia(dt)) fps = 60;
    if (now < interactUntil || drag) fps = 60;
    placeCamera();
    // A module returns frames per second it needs; a negative value marks an animation the
    // person started (a replay), which reduced motion does not throttle.
    let asked = 0;
    for (const m of mods) {
      const want = m.frame?.(now, dt) || 0;
      if (want < 0) asked = Math.max(asked, -want);
      else if (want > fps) fps = want;
    }
    render();
    blocks = [...hud.querySelectorAll('.gblock')].map((b) => [b.offsetLeft, b.offsetTop, b.offsetLeft + b.offsetWidth, b.offsetTop + b.offsetHeight]);
    for (const m of mods) m.after?.(now);
    layoutLabels();
    if (RM.matches && !flight && !drag && now >= interactUntil) fps = Math.min(fps, 0.1);
    fps = Math.max(fps, asked);
    // a module may already have asked for the next frame during this one: keep a single chain
    if (raf || timer || !fps) return;
    if (soft) fps = Math.min(fps, flight || drag || now < interactUntil || asked ? 30 : 6);
    const gap = 1000 / fps - 12;
    if (gap <= 4) raf = requestAnimationFrame(frame);
    else timer = setTimeout(() => ((timer = 0), request()), gap);
  }

  // ---------------------------------------------------------------- public API
  function show(on) {
    if (!renderer) return;
    shown = !!on;
    if (!shown) return stop();
    resize();
    if (!introDone) {
      introDone = true;
      for (const m of mods) m.intro?.();
      if (!RM.matches) {
        Object.assign(cam, { lon: -38, lat: 24, h: 3.4, tilt: 0 });
        flyTo(homeView(), 3200);
        flight.done = () => mods.forEach((m) => m.landed?.());
      } else {
        Object.assign(cam, homeView());
        mods.forEach((m) => m.landed?.());
      }
    }
    request();
  }
  function setRecords(rows) {
    records = rows || [];
    for (const m of mods) m.records?.(records);
    request();
  }
  let beforeSel = null;
  function select(row) {
    const had = selected;
    selected = row || null;
    for (const m of mods) m.select?.(selected);
    if (selected && Number.isFinite(selected.lon)) {
      if (!had) beforeSel = { lon: cam.lon, lat: cam.lat, h: cam.h, tilt: cam.tilt };
      flyTo({ lon: selected.lon, lat: selected.lat, h: Math.min(cam.h, 0.34), tilt: Math.max(cam.tilt, 30) }, 1300);
    } else if (!selected && had && beforeSel) {
      flyTo(beforeSel, 900);
      beforeSel = null;
    }
    request();
  }
  function detail(row) {
    const parts = mods.map((m) => m.detail?.(row)).filter(Boolean);
    if (!parts.length) return null;
    const box = document.createElement('div');
    box.className = 'gdetail';
    box.append(...parts);
    return box;
  }
  function probe() {
    const out = {
      mounted: !!renderer,
      frames,
      drawing: !!(raf || timer),
      shown,
      soft,
      scale,
      cam: { lon: cam.lon, lat: cam.lat, h: cam.h, tilt: cam.tilt },
      sun: subsolar(new Date()),
      records: records.length,
    };
    for (const m of mods) Object.assign(out, m.probe?.() || {});
    return out;
  }
  // test and diagnostics helpers: render now and read pixels back in the same task
  const debug = {
    pixels(points) {
      render();
      const gl = renderer.getContext(),
        pr = renderer.getPixelRatio(),
        px = new Uint8Array(4);
      return points.map(([lon, lat]) => {
        const s = screenOf(lon, lat);
        if (!s) return null;
        gl.readPixels(Math.round(s[0] * pr), Math.round((H - s[1]) * pr), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return [px[0], px[1], px[2]];
      });
    },
    litFraction() {
      render();
      const gl = renderer.getContext(),
        w = gl.drawingBufferWidth,
        h = gl.drawingBufferHeight,
        px = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let n = 0,
        k = 0;
      for (let i = 0; i < px.length; i += 64, k++) if (px[i] + px[i + 1] + px[i + 2] > 45) n++;
      return n / k;
    },
    camera: () => ({ ...cam }),
    scene: () => scene,
    settle() {
      flight = null;
      cam.vlon = cam.vlat = 0;
    },
  };

  // ---------------------------------------------------------------- records layer (core)
  // Heat: filled dot sized by radiative power. Quake: ring sized by magnitude. Fire report: square.
  use('records', (c) => {
    const T = c.THREE;
    const KIND = { heat: [1, 0.596, 0.337, 0], quake: [0.533, 0.78, 1, 1], civil: [1, 0.408, 0.408, 2] };
    const mat = new T.ShaderMaterial({
      uniforms: { pr: { value: 1 }, zoom: { value: 1 }, eye: { value: c.eye } },
      vertexShader: `attribute vec3 color; attribute float size; attribute float shape;
        uniform float pr; uniform float zoom; uniform vec3 eye; varying vec3 vc; varying float vs; varying float vsh;
        void main(){ vc=color; vsh=shape; vs=size*zoom*pr; gl_PointSize=vs+2.;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
          if(dot(normalize(position),eye-position)<0.) gl_Position=vec4(2.,2.,2.,1.); }`,
      fragmentShader: `varying vec3 vc; varying float vs; varying float vsh;
        void main(){
          vec2 p=(gl_PointCoord-.5)*(vs+2.); float r=vs*.5; float aa=1.;
          float d; vec4 col;
          if(vsh<.5){ d=length(p); float inner=max(r-1.6,r*.67); float body=1.-smoothstep(inner-aa,inner,d); float edge=1.-smoothstep(r-aa,r,d);
            col=vec4(mix(vec3(.04,.05,.06),vc,body),edge); }
          else if(vsh<1.5){ d=length(p); float ring=1.-smoothstep(1.,1.+aa,abs(d-(r-2.2)));
            float halo=1.-smoothstep(1.8,1.8+aa,abs(d-(r-2.2)));
            col=vec4(mix(vec3(.04,.05,.06),vc,ring),max(ring,halo*.7)); }
          else { d=max(abs(p.x),abs(p.y)); float body=1.-smoothstep(r-2.2-aa,r-2.2,d); float edge=1.-smoothstep(r-1.-aa,r-1.,d);
            col=vec4(mix(vec3(.04,.05,.06),vc,body),edge); }
          if(col.a<.02) discard; gl_FragColor=col; }`,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    });
    const pts = new T.Points(new T.BufferGeometry(), mat);
    pts.renderOrder = 6;
    pts.frustumCulled = false;
    c.scene.add(pts);
    let rows = [],
      xyz = new Float32Array(0),
      scr = new Float32Array(0),
      scrFrame = -1;
    const sel = document.createElement('div');
    sel.className = 'gsel';
    sel.hidden = true;
    sel.innerHTML = '<i></i><i></i><i></i><i></i>';
    const name = document.createElement('b');
    name.className = 'gselname';
    name.hidden = true;
    c.hud.append(sel, name);
    function build(list) {
      rows = list.filter((r) => Number.isFinite(r.lon) && Number.isFinite(r.lat) && KIND[r.kind]);
      const n = rows.length,
        pos = new Float32Array(n * 3),
        col = new Float32Array(n * 3),
        size = new Float32Array(n),
        shape = new Float32Array(n);
      rows.forEach((r, i) => {
        const v = c.toVec(r.lon, r.lat, 1.0012),
          k = KIND[r.kind];
        pos.set(v, i * 3);
        col.set(k.slice(0, 3), i * 3);
        shape[i] = k[3];
        size[i] =
          r.kind === 'heat'
            ? Math.max(5, Math.min(13, 4 + Math.sqrt(+r.frp || 4) * 0.9))
            : r.kind === 'quake'
              ? Math.max(9, Math.min(26, 4 + (+r.mag || 2) * 4))
              : 9;
      });
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(pos, 3));
      g.setAttribute('color', new T.BufferAttribute(col, 3));
      g.setAttribute('size', new T.BufferAttribute(size, 1));
      g.setAttribute('shape', new T.BufferAttribute(shape, 1));
      pts.geometry.dispose();
      pts.geometry = g;
      xyz = pos;
      scr = new Float32Array(n * 2);
      scrFrame = -1;
    }
    // screen positions for picking, refreshed lazily once per drawn frame
    const m4 = new T.Matrix4();
    function project() {
      const f = c.frameNo();
      if (f === scrFrame) return;
      scrFrame = f;
      const { W, H } = c.view(),
        cp = c.camera.position;
      m4.multiplyMatrices(c.camera.projectionMatrix, c.camera.matrixWorldInverse);
      const e = m4.elements;
      for (let i = 0, n = rows.length; i < n; i++) {
        const x = xyz[i * 3],
          y = xyz[i * 3 + 1],
          z = xyz[i * 3 + 2];
        if (x * (cp.x - x) + y * (cp.y - y) + z * (cp.z - z) < 0) {
          scr[i * 2] = -1e5;
          continue;
        }
        const w = e[3] * x + e[7] * y + e[11] * z + e[15];
        scr[i * 2] = (((e[0] * x + e[4] * y + e[8] * z + e[12]) / w + 1) / 2) * W;
        scr[i * 2 + 1] = ((1 - (e[1] * x + e[5] * y + e[9] * z + e[13]) / w) / 2) * H;
      }
    }
    return {
      records: build,
      pick(x, y) {
        project();
        let best = 15 * 15,
          k = -1;
        for (let i = 0; i < rows.length; i++) {
          const d = (scr[i * 2] - x) ** 2 + (scr[i * 2 + 1] - y) ** 2;
          if (d < best || (d === best && rows[i].kind === 'quake')) {
            best = d;
            k = i;
          }
        }
        return k < 0 ? null : { id: rows[k].id, d: Math.sqrt(best) };
      },
      frame() {
        const v = c.view();
        mat.uniforms.pr.value = c.pixelRatio();
        mat.uniforms.zoom.value = Math.min(1.5, Math.max(0.85, Math.sqrt(0.9 / v.h)));
        return 0;
      },
      after() {
        const r = c.selected();
        const s = r && c.screenOf(r.lon, r.lat);
        if (!s) return;
        // the brackets always show; the name gives way to countdowns and satellite labels
        c.label(sel, s[0], s[1], { dx: -18, w: 36, h: 36, prio: 100 });
        c.label(name, s[0], s[1], { dx: 26, w: 22 + Math.min(240, 7.6 * (r.title || '').length), h: 30, prio: 25 });
        sel.style.setProperty('--c', r.color || '#fff');
        if (name.textContent !== r.title) name.textContent = r.title;
      },
      probe: () => ({ pins: rows.length }),
    };
  });
  // At city scale the planetary textures cannot resolve individual roads.
  // Project a bounded OpenFreeMap mosaic into the same sphere and camera as
  // the evidence. Keep the existing Earth visible until a replacement is ready.
  use('streets', (c) => {
    const T = c.THREE;
    const credit = document.createElement('a');
    credit.className = 'gcredit gblock';
    credit.href = 'https://www.openstreetmap.org/copyright';
    credit.rel = 'noopener noreferrer';
    credit.target = '_blank';
    credit.hidden = true;
    c.hud.append(credit);
    let active, pending, waitForView, lastKey = '', retryAt = 0;
    const project = (v) => [
      (v.lon + 180) / 360,
      (1 - Math.asinh(Math.tan(v.lat * D2R)) / Math.PI) / 2,
    ];
    function drop(layer) {
      if (!layer) return;
      c.scene.remove(layer.mesh);
      layer.mesh.geometry.dispose();
      layer.mesh.material.map.dispose();
      layer.mesh.material.dispose();
    }
    function fetchMap(v, x, y, side) {
      pending?.remove();
      const node = document.createElement('div');
      node.hidden = true;
      c.el.append(node);
      pending = node;
      const px = v.W < 600 ? 800 : 1440;
      const span = px / side;
      const left = x * span - px / 2, top = y * span - px / 2;
      VigiaStreets.draw(node, {
        left, top, width: px, height: px, span, globe: true,
        done(result) {
          if (pending !== node) return;
          pending = null;
          node.remove();
          if (result === 'failed') {
            retryAt = performance.now() + 60000;
            credit.removeAttribute('href');
            credit.hidden = false;
            credit.textContent = 'Local roads unavailable';
            c.request();
            return;
          }
          // Vertices follow inverse Web Mercator. A planar bitmap drifts off
          // its geographic anchors as soon as the user tilts the camera.
          const geom = new T.PlaneGeometry(1, 1, 48, 48);
          const {position, uv} = geom.attributes;
          for (let i=0; i<position.count; i++) {
            const lon = (x + (uv.getX(i) - .5) * side) * 360 - 180;
            const y0 = y + (.5 - uv.getY(i)) * side;
            const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * y0))) * R2D;
            position.setXYZ(i, ...c.toVec(lon, lat, 1.00012));
          }
          const texture = new T.CanvasTexture(node.firstElementChild);
          texture.generateMipmaps = false;
          texture.minFilter = T.LinearFilter;
          const material = new T.MeshBasicMaterial({map:texture, transparent:true, depthWrite:false});
          const mesh = new T.Mesh(geom,material);
          mesh.renderOrder = 1;
          drop(active);
          active = {mesh, x, y, side, at: performance.now(), partial: result === 'partial'};
          c.scene.add(mesh);
          c.request();
        },
      });
    }
    return {
      frame(now) {
        const v = c.view();
        if (v.h >= .12 || Math.abs(v.lat) > 80 || !window.VigiaStreets || location.protocol === 'file:') {
          if (lastKey || active || pending) {
            clearTimeout(waitForView);
            pending?.remove();
            pending = null;
            drop(active);
            active = null;
            lastKey = '';
            credit.hidden = true;
          }
          return 0;
        }
        const [x,y] = project(v);
        const side = Math.max(1.8, v.W / v.H * 1.45) * .536 * v.h / (Math.PI * 2 * Math.cos(v.lat * D2R));
        const key = [x.toFixed(5), y.toFixed(5), side.toFixed(5)].join('/');
        const outside = !active || Math.max(Math.abs(x-active.x), Math.abs(y-active.y)) > active.side * .13 ||
          side > active.side * 1.18 || side < active.side * .68;
        if ((key !== lastKey || (retryAt && now > retryAt))) {
          retryAt = 0;
          lastKey = key;
          clearTimeout(waitForView);
          if (outside) waitForView = setTimeout(() => {
            if (shown && !document.hidden && !drag && !flight) fetchMap(v, x, y, side);
            else {lastKey = ''; c.request();}
          }, 220);
        }
        if (!active) return 0;
        const fade = c.rm() ? 1 : Math.min(1,Math.max(0,(now-active.at)/420));
        active.mesh.material.opacity = fade * Math.min(1,(.12-v.h)/.035);
        credit.hidden = false;
        const text = (active.partial ? 'Partial · ' : '') + 'OpenFreeMap · © OpenStreetMap';
        if (credit.textContent !== text) {
          credit.href = 'https://www.openstreetmap.org/copyright';
          credit.textContent = text;
        }
        return fade < 1 ? 30 : 0;
      },
      probe: () => ({streets:active ? (active.partial ? 'partial' : 'ready') : pending ? 'pending' : 'off'}),
    };
  });

  window.VigiaGlobe = {
    use,
    mount,
    show,
    zoom,
    home,
    flyTo,
    setRecords,
    select,
    detail,
    probe,
    screenOf: (lon, lat) => screenOf(lon, lat),
    request: () => request(),
    math,
    debug,
  };
})();
