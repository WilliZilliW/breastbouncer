import * as P from './physics.js';
import { Renderer } from './render.js';
import { detectBreasts } from './detect.js';
import { makeDemoImage } from './demo.js';
import { SoftBreast, DEFAULTS as SOFT_DEFAULTS } from './softbody.js';

const $ = (id) => document.getElementById(id);
const MAX_SIDE = 1280;

const state = {
  source: null,             // canvas, josta tekstuuri tehdään
  breasts: [],              // [{cx, cy, rx, ry}] kuvan pikseleinä
  spacingCm: 19,
  bandCm: 75, cupIndex: 3, implantCc: 0, firmness: 0.5, support: 'none',
  sens: 1,
  params: null,
  phys: [P.createState(), P.createState()],
  liveActivity: null, actT: 0,
  motion: { enabled: false, ax: 0, ay: 0, az: 0, gx: 0, gy: 0, gz: 0, lastT: 0 },
  drag: null,               // ravistusraahaus
  body: { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0 }, // kehon siirtymä px
  edit: false, editDrag: null,
  history: [],
  anaActivity: 'run',
  model: 'classic',         // 'classic' = perusmalli, 'soft' = pehmeäkappalemalli
  soft: null,               // [SoftBreast, SoftBreast]
};

const glCanvas = $('gl'), overlay = $('overlay'), stage = $('stage');
let renderer;
try { renderer = new Renderer(glCanvas); }
catch (e) { showStatus('Selaimesi ei tue WebGL:ää: ' + e.message); throw e; }

// ---------- Apufunktiot ----------
function showStatus(msg, ms) {
  const el = $('status');
  el.textContent = msg; el.hidden = !msg;
  clearTimeout(showStatus.t);
  if (msg && ms) showStatus.t = setTimeout(() => { el.hidden = true; }, ms);
}
const pxPerCm = () => {
  const [a, b] = state.breasts;
  return Math.hypot(a.cx - b.cx, a.cy - b.cy) / state.spacingCm || 8;
};

function recomputeParams() {
  state.params = P.makeParams(state);
  const p = state.params;
  $('massInfo').textContent =
    `Arvioitu tilavuus ${Math.round(p.naturalMl)} ml` +
    (state.implantCc ? ` + implantti ${state.implantCc} ml = ${Math.round(p.volumeMl)} ml` : '') +
    ` / rinta, massa noin ${Math.round(p.mass * 1000)} g. Pystysuunnan ominaistaajuus ${p.freqHz.toFixed(1)} Hz. Hölskyvyys: ${p.slosh.level.toLowerCase()}.`;
  scheduleAnalysis();
  scheduleSoft();
}

// ---------- Pehmeäkappalemalli ----------
let softTimer = 0;
function softParams() {
  const k = 0.5 + state.firmness; // kiinteys 0.5 → oletusarvot
  return {
    volumeMl: state.params.volumeMl,
    bra: state.support,
    tissueKPa: SOFT_DEFAULTS.tissueKPa * k,
    skinNpm: SOFT_DEFAULTS.skinNpm * k,
  };
}
function scheduleSoft() {
  clearTimeout(softTimer);
  if (state.model !== 'soft') { state.soft = null; return; }
  showStatus('Lasketaan pehmeäkappalemallia…');
  softTimer = setTimeout(() => {
    const prm = softParams();
    state.soft = [new SoftBreast(prm), new SoftBreast(prm)];
    state.history = [];
    showStatus('', 0);
  }, 60);
}

// Kuvan vääristys pehmeäkappalemallista.
// Verkon ihosolmujen siirtymistä lasketaan sileä siirtymäkenttä (Gaussin
// painotettu keskiarvo), joka piirretään tiheällä ruudukolla. Näin kuvaan ei
// tule verkon kolmioiden taitteita, ja liike hiipuu pehmeästi reunan yli.
const GRID_RMAX = 1.35, GRID_SIGMA = 0.28;
let gridCache = null;

