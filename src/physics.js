// Rinnan liikemalli: epälineaarinen jousi-vaimennin kolmessa suunnassa
// kehon koordinaatistossa. Yksiköt: metrit, sekunnit, kilogrammat.
//
//   x_a'' = -(k_a/m)·(1 + r²)·x_a - (c_a/m)·x_a' - a_body,a
//   r² = (x_a / xs)²                (kudoksen ja liivin jäykistyminen venyessä)
//
// Akselit: x = sivu (oikealle +), y = pysty (ylös +), z = eteen-taakse (eteen +).
//
// Parametrit on sovitettu (tools/calibrate.mjs) julkaistuihin mittauksiin:
//  - Scurr ym. 2009, J Appl Biomech 25(4): D-kuppi, juoksu, ~56 % liikkeestä pystysuuntaista
//  - Scurr ym. 2011, J Sports Sci 29(1): ilman liivejä kävely ~4,2 cm, juoksu ~15,2 cm kokonaisliike
//  - Kupin vaikutus: A→F (100→700 g) pystyliike juostessa noin +70 %, kävellessä noin +30 %
//  - Urheiluliivit vähentävät liikettä 36–74 % (98 liivin vertailu)
//  - Chen ym. 2025: hyppynarussa pystyliike moninkertainen sivuliikkeeseen verrattuna
//  - Rinnan massa noin 115 g kuppikokoa kohden (Turner & Dujon 2005)
// Malli on suuntaa antava, ei lääkinnällinen mittalaite.

