import { SoftBreast, BRAS, DEFAULTS } from './softbody.js';
import * as P from './physics.js';

const $ = (id) => document.getElementById(id);
const view = $('view'), stage = $('stage');
const g = view.getContext('2d');

const prm = { ...DEFAULTS, bandCm: 75, cupIndex: 4 };
prm.volumeMl = P.breastVolumeMl(prm.bandCm, prm.cupIndex);
let breasts = [];          // [vasen, oikea] SoftBreast
let sens = 1;
let liveAct = null, actT = 0;
const motion = { on: false, a: [0, 0, 0], gv: [0, 0, 0] };
const body = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0 }; // raahaus (m), vain fysiikkaan
let drag = null, kickT = -1;
const history = [];
const SPACING = 0.095; // rinnan keskikohta keskiviivasta (m)

// ---------- Mallin rakentaminen ----------
let buildTimer = 0;
function rebuild() {
  clearTimeout(buildTimer);
  $('busy').hidden = false;
  buildTimer = setTimeout(() => {
    breasts = [new SoftBreast(prm), new SoftBreast(prm)];
    history.length = 0;
    $('busy').hidden = true;
    scheduleCompare();
  }, 30);
}

// ---------- Vertailu nykyiseen malliin ----------
let cmpTimer = 0;
function scheduleCompare() { clearTimeout(cmpTimer); cmpTimer = setTimeout(compare, 250); }
function compare() {
  const actKey = liveAct || 'run';
  const act = P.ACTIVITIES[actKey];
  $('cmpNote').textContent = `Liike: ${act.label.toLowerCase()}${liveAct ? '' : ' (valitse liike nähdäksesi muut)'}. Koko ${prm.bandCm}${P.CUPS[prm.cupIndex]}, ${BRAS[prm.bra].label.toLowerCase()}.`;
  const sb = new SoftBreast(prm);
  const mn = [1, 1, 1], mx = [-1, -1, -1];
  for (let t = 0; t < 4.5; t += 1 / 60) {
    sb.step(P.activityAccel(act, t), 1 / 60, 10);
    if (t > 2) { const o = sb.apexOffset(); for (let d = 0; d < 3; d++) { mn[d] = Math.min(mn[d], o[d]); mx[d] = Math.max(mx[d], o[d]); } }
  }
  const s = [0, 1, 2].map((d) => ((mx[d] - mn[d]) * 100).toFixed(1));
  $('sbML').textContent = s[0]; $('sbV').textContent = s[1]; $('sbAP').textContent = s[2];
  const old = P.simulateActivity(P.makeParams({ bandCm: prm.bandCm, cupIndex: prm.cupIndex, support: prm.bra }), act);
  $('oldV').textContent = old.vertCm.toFixed(1); $('oldML').textContent = old.horCm.toFixed(1); $('oldAP').textContent = old.apCm.toFixed(1);
}

// ---------- Piirto ----------
function resize() {
  const r = stage.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  view.width = Math.round(r.width * dpr); view.height = Math.round(r.height * dpr);
}
new ResizeObserver(resize).observe(stage);

const LIGHT = norm([-0.45, 0.55, 0.75]);
function norm(v) { const l = Math.hypot(...v); return v.map((c) => c / l); }

function shadeColor(n, base) {
  const d = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
  const k = 0.42 + 0.58 * d;
  return `rgb(${Math.round(base[0] * k)},${Math.round(base[1] * k)},${Math.round(base[2] * k)})`;
}

function triNormal(P0, P1, P2) {
  const u = [P1[0] - P0[0], P1[1] - P0[1], P1[2] - P0[2]];
  const v = [P2[0] - P0[0], P2[1] - P0[1], P2[2] - P0[2]];
  return norm([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]);
}

const SKIN = [226, 178, 148];