// Yksi yhteinen ruudukko molempien rintojen alueelle: siirtymäkentät summataan,
// joten rintojen reuna-alueet eivät mene päällekkäin.
function buildSoftGrid() {
  const W0 = state.source.width, H0 = state.source.height;
  const ells = state.breasts;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const e of ells) {
    x0 = Math.min(x0, e.cx - e.rx * GRID_RMAX); x1 = Math.max(x1, e.cx + e.rx * GRID_RMAX);
    y0 = Math.min(y0, e.cy - e.ry * GRID_RMAX); y1 = Math.max(y1, e.cy + e.ry * GRID_RMAX);
  }
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W0, x1); y1 = Math.min(H0, y1);
  const step = Math.max(3, Math.min(...ells.map((e) => Math.min(e.rx, e.ry))) / 11);
  const nx = Math.max(2, Math.ceil((x1 - x0) / step)), ny = Math.max(2, Math.ceil((y1 - y0) / step));
  const verts = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) verts.push([x0 + (x1 - x0) * i / nx, y0 + (y1 - y0) * j / ny]);
  const per = state.soft.map((sb, bi) => {
    const e = ells[bi], m = sb.mesh, E = sb.eq, [a, b] = m.axes;
    const nodes = [];
    for (let i = 0; i < sb.n; i++) if (m.onSkin[i]) nodes.push(i); // myös kiinnitetty reuna (siirtymä 0)
    const N = nodes.length;
    const active = [], weights = [];
    verts.forEach(([u, w], v) => {
      const gx = (u - e.cx) / e.rx, gy = -(w - e.cy) / e.ry;
      const r = Math.hypot(gx, gy);
      if (r >= GRID_RMAX) return;
      const t = Math.max(0, (r - 1) / (GRID_RMAX - 1));
      const fade = 1 - t * t * (3 - 2 * t);
      const ws = new Float32Array(N); let sum = 0;
      for (let q = 0; q < N; q++) {
        const k = nodes[q] * 3;
        const dx = gx - E[k] / a, dy = gy - E[k + 1] / b;
        ws[q] = Math.exp(-(dx * dx + dy * dy) / (2 * GRID_SIGMA * GRID_SIGMA)); sum += ws[q];
      }
      for (let q = 0; q < N; q++) ws[q] *= fade / sum;
      active.push(v); weights.push(ws);
    });
    return { nodes, active, weights, cx: e.cx, cy: e.cy };
  });
  const idx = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const p = j * (nx + 1) + i;
    idx.push(p, p + 1, p + nx + 2, p, p + nx + 2, p + nx + 1);
  }
  const key = JSON.stringify(ells) + state.source.width + state.soft[0].mesh.pos.length;
  return { verts, per, idx, key, mesh: state.soft[0].mesh };
}

function softVerts(m2px) {
  const key = JSON.stringify(state.breasts) + state.source.width + state.soft[0].mesh.pos.length;
  if (!gridCache || gridCache.mesh !== state.soft[0].mesh || gridCache.key !== key) gridCache = buildSoftGrid();
  const { verts, per, idx } = gridCache;
  const nV = verts.length;
  const px = new Float32Array(nV * 2);
  for (let v = 0; v < nV; v++) { px[v * 2] = verts[v][0]; px[v * 2 + 1] = verts[v][1]; }
  state.soft.forEach((sb, bi) => {
    const { nodes, active, weights, cx, cy } = per[bi];
    const E = sb.eq, X = sb.x, N = nodes.length;
    const nd = new Float32Array(N * 3);
    for (let q = 0; q < N; q++) {
      const k = nodes[q] * 3;
      nd[q * 3] = X[k] - E[k]; nd[q * 3 + 1] = X[k + 1] - E[k + 1]; nd[q * 3 + 2] = X[k + 2] - E[k + 2];
    }
    for (let a = 0; a < active.length; a++) {
      const v = active[a], ws = weights[a];
      let sx = 0, sy = 0, sz = 0;
      for (let q = 0; q < N; q++) { const w = ws[q]; sx += w * nd[q * 3]; sy += w * nd[q * 3 + 1]; sz += w * nd[q * 3 + 2]; }
      const persp = sz / 0.4; // kameran etäisyys ~40 cm
      px[v * 2] += sx * m2px + (verts[v][0] - cx) * persp;
      px[v * 2 + 1] += -sy * m2px + (verts[v][1] - cy) * persp;
    }
  });
  const out = new Float32Array(idx.length * 4);
  let o = 0;
  for (const v of idx) { out[o++] = px[v * 2]; out[o++] = px[v * 2 + 1]; out[o++] = verts[v][0]; out[o++] = verts[v][1]; }
  return out;
}

