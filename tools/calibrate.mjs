// Sovittaa src/physics.js:n vakiot julkaistuihin tavoitearvoihin.
// Ajo: node tools/calibrate.mjs  → tulostaa sovitetut arvot ja vertailutaulukon.
import * as P from '../src/physics.js';

// Tavoitteet (cm, huipusta huippuun, ilman liivejä). Ks. lähteet physics.js:ssä.
const D = { bandCm: 75, cupIndex: 4 };      // 75D ≈ 34D
const A = { bandCm: 70, cupIndex: 1 };      // 70A ≈ 32A
const F = { bandCm: 70, cupIndex: 6 };      // 70F ≈ 32F
const T = [
  // [koko, aktiviteetti, akseli(0 sivu,1 pysty,2 e-t), tavoite cm, paino]
  [D, 'run', 1, 7.5, 3], [D, 'run', 0, 4.5, 2], [D, 'run', 2, 3.5, 1.5],
  [D, 'walk', 1, 2.0, 2], [D, 'walk', 0, 1.2, 1], [D, 'walk', 2, 1.0, 1],
  [D, 'jump', 1, 10.0, 1.5], [D, 'jump', 0, 2.0, 1], [D, 'jump', 2, 3.5, 0.5],
];
const RATIOS = [['run', 1.7, 2], ['walk', 1.3, 1.5]]; // F/A pystyliike
// F/A sivu- ja eteen-taakse-liikkeelle: sama suunta, maltillinen kasvu
const RATIOS_OTHER = [['run', 0, 1.6], ['run', 2, 1.6], ['jump', 0, 1.6], ['walk', 0, 1.3]];

const sim = (size, act, extra = {}) => P.simulateActivity(P.makeParams({ ...size, support: 'none', ...extra }), P.ACTIVITIES[act], 6);
const ax = (r, a) => [r.horCm, r.vertCm, r.apCm][a];

// Parametrivektori (log-avaruudessa)
const keys = [
  ['k0', () => P.CAL.k0, (v) => (P.CAL.k0 = v), 20, 600],
  ['kExp', () => P.CAL.kExp, (v) => (P.CAL.kExp = v), 0.0, 1.0],
  ['axisK0', () => P.CAL.axisK[0], (v) => (P.CAL.axisK[0] = v), 0.2, 8],
  ['axisK2', () => P.CAL.axisK[2], (v) => (P.CAL.axisK[2] = v), 0.2, 8],
  ['xs', () => P.CAL.xs, (v) => (P.CAL.xs = v), 0.005, 0.1],
  ['zeta', () => P.SUPPORTS.none.zeta, (v) => (P.SUPPORTS.none.zeta = v), 0.1, 0.35],
  ['walkV', () => P.ACTIVITIES.walk.a[1], (v) => (P.ACTIVITIES.walk.a[1] = v), 1.5, 4],
  ['jumpV', () => P.ACTIVITIES.jump.a[1], (v) => (P.ACTIVITIES.jump.a[1] = v), 10, 22],
  ['walkML', () => P.ACTIVITIES.walk.a[0], (v) => (P.ACTIVITIES.walk.a[0] = v), 0.3, 2],
  ['walkAP', () => P.ACTIVITIES.walk.a[2], (v) => (P.ACTIVITIES.walk.a[2] = v), 0.5, 3],
  ['runML', () => P.ACTIVITIES.run.a[0], (v) => (P.ACTIVITIES.run.a[0] = v), 1, 5],
  ['runAP', () => P.ACTIVITIES.run.a[2], (v) => (P.ACTIVITIES.run.a[2] = v), 2, 7],
  ['jumpML', () => P.ACTIVITIES.jump.a[0], (v) => (P.ACTIVITIES.jump.a[0] = v), 0.2, 2],
  ['jumpAP', () => P.ACTIVITIES.jump.a[2], (v) => (P.ACTIVITIES.jump.a[2] = v), 1, 6],
];
const setX = (x) => keys.forEach(([, , set, lo, hi], i) => set(Math.min(hi, Math.max(lo, Math.exp(x[i])))));
const getX = () => keys.map(([, get]) => Math.log(get()));