function draw() {
  const W = view.width, H = view.height, dpr = window.devicePixelRatio || 1;
  g.setTransform(1, 0, 0, 1, 0, 0);
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#e9e4f2'); bg.addColorStop(1, '#cfc6df');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  if (!breasts.length) return;

  // Mittakaava: rintakehän leveys ~42 cm mahtuu leveyteen
  const s = Math.min(W / 0.46, H / 0.62);
  const cx = W / 2, cy = H * 0.46;
  const px = (x, y) => [cx + x * s, cy - y * s];

  // Vartalo (paikallaan)
  g.fillStyle = 'rgb(214,166,137)';
  g.beginPath();
  const [l0x, l0y] = px(-0.21, 0.2), [r0x] = px(0.21, 0.2);
  g.moveTo(l0x, l0y);
  g.quadraticCurveTo(cx, cy - 0.26 * s, r0x, l0y);
  g.lineTo(...px(0.17, -0.4)); g.lineTo(...px(-0.17, -0.4)); g.closePath(); g.fill();
  g.fillStyle = 'rgba(0,0,0,.06)';
  g.fillRect(cx - 0.004 * s, cy - 0.12 * s, 0.008 * s, 0.22 * s);

  // Rinnat: kolmiot syvyysjärjestyksessä
  const tris = [];
  breasts.forEach((b, bi) => {
    const ox = (bi === 0 ? -1 : 1) * SPACING;
    const X = b.x;
    const P3 = (i) => [X[i * 3] + ox, X[i * 3 + 1], X[i * 3 + 2]];
    for (const t of b.mesh.tris) {
      const A = P3(t[0]), B = P3(t[1]), C = P3(t[2]);
      let n = triNormal(A, B, C);
      if (n[2] < 0) n = n.map((c) => -c);
      tris.push({ A, B, C, n, z: (A[2] + B[2] + C[2]) / 3 });
    }
  });
  tris.sort((a, b) => a.z - b.z);
  for (const t of tris) {
    g.fillStyle = shadeColor(t.n, SKIN);
    g.strokeStyle = g.fillStyle;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(...px(t.A[0], t.A[1])); g.lineTo(...px(t.B[0], t.B[1])); g.lineTo(...px(t.C[0], t.C[1]));
    g.closePath(); g.fill(); g.stroke();
  }
  // Mittapiste (kärki)
  breasts.forEach((b, bi) => {
    const ox = (bi === 0 ? -1 : 1) * SPACING, k = b.mesh.apex * 3;
    g.fillStyle = '#b18cff';
    g.beginPath(); g.arc(...px(b.x[k] + ox, b.x[k + 1]), 4 * dpr, 0, 7); g.fill();
  });

  drawSide(W, H, dpr);
}

// Sivukuva oikeasta rinnasta + kärjen liikerata
function drawSide(W, H, dpr) {
  const b = breasts[1];
  const bw = 120 * dpr, bh = 120 * dpr, x0 = W - bw - 8 * dpr, y0 = 64 * dpr;
  g.fillStyle = 'rgba(21,20,26,.72)';
  g.beginPath(); g.roundRect(x0, y0, bw, bh, 12 * dpr); g.fill();
  g.font = `600 ${10 * dpr}px system-ui`; g.fillStyle = 'rgba(163,159,179,.95)'; g.textAlign = 'center';
  g.fillText('Sivulta', x0 + bw / 2, y0 + 13 * dpr);
  const s = bh / 0.24, ox = x0 + 18 * dpr, oy = y0 + bh * 0.52;
  const pz = (z, y) => [ox + z * s, oy - y * s];
  // rintakehä
  g.strokeStyle = 'rgba(214,166,137,.8)'; g.lineWidth = 3 * dpr;
  g.beginPath(); g.moveTo(ox, y0 + 20 * dpr); g.lineTo(ox, y0 + bh - 8 * dpr); g.stroke();
  // profiili: pinnan solmut, joiden x ≈ 0 (keskileikkaus)
  const pts = [];
  const X = b.x;
  for (let i = 0; i < b.n; i++) if (b.mesh.onSkin[i] && Math.abs(X[i * 3]) < b.mesh.axes[0] * 0.2) pts.push([X[i * 3 + 2], X[i * 3 + 1]]);
  pts.sort((p, q) => Math.atan2(p[1], p[0]) - Math.atan2(q[1], q[0]));
  g.fillStyle = 'rgb(226,178,148)';
  g.beginPath(); g.moveTo(...pz(0, pts.length ? pts[0][1] : 0));
  for (const p of pts) g.lineTo(...pz(p[0], p[1]));
  g.lineTo(...pz(0, pts.length ? pts[pts.length - 1][1] : 0)); g.closePath(); g.fill();
  // liikerata
  const k = b.mesh.apex * 3, eq = b.eq;
  g.strokeStyle = '#6fd3c4'; g.lineWidth = 2 * dpr; g.beginPath();
  const now = performance.now();
  history.filter((h) => h[0] > now - 1500).forEach((h, j) => {
    const p = pz(eq[k + 2] + h[3], eq[k + 1] + h[2]);
    if (j) g.lineTo(...p); else g.moveTo(...p);
  });
  g.stroke();
  g.fillStyle = '#b18cff'; g.beginPath(); g.arc(...pz(X[k + 2], X[k + 1]), 3.5 * dpr, 0, 7); g.fill();
}