// ---------- Kuvan lataus ----------
function setSource(img) {
  const s = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  state.source = c;
  renderer.setImage(c);
  resizeOverlay();
  return s;
}

function loadDemo() {
  const d = makeDemoImage();
  setSource(d.canvas);
  state.breasts = d.breasts.map((b) => ({ ...b }));
  state.spacingCm = 19; $('spacing').value = 19;
  $('detectNote').textContent = 'Esimerkkikuva. Lataa oma kuvasi tai säädä kokoa alla.';
  resetPhys();
}

function defaultBreasts() {
  const W = state.source.width, H = state.source.height;
  const r = Math.min(W, H) * 0.11;
  return [
    { cx: W / 2 - r * 1.05, cy: H * 0.45, rx: r, ry: r },
    { cx: W / 2 + r * 1.05, cy: H * 0.45, rx: r, ry: r },
  ];
}

async function runDetection() {
  if (!state.source) return;
  try {
    const res = await detectBreasts(state.source, (m) => showStatus(m));
    state.breasts = res.breasts;
    const dist = Math.hypot(res.breasts[0].cx - res.breasts[1].cx, res.breasts[0].cy - res.breasts[1].cy);
    state.spacingCm = Math.round((dist / res.pxPerCm) * 2) / 2;
    $('spacing').value = state.spacingCm;
    state.cupIndex = res.cupGuess; $('cup').value = res.cupGuess;
    $('detectNote').textContent =
      `Tunnistettu: kuppikoko noin ${P.CUPS[res.cupGuess]}` +
      (res.refined ? ', alareuna tarkennettu varjosta' : '') +
      '. Tarkista koko ja säädä tarvittaessa ellipsejä "Muokkaa"-tilassa.';
    showStatus('Tunnistus valmis', 1800);
    recomputeParams();
  } catch (e) {
    console.warn(e);
    $('detectNote').textContent = 'Automaattinen tunnistus ei onnistunut (' + e.message + '). Siirrä ellipsit rintojen kohdalle käsin.';
    showStatus('Tunnistus epäonnistui. Säädä käsin.', 3000);
    setEdit(true);
  }
  resetPhys();
}

function onPickImage(ev) {
  const f = ev.target.files && ev.target.files[0];
  if (!f) return;
  const url = URL.createObjectURL(f);
  const img = new Image();
  img.onload = async () => {
    setSource(img);
    URL.revokeObjectURL(url);
    state.breasts = defaultBreasts();
    await runDetection();
  };
  img.onerror = () => showStatus('Kuvaa ei voitu avata', 3000);
  img.src = url;
  ev.target.value = '';
  openTab(null); // näytä kuva koko ruudulla
}
$('file').addEventListener('change', onPickImage);
$('camera').addEventListener('change', onPickImage);
$('detectBtn').addEventListener('click', runDetection);
$('demoBtn').addEventListener('click', loadDemo);

// ---------- Overlay ja käsisäätö ----------
// Sovittaa kuvan kuva-alueeseen (contain) ja asettaa overlayn samaan kohtaan.
function resizeOverlay() {
  if (!state.source) return;
  const r = stage.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const dpr = window.devicePixelRatio || 1;
  const s = Math.min(r.width / state.source.width, r.height / state.source.height);
  const w = state.source.width * s, h = state.source.height * s;
  for (const c of [glCanvas, overlay]) {
    Object.assign(c.style, {
      width: w + 'px', height: h + 'px',
      left: (r.width - w) / 2 + 'px', top: (r.height - h) / 2 + 'px',
    });
  }
  overlay.width = Math.round(w * dpr);
  overlay.height = Math.round(h * dpr);
}
new ResizeObserver(() => resizeOverlay()).observe(stage);