function loss(x) {
  setX(x);
  let L = 0;
  const cache = {};
  for (const [size, act, a, target, w] of T) {
    const key = act + size.cupIndex;
    cache[key] ||= sim(size, act);
    L += w * Math.log(ax(cache[key], a) / target) ** 2;
  }
  for (const [act, target, w] of RATIOS) {
    L += w * Math.log(sim(F, act).vertCm / sim(A, act).vertCm / target) ** 2;
  }
  for (const [act, a, target] of RATIOS_OTHER) {
    L += 0.7 * Math.log(ax(sim(F, act), a) / ax(sim(A, act), a) / target) ** 2;
  }
  return L;
}

function nelderMead(f, x0, iters = 600, step = 0.3) {
  const n = x0.length;
  let pts = [x0, ...x0.map((_, i) => x0.map((v, j) => v + (i === j ? step : 0)))].map((p) => [p, f(p)]);
  for (let it = 0; it < iters; it++) {
    pts.sort((a, b) => a[1] - b[1]);
    const c = Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += pts[i][0][j] / n;
    const worst = pts[n];
    const lerp = (t) => c.map((v, j) => v + t * (worst[0][j] - v));
    const r = lerp(-1), fr = f(r);
    if (fr < pts[0][1]) { const e = lerp(-2), fe = f(e); pts[n] = fe < fr ? [e, fe] : [r, fr]; }
    else if (fr < pts[n - 1][1]) pts[n] = [r, fr];
    else {
      const k = lerp(0.5), fk = f(k);
      if (fk < worst[1]) pts[n] = [k, fk];
      else pts = pts.map((p, i) => (i === 0 ? p : ((q) => [q, f(q)])(p[0].map((v, j) => pts[0][0][j] + 0.5 * (v - pts[0][0][j])))));
    }
  }
  pts.sort((a, b) => a[1] - b[1]);
  return pts[0];
}

let best = nelderMead(loss, getX());
best = nelderMead(loss, best[0], 400, 0.1);
setX(best[0]);
console.log('loss', best[1].toFixed(4));

// Vaihe 2: tukitasot. Tavoitteena vähennys juoksussa D-kupilla [sivu, pysty, e-t].
const RED = { light: [0.2, 0.2, 0.2], medium: [0.35, 0.35, 0.3], high: [0.63, 0.65, 0.55] };
const base = sim(D, 'run');
for (const [lvl, red] of Object.entries(RED)) {
  const sup = P.SUPPORTS[lvl];
  const prev = P.SUPPORTS[{ light: 'none', medium: 'light', high: 'medium' }[lvl]];
  for (let pass = 0; pass < 4; pass++) {
    for (let a = 0; a < 3; a++) {
      let lo = Math.max(1, prev.stiff[a]), hi = 60;
      for (let i = 0; i < 30; i++) {
        const mid = Math.sqrt(lo * hi);
        sup.stiff[a] = mid;
        const r = 1 - ax(sim(D, 'run', { support: lvl }), a) / ax(base, a);
        if (r < red[a]) lo = mid; else hi = mid;
      }
      sup.stiff[a] = Math.sqrt(lo * hi);
    }
  }
}

const r3 = (v) => Math.round(v * 1000) / 1000;
console.log('\nCAL =', JSON.stringify({ k0: r3(P.CAL.k0), kExp: r3(P.CAL.kExp), axisK: P.CAL.axisK.map(r3), xs: r3(P.CAL.xs) }));
for (const [k, s] of Object.entries(P.SUPPORTS)) console.log(k, JSON.stringify({ stiff: s.stiff.map(r3), zeta: r3(s.zeta), xsF: s.xsF }));
for (const [k, a] of Object.entries(P.ACTIVITIES)) console.log(k, JSON.stringify(a.a.map(r3)));

console.log('\nTarkistus (cm: sivu / pysty / eteen-taakse):');
for (const [name, size] of [['70A', A], ['75D', D], ['70F', F]]) {
  for (const act of ['walk', 'run', 'jump']) {
    const row = Object.keys(P.SUPPORTS).map((lvl) => {
      const r = sim(size, act, { support: lvl });
      return `${lvl}: ${r.horCm.toFixed(1)}/${r.vertCm.toFixed(1)}/${r.apCm.toFixed(1)}`;
    });
    console.log(name, act.padEnd(4), row.join('  '));
  }
}