// ---------- Silmukka ----------
let last = performance.now(), lastUi = 0;
function frame(now) {
  const dt = Math.min(1 / 30, (now - last) / 1000); last = now;
  if (breasts.length) {
    const acc = [0, 0, 0];
    if (liveAct) { actT += dt; const a = P.activityAccel(P.ACTIVITIES[liveAct], actT); acc[0] += a[0]; acc[1] += a[1]; acc[2] += a[2]; }
    if (motion.on) for (let d = 0; d < 3; d++) acc[d] += motion.a[d] * sens;
    if (kickT >= 0) { kickT += dt; if (kickT < 0.06) acc[1] += 30; else kickT = -1; }
    // raahaus: kriittisesti vaimennettu jousi osoittimen perässä (kuva ei liiku)
    const w = 22;
    const bax = w * w * (body.tx - body.x) - 2 * w * body.vx, bay = w * w * (body.ty - body.y) - 2 * w * body.vy;
    body.vx += bax * dt; body.vy += bay * dt; body.x += body.vx * dt; body.y += body.vy * dt;
    acc[0] += bax * sens; acc[1] += bay * sens;
    for (const b of breasts) b.step(acc, dt, 10);
    const o = breasts[1].apexOffset();
    history.push([now, o[1], o[1], o[2], o[0]]);
    while (history.length && now - history[0][0] > 3000) history.shift();
    if (now - lastUi > 120) {
      lastUi = now;
      const ids = ['mlCm', 'vCm', 'apCm'], col = [4, 2, 3];
      for (let d = 0; d < 3; d++) {
        let mn = 1, mx = -1;
        for (const h of history) { mn = Math.min(mn, h[col[d]]); mx = Math.max(mx, h[col[d]]); }
        $(ids[d]).textContent = (history.length ? (mx - mn) * 100 : 0).toFixed(1) + ' cm';
      }
    }
  }
  draw();
  requestAnimationFrame(frame);
}

// ---------- Syötteet ----------
function setAct(a) {
  liveAct = a; actT = 0;
  document.querySelectorAll('#liveActivity button').forEach((b) => b.classList.toggle('on', (b.dataset.act || null) === a));
  scheduleCompare();
}
$('liveActivity').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setAct(b.dataset.act || null); });
$('kickBtn').addEventListener('click', () => { kickT = 0; });
$('resetBtn').addEventListener('click', () => { breasts.forEach((b) => b.reset()); setAct(null); });

view.addEventListener('pointerdown', (ev) => { view.setPointerCapture(ev.pointerId); drag = { x: ev.clientX, y: ev.clientY }; });
view.addEventListener('pointermove', (ev) => {
  if (!drag) return;
  const r = view.getBoundingClientRect();
  const mPerPx = 0.46 / r.width; // sama mittakaava kuin piirrossa
  body.tx = (ev.clientX - drag.x) * mPerPx; body.ty = -(ev.clientY - drag.y) * mPerPx;
});
const endDrag = () => { drag = null; body.tx = 0; body.ty = 0; };
view.addEventListener('pointerup', endDrag); view.addEventListener('pointercancel', endDrag);