const imgScale = () => overlay.width / state.source.width; // kuva-px → overlay-px

function drawOverlay(disp) {
  const g = overlay.getContext('2d');
  g.clearRect(0, 0, overlay.width, overlay.height);
  if (!state.edit) return;
  const s = imgScale(), dpr = window.devicePixelRatio || 1;
  g.save(); g.scale(s, s);
  state.breasts.forEach((b) => {
    g.lineWidth = 2 * dpr / s;
    g.strokeStyle = 'rgba(111,211,196,0.95)';
    g.setLineDash([8 * dpr / s, 6 * dpr / s]);
    g.beginPath(); g.ellipse(b.cx, b.cy, b.rx, b.ry, 0, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]);
    for (const h of handles(b)) {
      g.fillStyle = h.kind === 'move' ? 'rgba(177,140,255,0.95)' : 'rgba(111,211,196,0.95)';
      g.beginPath(); g.arc(h.x, h.y, 11 * dpr / s, 0, Math.PI * 2); g.fill();
    }
  });
  g.restore();
}

function handles(b) {
  return [
    { kind: 'move', x: b.cx, y: b.cy },
    { kind: 'rx', x: b.cx + b.rx, y: b.cy },
    { kind: 'ry', x: b.cx, y: b.cy + b.ry },
  ];
}

function eventToImg(ev) {
  const r = overlay.getBoundingClientRect();
  return {
    x: (ev.clientX - r.left) / r.width * state.source.width,
    y: (ev.clientY - r.top) / r.height * state.source.height,
  };
}

function setEdit(on) {
  state.edit = on;
  stage.classList.toggle('edit', on);
  $('editDone').hidden = !on;
  if (on) {
    resetPhys(); setLiveActivity(null); openTab(null);
    showStatus('Vedä ellipsiä siirtääksesi ja reunapisteistä muuttaaksesi kokoa', 3500);
  }
}
$('editBtn').addEventListener('click', () => setEdit(true));
$('editDone').addEventListener('click', () => setEdit(false));

overlay.addEventListener('pointerdown', (ev) => {
  overlay.setPointerCapture(ev.pointerId);
  const p = eventToImg(ev);
  if (state.edit) {
    const tol = 30 / (overlay.getBoundingClientRect().width / state.source.width);
    let best = null, bd = tol;
    state.breasts.forEach((b, i) => handles(b).forEach((h) => {
      const d = Math.hypot(h.x - p.x, h.y - p.y);
      if (d < bd) { bd = d; best = { i, kind: h.kind }; }
    }));
    if (!best) { // klikkaus ellipsin sisällä → siirto
      state.breasts.forEach((b, i) => {
        if (((p.x - b.cx) / b.rx) ** 2 + ((p.y - b.cy) / b.ry) ** 2 < 1) best = { i, kind: 'move' };
      });
    }
    if (best) {
      const b = state.breasts[best.i];
      state.editDrag = { ...best, start: p, orig: state.breasts.map((x) => ({ ...x })), ox: p.x - b.cx, oy: p.y - b.cy };
    }
  } else {
    state.drag = { start: p, id: ev.pointerId };
  }
});

