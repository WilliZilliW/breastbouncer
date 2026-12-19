// Yksinkertaistettu rinnan liikemalli: epälineaarinen jousi-vaimennin (2D)
// kehon koordinaatistossa. Yksiköt: metrit, sekunnit, kilogrammat.
//
// x'' = -(k/m)·(1 + (|x|/xs)²)·x - (c/m)·x' - a_body
//
// HUOM: arvot on viritetty karkeasti vastaamaan julkaistujen juoksututkimusten
// suuruusluokkia (tukemattomana muutama senttimetri, urheiluliivit -50…-75 %).
// Malli ei ole lääketieteellinen mittalaite.

export const CUPS = ['AA', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

export const SUPPORTS = {
  none:   { label: 'Ei liivejä',            stiff: 1.0,  zeta: 0.12, xs: 0.022 },
  light:  { label: 'Kevyt (topliivi/bralette)', stiff: 2.8,  zeta: 0.22, xs: 0.022 },
  medium: { label: 'Keskitaso (kaarituki)', stiff: 4.5,  zeta: 0.32, xs: 0.016 },
  high:   { label: 'Urheiluliivit, korkea tuki', stiff: 10.0, zeta: 0.50, xs: 0.010 },
};

export const ACTIVITIES = {
  walk: { label: 'Kävely',      f: 1.9, av: 2.5,  ah: 0.8 },
  run:  { label: 'Juoksu',      f: 2.7, av: 10.0, ah: 2.5 },
  jump: { label: 'Hyppely',     f: 2.2, av: 16.0, ah: 1.5 },
};

// Arvio yhden rinnan tilavuudesta (ml) EU-koosta. Sisarkokoperiaate:
// alanauha +5 cm ≈ kuppi -1.
export function breastVolumeMl(bandCm, cupIndex) {
  const s = cupIndex + (bandCm - 75) / 5;
  return Math.max(60, 150 * Math.pow(1.3, s));
}

export function makeParams({ bandCm, cupIndex, implantCc = 0, firmness = 0.5, support = 'none' }) {
  const naturalMl = breastVolumeMl(bandCm, cupIndex);
  const volumeMl = naturalMl + implantCc;
  const mass = volumeMl * 0.95 / 1000; // kg
  const sup = SUPPORTS[support] || SUPPORTS.none;
  // Kudoksen jäykkyys kasvaa hieman tilavuuden mukana (ei lineaarisesti),
  // mutta massa kasvaa nopeammin → isommat rinnat heiluvat enemmän.
  const firmF = 0.6 + firmness * 1.0;           // 0.6 … 1.6
  const kBase = 85 * Math.pow(naturalMl / 300, 0.45) * firmF; // N/m
  // Implantti lisää massaa, ja venyttää kudosta → ei juuri lisää kantavuutta.
  const k = kBase * sup.stiff;
  const omega = Math.sqrt(k / mass);
  const c = 2 * sup.zeta * Math.sqrt(k * mass);
  return { naturalMl, volumeMl, mass, k, c, omega, freqHz: omega / (2 * Math.PI), xs: sup.xs, zeta: sup.zeta };
}

export function createState() {
  return { x: 0, y: 0, vx: 0, vy: 0 };
}

// ax, ay = kehon kiihtyvyys (m/s²), x oikealle, y ylös
export function step(s, p, ax, ay, dt) {
  const r2 = (s.x * s.x + s.y * s.y) / (p.xs * p.xs);
  const kEff = p.k * (1 + r2) / p.mass;
  const cM = p.c / p.mass;
  // semi-implicit Euler
  s.vx += (-kEff * s.x - cM * s.vx - ax) * dt;
  s.vy += (-kEff * s.y - cM * s.vy - ay) * dt;
  s.x += s.vx * dt;
  s.y += s.vy * dt;
  // turvaraja numeeriselle stabiiliudelle
  const lim = 0.2;
  if (Math.abs(s.x) > lim) { s.x = Math.sign(s.x) * lim; s.vx = 0; }
  if (Math.abs(s.y) > lim) { s.y = Math.sign(s.y) * lim; s.vy = 0; }
}

export function activityAccel(act, t) {
  const w = 2 * Math.PI * act.f;
  // Askeleen iskumainen profiili: perustaajuus + harmoninen
  const ay = act.av * (Math.sin(w * t) + 0.45 * Math.sin(2 * w * t + 0.6));
  const ax = act.ah * Math.sin(0.5 * w * t);
  return { ax, ay };
}

// Kehon siirtymä (m) aktiviteetin kiihtyvyydestä – vain visualisointiin
export function activityOffset(act, t) {
  const w = 2 * Math.PI * act.f;
  const oy = -act.av * (Math.sin(w * t) / (w * w) + 0.45 * Math.sin(2 * w * t + 0.6) / (4 * w * w));
  const ox = -act.ah * Math.sin(0.5 * w * t) / (0.25 * w * w);
  return { ox, oy };
}

// Ajaa simulaation ja palauttaa vakiotilan huipusta-huippuun -liikkeen (cm)
export function simulateActivity(params, act, seconds = 8) {
  const s = createState();
  const dt = 1 / 1000;
  let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity, maxV = 0;
  const settle = 3;
  for (let t = 0; t < seconds; t += dt) {
    const { ax, ay } = activityAccel(act, t);
    step(s, params, ax, ay, dt);
    if (t > settle) {
      minY = Math.min(minY, s.y); maxY = Math.max(maxY, s.y);
      minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
      maxV = Math.max(maxV, Math.hypot(s.vx, s.vy));
    }
  }
  return {
    vertCm: (maxY - minY) * 100,
    horCm: (maxX - minX) * 100,
    peakSpeed: maxV,
  };
}

// Liikkeen luokitus pystysuuntaisen huipusta-huippuun -siirtymän mukaan (cm)
export function rateDisplacement(cm) {
  if (cm < 2) return { level: 'good', text: 'Vähäinen' };
  if (cm < 4) return { level: 'mid', text: 'Kohtalainen' };
  return { level: 'high', text: 'Suuri' };
}