export const CUPS = ['AA', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

// Sovitetut vakiot (tools/calibrate.mjs kirjoittaa nämä arvot)
export const CAL = {
  k0: 99.3,                  // N/m, 300 ml rinta, keskikiinteä, ei liivejä
  kExp: 0.694,               // jäykkyyden kasvu tilavuuden mukana
  axisK: [0.759, 1, 1.02],   // sivu, pysty, eteen-taakse
  xs: 0.038,                 // m, jäykistymisen mittakaava ilman liivejä
};

export const SUPPORTS = {
  // slosh = kuinka paljon liivi sallii kudoksen sisäistä hölskyntää (1 = vapaa)
  none:   { label: 'Ei liivejä',                 stiff: [1, 1, 1],             zeta: 0.138, xsF: 1.0, slosh: 1.0 },
  light:  { label: 'Kevyt (topliivi/bralette)',  stiff: [1.234, 1.235, 1.053], zeta: 0.18,  xsF: 0.9, slosh: 0.6 },
  medium: { label: 'Arkiliivit (kaarituki)',     stiff: [1.473, 1.614, 1.053], zeta: 0.25,  xsF: 0.8, slosh: 0.4 },
  high:   { label: 'Urheiluliivit, korkea tuki', stiff: [2.409, 3.09, 1.053],  zeta: 0.40,  xsF: 0.6, slosh: 0.15 },
};

// Kehon (rintakehän) kiihtyvyys, m/s². f = askeltaajuus.
// a = [sivu, pysty, eteen-taakse] amplitudit.
export const ACTIVITIES = {
  walk: { label: 'Kävely',  f: 1.9,  a: [1.235, 1.871, 0.948] },
  run:  { label: 'Juoksu',  f: 2.75, a: [4.768, 10.0, 2.0] },
  jump: { label: 'Hyppely', f: 2.2,  a: [2.0, 12.166, 3.294] },
};

// Arvio yhden rinnan tilavuudesta (ml) EU-koosta. Sisarkokoperiaate:
// alanauha +5 cm ≈ kuppi -1. Vastaa n. 115 g/kuppikoko kapeilla alanauhoilla.
export function breastVolumeMl(bandCm, cupIndex) {
  const s = cupIndex + (bandCm - 75) / 5;
  return Math.max(60, 150 * Math.pow(1.3, s));
}

export function makeParams({ bandCm, cupIndex, implantCc = 0, firmness = 0.5, support = 'none' }) {
  const naturalMl = breastVolumeMl(bandCm, cupIndex);
  const volumeMl = naturalMl + implantCc;
  const mass = volumeMl * 0.95 / 1000; // kg
  const sup = SUPPORTS[support] || SUPPORTS.none;
  const firmF = 0.6 + firmness * 0.8; // 0.6 … 1.4, keskitaso 1.0
  const kBase = CAL.k0 * Math.pow(naturalMl / 300, CAL.kExp) * firmF;
  const k = [0, 1, 2].map((a) => kBase * CAL.axisK[a] * sup.stiff[a]);
  const c = k.map((ka) => 2 * sup.zeta * Math.sqrt(ka * mass));
  const omega = Math.sqrt(k[1] / mass);
  return {
    naturalMl, volumeMl, mass, k, c,
    freqHz: omega / (2 * Math.PI),
    xs: CAL.xs * sup.xsF,
    slosh: makeSlosh(naturalMl, volumeMl, firmness, sup),
  };
}

// ---------- Hölskyntä ----------
// Rinnan alaosan kudos värähtelee rinnan päärungon päällä omana, hitaampana ja
// heikosti vaimennettuna liikkeenään (alaosa jää jälkeen ja jatkaa liikettä
// pysähtymisen jälkeen). Kytkentä on yksisuuntainen, joten hölskyntä ei muuta
// kalibroitua päärungon liikettä. HUOM: tätä osaa ei ole kalibroitu mittauksiin.
//
// Hölskyvyys S kasvaa pehmeyden ja koon mukana. Implantti (kiinteä geeli)
// vähentää hölskyvän kudoksen osuutta, ja liivit vaimentavat sitä.
export function makeSlosh(naturalMl, volumeMl, firmness, sup) {
  const soft = 1 - firmness;
  const size = Math.min(2, Math.max(0.5, Math.sqrt(naturalMl / 300)));
  const tissueShare = naturalMl / volumeMl;
  const S = (0.25 + 0.95 * soft) * size * tissueShare * sup.slosh; // ~0 … 2
  const fs = (1.6 + 2.2 * firmness) / Math.sqrt(size) / Math.sqrt(sup.slosh); // Hz
  const w = 2 * Math.PI * fs;
  const zeta = 0.14 + 0.35 * (1 - sup.slosh);
  return {
    S,
    w2: w * w,
    c: 2 * zeta * w,
    qs: Math.max(0.0003, 0.0032 * S), // m, liikealan mittakaava
    level: S < 0.35 ? 'Vähäinen' : S < 0.8 ? 'Kohtalainen' : 'Suuri',
  };
}

export function createState() {
  return { p: [0, 0, 0], v: [0, 0, 0], q: [0, 0, 0], qv: [0, 0, 0] };
}

// acc = kehon kiihtyvyys [sivu, pysty, eteen-taakse] (m/s²)
export function step(s, prm, acc, dt) {
  for (let a = 0; a < 3; a++) {
    const nl = 1 + (s.p[a] / prm.xs) ** 2;
    const aRel = -(prm.k[a] * nl * s.p[a] + prm.c[a] * s.v[a]) / prm.mass - acc[a];
    s.v[a] += aRel * dt; // semi-implicit Euler
    // hölskyntä: alaosan kudosta ajaa päärungon absoluuttinen kiihtyvyys
    const h = prm.slosh;
    if (h && s.q) {
      const qnl = 1 + (s.q[a] / h.qs) ** 2;
      s.qv[a] += (-h.w2 * qnl * s.q[a] - h.c * s.qv[a] - (acc[a] + aRel)) * dt;
      s.q[a] += s.qv[a] * dt;
    }
    s.p[a] += s.v[a] * dt;
    if (Math.abs(s.p[a]) > 0.2) { s.p[a] = Math.sign(s.p[a]) * 0.2; s.v[a] = 0; }
  }
}

// Askeleen iskumainen profiili: perustaajuus + harmoninen. Sivuliike
// tapahtuu askelparin (stride) tahdissa.
export function activityAccel(act, t) {
  const w = 2 * Math.PI * act.f;
  return [
    act.a[0] * Math.sin(0.5 * w * t),
    act.a[1] * (Math.sin(w * t) + 0.45 * Math.sin(2 * w * t + 0.6)),
    act.a[2] * Math.sin(w * t + 1.2),
  ];
}

// Kehon siirtymä (m) – vain visualisointiin
export function activityOffset(act, t) {
  const w = 2 * Math.PI * act.f;
  return [
    -act.a[0] * Math.sin(0.5 * w * t) / (0.25 * w * w),
    -act.a[1] * (Math.sin(w * t) / (w * w) + 0.45 * Math.sin(2 * w * t + 0.6) / (4 * w * w)),
    -act.a[2] * Math.sin(w * t + 1.2) / (w * w),
  ];
}

// Ajaa simulaation ja palauttaa vakiotilan huipusta-huippuun -liikkeet (cm)
export function simulateActivity(prm, act, seconds = 7) {
  const s = createState();
  const dt = 1 / 1000;
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let t = 0; t < seconds; t += dt) {
    step(s, prm, activityAccel(act, t), dt);
    if (t > 3) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], s.p[a]); mx[a] = Math.max(mx[a], s.p[a]); }
  }
  const pp = mx.map((v, a) => (v - mn[a]) * 100);
  return { horCm: pp[0], vertCm: pp[1], apCm: pp[2], totalCm: pp[0] + pp[1] + pp[2] };
}

// Pystyliikkeen luokitus (cm). Rajat ovat sovelluksen omia, eivät tutkimuksista.
export const REC_LIMIT_CM = 3;
export function rateDisplacement(cm) {
  if (cm < REC_LIMIT_CM) return { level: 'good', text: 'Vähäinen' };
  if (cm < 6) return { level: 'mid', text: 'Kohtalainen' };
  return { level: 'high', text: 'Suuri' };
}