overlay.addEventListener('pointermove', (ev) => {
  const p = eventToImg(ev);
  if (state.editDrag) {
    const d = state.editDrag, b = state.breasts[d.i], o = state.breasts[1 - d.i];
    const symm = $('symm').checked; // koskee vain kokoa
    if (d.kind === 'move') {
      b.cx = p.x - d.ox; b.cy = p.y - d.oy;
    } else if (d.kind === 'rx') {
      b.rx = Math.max(8, Math.abs(p.x - b.cx));
      if (symm) o.rx = b.rx;
    } else {
      b.ry = Math.max(8, Math.abs(p.y - b.cy));
      if (symm) o.ry = b.ry;
    }
  } else if (state.drag) {
    state.body.tx = p.x - state.drag.start.x;
    state.body.ty = p.y - state.drag.start.y;
  }
});
const endPointer = () => {
  state.editDrag = null;
  if (state.drag) { state.drag = null; state.body.tx = 0; state.body.ty = 0; }
};
overlay.addEventListener('pointerup', endPointer);
overlay.addEventListener('pointercancel', endPointer);

// ---------- Liiketunnistin ----------
function onMotion(e) {
  const m = state.motion;
  let ax, ay, az;
  if (e.acceleration && e.acceleration.x !== null) {
    ax = e.acceleration.x; ay = e.acceleration.y; az = e.acceleration.z || 0;
  } else if (e.accelerationIncludingGravity) {
    const a = e.accelerationIncludingGravity;
    // painovoiman alipäästö
    m.gx = m.gx * 0.92 + a.x * 0.08; m.gy = m.gy * 0.92 + a.y * 0.08; m.gz = m.gz * 0.92 + (a.z || 0) * 0.08;
    ax = a.x - m.gx; ay = a.y - m.gy; az = (a.z || 0) - m.gz;
  } else return;
  // Puhelimen z-akseli osoittaa näytöstä katsojaa kohti = kuvan henkilön "eteen".
  m.az = az;
  // Näytön kierto huomioon
  const ang = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
  const r = (ang * Math.PI) / 180;
  const c = Math.cos(r), s = Math.sin(r);
  m.ax = ax * c + ay * s;
  m.ay = -ax * s + ay * c;
  m.lastT = performance.now();
}

$('motionBtn').addEventListener('click', async () => {
  const btn = $('motionBtn');
  if (state.motion.enabled) {
    window.removeEventListener('devicemotion', onMotion);
    state.motion.enabled = false; state.motion.ax = state.motion.ay = state.motion.az = 0;
    btn.classList.remove('active'); $('motionLabel').textContent = 'Ravista puhelinta';
    releaseWakeLock();
    return;
  }
  if (!('DeviceMotionEvent' in window)) { showStatus('Laitteessa ei ole liiketunnistinta', 3000); return; }
  if (!window.isSecureContext) { showStatus('Liiketunnistin vaatii HTTPS-yhteyden', 4000); return; }
  try {
    if (typeof DeviceMotionEvent.requestPermission === 'function') {
      const r = await DeviceMotionEvent.requestPermission();
      if (r !== 'granted') { showStatus('Lupa evättiin. iPhonessa salli liike- ja suuntatiedot sivuston asetuksista (aA-valikko) ja lataa sivu uudelleen.', 6000); return; }
    }
  } catch (e) { showStatus('Lupaa ei saatu: ' + e.message, 3000); return; }
  window.addEventListener('devicemotion', onMotion);
  state.motion.enabled = true;
  setLiveActivity(null);
  btn.classList.add('active'); $('motionLabel').textContent = 'Ravistus päällä: lopeta';
  openTab(null);
  requestWakeLock();
  showStatus('Pidä puhelinta pystyssä ja ravista ylös ja alas', 2500);
  setTimeout(() => {
    if (state.motion.enabled && !state.motion.lastT) showStatus('Liikedataa ei tule. Laitteessa ei ehkä ole kiihtyvyysanturia.', 4000);
  }, 1500);
});

// ---------- Simuloitu aktiviteetti ----------
function setLiveActivity(act) {
  state.liveActivity = act; state.actT = 0;
  document.querySelectorAll('#liveActivity button').forEach((b) => b.classList.toggle('on', (b.dataset.act || null) === act));
}
$('liveActivity').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  setLiveActivity(b.dataset.act || null);
});

function resetPhys() {
  state.phys = [P.createState(), P.createState()];
  state.history = [];
  Object.assign(state.body, { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0 });
}