function onMotion(e) {
  let a;
  if (e.acceleration && e.acceleration.x !== null) a = [e.acceleration.x, e.acceleration.y, e.acceleration.z || 0];
  else if (e.accelerationIncludingGravity) {
    const r = e.accelerationIncludingGravity, raw = [r.x, r.y, r.z || 0];
    motion.gv = motion.gv.map((v, i) => v * 0.92 + raw[i] * 0.08);
    a = raw.map((v, i) => v - motion.gv[i]);
  } else return;
  motion.a = a;
}
$('motionBtn').addEventListener('click', async () => {
  if (motion.on) {
    window.removeEventListener('devicemotion', onMotion); motion.on = false; motion.a = [0, 0, 0];
    $('motionBtn').classList.remove('active'); $('motionLabel').textContent = 'Ravista'; return;
  }
  try {
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
      if ((await DeviceMotionEvent.requestPermission()) !== 'granted') { status('Liikeanturin lupa evättiin'); return; }
    }
  } catch (e) { status('Lupaa ei saatu: ' + e.message); return; }
  window.addEventListener('devicemotion', onMotion);
  motion.on = true; setAct(null);
  $('motionBtn').classList.add('active'); $('motionLabel').textContent = 'Lopeta';
});
function status(msg) { const el = $('status'); el.textContent = msg; el.hidden = false; setTimeout(() => { el.hidden = true; }, 3000); }

// ---------- Säätimet ----------
const fmt = {
  projection: (v) => (v < 0.7 ? 'matala' : v > 0.9 ? 'korkea' : 'keskitaso') + ` (${v.toFixed(2)})`,
  sag: (v) => (v < 0.2 ? 'vähäinen' : v < 0.5 ? 'kohtalainen' : 'selvä') + ` (${v.toFixed(2)})`,
  tissueKPa: (v) => `${v.toFixed(2)} kPa`,
  skinNpm: (v) => `${v.toFixed(0)} N/m`,
  ligament: (v) => (v === 0 ? 'ei mukana' : `${Math.round(v * 100)} %`),
  damping: (v) => `${v.toFixed(2)} /s`,
};
const valIds = { projection: 'projVal', sag: 'sagVal', tissueKPa: 'tissueVal', skinNpm: 'skinVal', ligament: 'ligVal', damping: 'dampVal' };
for (const key of Object.keys(fmt)) {
  const el = $(key);
  el.value = prm[key];
  $(valIds[key]).textContent = fmt[key](prm[key]);
  el.addEventListener('input', () => { $(valIds[key]).textContent = fmt[key](+el.value); });
  el.addEventListener('change', () => {
    prm[key] = +el.value;
    // Vaimennus ei vaadi lepomuodon uudelleenlaskentaa
    if (key === 'damping' && breasts.length) { breasts.forEach((b) => { b.prm.damping = prm.damping; }); scheduleCompare(); }
    else rebuild();
  });
}
$('sens').addEventListener('input', (e) => { sens = +e.target.value; $('sensVal').textContent = sens.toFixed(1) + '×'; });
$('sensVal').textContent = '1.0×';

const band = $('band'), cup = $('cup'), bra = $('bra');
for (let b = 60; b <= 110; b += 5) band.add(new Option(String(b), b));
P.CUPS.forEach((c, i) => cup.add(new Option(c, i)));
for (const [k, v] of Object.entries(BRAS)) bra.add(new Option(v.label, k));
band.value = prm.bandCm; cup.value = prm.cupIndex; bra.value = prm.bra;
const sizeChange = () => {
  prm.bandCm = +band.value; prm.cupIndex = +cup.value;
  prm.volumeMl = P.breastVolumeMl(prm.bandCm, prm.cupIndex);
  rebuild();
};
band.onchange = sizeChange; cup.onchange = sizeChange;
bra.onchange = () => { prm.bra = bra.value; rebuild(); };

rebuild();
requestAnimationFrame(frame);
window.__lab = { prm, get breasts() { return breasts; } };