// ---------- Pääsilmukka ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const ppc = pxPerCm();
  const m2px = ppc * 100;
  const p = state.params;
  const sub = 1 / 1000;
  const n = Math.max(1, Math.round(dt / sub));
  const h = dt / n;
  const body = state.body;

  const accSum = [0, 0, 0];
  for (let k = 0; k < n; k++) {
    // fysiikan koordinaatit: [sivu (oikealle +), pysty (ylös +), eteen-taakse (eteen +)], m/s²
    let acc = [0, 0, 0];
    if (state.liveActivity) {
      state.actT += h;
      acc = P.activityAccel(P.ACTIVITIES[state.liveActivity], state.actT);
    } else if (state.motion.enabled) {
      const m = state.motion;
      acc = [m.ax * state.sens, m.ay * state.sens, m.az * state.sens];
    }
    // Raahaus: kriittisesti vaimennettu jousi seuraa osoitinta
    const w = 22;
    const bax = w * w * (body.tx - body.x) - 2 * w * body.vx;
    const bay = w * w * (body.ty - body.y) - 2 * w * body.vy;
    body.vx += bax * h; body.vy += bay * h;
    body.x += body.vx * h; body.y += body.vy * h;
    acc[0] += (bax / m2px) * state.sens;
    acc[1] += (-bay / m2px) * state.sens;
    accSum[0] += acc[0] / n; accSum[1] += acc[1] / n; accSum[2] += acc[2] / n;
    if (!state.edit && !state.soft) for (const s of state.phys) P.step(s, p, acc, h);
  }
  if (state.soft) {
    if (!state.edit) for (const sb of state.soft) sb.step(accSum, dt, 10);
    renderer.drawMesh(state.breasts, softVerts(m2px));
    drawOverlay();
    updateLive(now);
    requestAnimationFrame(frame);
    return;
  }

  // Eteen-taakse näkyy perspektiivinä: kameran etäisyys ~40 cm (puhelin kädessä)
  const disp = state.phys.map((s) => ({
    x: s.p[0] * m2px, y: -s.p[1] * m2px, z: s.p[2] / 0.4,
    q: [s.q[0] * m2px, -s.q[1] * m2px, s.q[2] / 0.4],
  }));
  // Kuva pysyy paikallaan: vain rinnat liikkuvat vartaloon nähden.
  renderer.draw(state.breasts, disp, { x: 0, y: 0 });
  drawOverlay(disp);
  updateLive(now);
  requestAnimationFrame(frame);
}

let lastUi = 0;
const AX_IDS = ['mlCm', 'vCm', 'apCm'];
function updateLive(now) {
  const o = state.soft ? state.soft[0].apexOffset() : state.phys[0].p;
  state.history.push([now, o[0] * 100, o[1] * 100, o[2] * 100]);
  while (state.history.length && now - state.history[0][0] > 3000) state.history.shift();
  if (now - lastUi < 100) return;
  lastUi = now;
  for (let a = 0; a < 3; a++) {
    let mn = Infinity, mx = -Infinity;
    for (const h of state.history) { mn = Math.min(mn, h[a + 1]); mx = Math.max(mx, h[a + 1]); }
    const pp = isFinite(mx) ? mx - mn : 0;
    const el = $(AX_IDS[a]);
    el.textContent = pp.toFixed(1) + ' cm';
    el.style.color = a === 1 && pp >= 0.3 ? `var(--${P.rateDisplacement(pp).level})` : '';
  }
  drawTrace();
}

// Liikerata viimeisen 1,5 s ajalta: edestä (sivu–pysty) ja sivulta (eteen-taakse–pysty).
// Rinnat piirtävät tyypillisesti kahdeksikon muotoista rataa.
function drawTrace() {
  const c = $('trace');
  const dpr = window.devicePixelRatio || 1;
  const W = c.clientWidth, H = c.clientHeight;
  if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const hist = state.history.filter((h) => h[0] > performance.now() - 1500);
  const half = W / 2, cy = H / 2 + 6;
  let maxR = 2; // cm, automaattinen mittakaava (vähintään ±2 cm)
  for (const h of hist) maxR = Math.max(maxR, Math.abs(h[1]), Math.abs(h[2]), Math.abs(h[3]));
  const sc = (Math.min(half, H) / 2 - 8) / maxR;
  g.font = '600 10px system-ui'; g.textAlign = 'center';
  [['Edestä', 1], ['Sivulta', 3]].forEach(([label, ax], i) => {
    const cx = half * i + half / 2;
    g.fillStyle = 'rgba(163,159,179,.9)'; g.fillText(label, cx, 11);
    g.strokeStyle = 'rgba(255,255,255,.15)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(cx - half / 2 + 6, cy); g.lineTo(cx + half / 2 - 6, cy);
    g.moveTo(cx, 16); g.lineTo(cx, H - 4); g.stroke();
    g.strokeStyle = '#6fd3c4'; g.lineWidth = 2; g.lineJoin = 'round';
    g.beginPath();
    hist.forEach((h, j) => {
      const x = cx + h[ax] * sc, y = cy - h[2] * sc;
      if (j) g.lineTo(x, y); else g.moveTo(x, y);
    });
    g.stroke();
    const l = hist[hist.length - 1];
    if (l) { g.fillStyle = '#b18cff'; g.beginPath(); g.arc(cx + l[ax] * sc, cy - l[2] * sc, 3.5, 0, 7); g.fill(); }
  });
  g.fillStyle = 'rgba(163,159,179,.8)'; g.textAlign = 'right';
  g.fillText(`±${maxR.toFixed(0)} cm`, W - 4, H - 4);
}

// ---------- Analyysi ----------
let anaTimer = 0;
function scheduleAnalysis() { clearTimeout(anaTimer); anaTimer = setTimeout(runAnalysis, 120); }

const pill = (cm) => { const r = P.rateDisplacement(cm); return `<span class="pill ${r.level}">${r.text}</span>`; };

function runAnalysis() {
  const act = P.ACTIVITIES[state.anaActivity];
  // Liivien tuki
  const rows = [];
  let rec = null;
  for (const [key, sup] of Object.entries(P.SUPPORTS)) {
    const res = P.simulateActivity(P.makeParams({ ...state, support: key }), act);
    rows.push(`<tr class="${key === state.support ? 'current' : ''}"><td>${sup.label}</td><td>${res.vertCm.toFixed(1)}</td><td>${res.horCm.toFixed(1)}</td><td>${res.apCm.toFixed(1)}</td><td>${pill(res.vertCm)}</td></tr>`);
    if (!rec && key !== 'none' && res.vertCm < P.REC_LIMIT_CM) rec = sup.label;
  }
  $('supportTable').querySelector('tbody').innerHTML = rows.join('');
  $('anaModelNote').hidden = state.model !== 'soft';
  $('supportRec').textContent = rec
    ? `Suositus lajiin ${act.label.toLowerCase()}: ${rec.toLowerCase()} riittää pitämään pystyliikkeen alle ${P.REC_LIMIT_CM} cm:n.`
    : `Lajissa ${act.label.toLowerCase()} liike jää yli ${P.REC_LIMIT_CM} cm:n kaikilla tuilla. Valitse korkean tuen urheiluliivit, mieluiten kapselimalli, jossa jokaiselle rinnalle on oma kuppi.`;

  // Implantit
  const supLabel = P.SUPPORTS[state.support].label.toLowerCase();
  const sizes = [0, 100, 200, 300, 400, 500, 600];
  if (!sizes.includes(state.implantCc)) sizes.push(state.implantCc);
  sizes.sort((a, b) => a - b);
  const base = P.simulateActivity(P.makeParams({ ...state, implantCc: 0 }), act).vertCm;
  let limit = null;
  const irows = sizes.map((cc) => {
    const pr = P.makeParams({ ...state, implantCc: cc });
    const withSup = P.simulateActivity(pr, act).vertCm;
    const none = P.simulateActivity(P.makeParams({ ...state, implantCc: cc, support: 'none' }), act).vertCm;
    if (limit === null && cc > 0 && withSup > base * 1.5) limit = cc;
    return `<tr class="${cc === state.implantCc ? 'current' : ''}"><td>+${cc} ml</td><td>${Math.round(pr.volumeMl)} ml</td><td>${withSup.toFixed(1)} cm ${pill(withSup)}</td><td>${none.toFixed(1)} cm</td></tr>`;
  });
  $('implantTable').querySelector('tbody').innerHTML = irows.join('');
  $('implantRec').textContent = limit
    ? `Tuella "${supLabel}" liike kasvaa yli 50 % nykyisestä noin ${limit} ml:n implantista alkaen. Suuri massa kuormittaa myös tukikudoksia ja voi lisätä roikkumista ajan myötä.`
    : `Tuella "${supLabel}" mikään vertailluista implanttikoista ei kasvata liikettä yli 50 % nykyisestä.`;
}
$('anaActivity').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  state.anaActivity = b.dataset.act;
  document.querySelectorAll('#anaActivity button').forEach((x) => x.classList.toggle('on', x === b));
  runAnalysis();
});

// ---------- Lomake ----------
function initForm() {
  const band = $('band');
  for (let b = 60; b <= 110; b += 5) band.add(new Option(String(b), b));
  band.value = state.bandCm;
  const cup = $('cup');
  P.CUPS.forEach((c, i) => cup.add(new Option(c, i)));
  cup.value = state.cupIndex;
  const sup = $('support');
  for (const [k, v] of Object.entries(P.SUPPORTS)) sup.add(new Option(v.label, k));
  sup.value = state.support;

  const firmText = (v) => (v < 0.3 ? 'pehmeä' : v > 0.7 ? 'kiinteä' : 'keskitaso');
  band.onchange = () => { state.bandCm = +band.value; recomputeParams(); };
  cup.onchange = () => { state.cupIndex = +cup.value; recomputeParams(); };
  sup.onchange = () => { state.support = sup.value; recomputeParams(); };
  $('model').onchange = (e) => { state.model = e.target.value; state.history = []; scheduleSoft(); runAnalysis(); };
  $('implant').oninput = (e) => { state.implantCc = +e.target.value; $('implantVal').textContent = state.implantCc + ' ml'; recomputeParams(); };
  $('firm').oninput = (e) => { state.firmness = +e.target.value; $('firmVal').textContent = firmText(state.firmness); recomputeParams(); };
  $('sens').oninput = (e) => { state.sens = +e.target.value; $('sensVal').textContent = state.sens.toFixed(1) + '×'; };
  $('spacing').onchange = (e) => { state.spacingCm = Math.min(35, Math.max(10, +e.target.value || 19)); };

}

// ---------- Välilehdet (alapaneeli) ----------
let currentTab = null;
function openTab(name) {
  if (name === currentTab) name = null; // toinen napautus sulkee
  currentTab = name;
  $('sheet').hidden = !name;
  stage.classList.toggle('sheet-open', !!name);
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  document.querySelectorAll('#sheet [data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== name; });
  if (name) $('sheet').scrollTop = 0;
  if (name === 'analysis') runAnalysis();
}
$('tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  openTab(b.dataset.tab);
});

// ---------- Näytön pito päällä ravistettaessa ----------
let wakeLock = null;
async function requestWakeLock() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* ei tuettu */ }
}
function releaseWakeLock() { wakeLock?.release?.(); wakeLock = null; }
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.motion.enabled) requestWakeLock();
});

// ---------- Asennettava sovellus (PWA) ----------
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
}
if (window.matchMedia('(display-mode: standalone)').matches || navigator.standalone) {
  $('installTip').hidden = true;
}

initForm();
loadDemo();
if (!localStorage.getItem('bb-seen')) { openTab('image'); localStorage.setItem('bb-seen', '1'); }
recomputeParams();
requestAnimationFrame(frame);

// testausta varten
window.__app = { state, P };
