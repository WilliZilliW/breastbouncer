// Kokeellinen pehmeäkappalemalli rinnalle (XPBD, extended position based dynamics).
//
// Rinta on puolikkaan ellipsoidin muotoinen tetraedriverkko, jonka takapinta on
// kiinni rintakehässä. Simulointi tehdään vartalon koordinaatistossa:
// rintakehä on paikallaan ja jokaiseen solmuun vaikuttaa painovoima sekä
// vartalon kiihtyvyyden aiheuttama näennäisvoima (-a_body).
//
// Rajoitteet:
//  - tetraedrien tilavuus (kudos on lähes kokoonpuristumatonta)
//  - sisäkudoksen särmät (pehmeä kudos)
//  - pinnan särmät (iho, jäykempi)
//  - tukisiteet: vain vetoa vastustavat yhteydet rinnan yläosasta rintakehään
//  - liivit: kuppi (ellipsoidi), jonka ulkopuolelle kudos ei pääse
//
// Painovoiman esijännitys: lepomuotoa korjataan iteratiivisesti niin, että
// painovoiman alaisena asettunut muoto vastaa tavoitemuotoa.
//
// Akselit: x = sivu (oikealle +), y = pysty (ylös +), z = eteen (+). Yksiköt SI.

const G = 9.81;
const DENSITY = 950; // kg/m³

// Liivit: joustava kuori, joka pitää ihon solmut liivin muodossa.
// shape = liivin muoto suhteessa luonnolliseen muotoon [sivu, pysty, eteen],
// lift = nosto (m), stiff = kankaan jäykkyys solmua kohden (N/m).
export const BRAS = {
  none:   { label: 'Ei liivejä' },
  light:  { label: 'Kevyt (topliivi/bralette)',  shape: [1, 1, 1],       lift: 0.000, stiff: 1.1 },
  medium: { label: 'Arkiliivit (kaarituki)',     shape: [1, 1, 0.97],    lift: 0.005, stiff: 1.8 },
  high:   { label: 'Urheiluliivit, korkea tuki', shape: [0.98, 1, 0.88], lift: 0.008, stiff: 7.6 },
};

export const DEFAULTS = {
  volumeMl: 400,
  projection: 0.8,   // ulkonema suhteessa pohjan säteeseen
  sag: 0.15,         // tavoitemuodon laskeutuminen (0 = pyöreä, 1 = laskeutunut)
  tissueKPa: 0.4,    // sisäkudoksen jäykkyys (Youngin moduuli, kPa)
  skinNpm: 25,       // ihon kalvojäykkyys (N/m)
  ligament: 0,       // tukisiteiden vahvuus 0…1
  damping: 2.5,      // vaimennus (1/s)
  bra: 'none',
};

// ---------- Verkon rakentaminen ----------
function buildMesh(prm, K = 3, R = 5, L = 16) {
  // Puolikkaan ellipsoidin akselit tilavuudesta: V = 2/3·π·a·b·c, a = b, c = proj·a
  const V = prm.volumeMl * 1e-6;
  const a = Math.cbrt(V / ((2 / 3) * Math.PI * prm.projection));
  const b = a, c = prm.projection * a;
  const pos = [];
  const fixed = [];
  const shellIdx = []; // [k][i][j] → solmu
  const add = (x, y, z, fix) => { pos.push([x, y, z]); fixed.push(fix); return pos.length - 1; };

  const center = add(0, 0, 0, true);
  for (let k = 1; k <= K; k++) {
    const f = k / K;
    const rings = [];
    for (let i = 0; i < R; i++) {
      const phi = (i / R) * Math.PI / 2;
      const ring = [];
      for (let j = 0; j < L; j++) {
        const th = (j / L) * 2 * Math.PI;
        let x = a * f * Math.cos(phi) * Math.cos(th);
        let y = b * f * Math.cos(phi) * Math.sin(th);
        const z = c * f * Math.sin(phi);
        y -= prm.sag * 0.9 * z * (z / c); // laskeutuminen: kärki alemmas
        ring.push(add(x, y, z, i === 0));
      }
      rings.push(ring);
    }
    const zp = c * f;
    const pole = add(0, -prm.sag * 0.9 * zp * (zp / c), zp, false);
    shellIdx.push({ rings, pole });
  }

  const tets = [];
  const quadTets = (o, q0, q1, q2, q3) => { tets.push([o, q0, q1, q2], [o, q0, q2, q3]); };
  // keskipisteestä sisimpään kuoreen
  const s1 = shellIdx[0];
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < L; j++) {
    const j1 = (j + 1) % L;
    quadTets(center, s1.rings[i][j], s1.rings[i][j1], s1.rings[i + 1][j1], s1.rings[i + 1][j]);
  }
  for (let j = 0; j < L; j++) tets.push([center, s1.rings[R - 1][j], s1.rings[R - 1][(j + 1) % L], s1.pole]);
  // kuorten välit: kuusitahokas → 6 tetraedria, kärjessä prisma → 3 tetraedria
  for (let k = 0; k < K - 1; k++) {
    const A = shellIdx[k], B = shellIdx[k + 1];
    for (let i = 0; i < R - 1; i++) for (let j = 0; j < L; j++) {
      const j1 = (j + 1) % L;
      const v = [A.rings[i][j], A.rings[i][j1], A.rings[i + 1][j1], A.rings[i + 1][j],
                 B.rings[i][j], B.rings[i][j1], B.rings[i + 1][j1], B.rings[i + 1][j]];
      for (const t of [[0, 1, 2, 6], [0, 2, 3, 6], [0, 3, 7, 6], [0, 7, 4, 6], [0, 4, 5, 6], [0, 5, 1, 6]]) tets.push(t.map((q) => v[q]));
    }
    for (let j = 0; j < L; j++) {
      const j1 = (j + 1) % L;
      const [p, q, r, s, t, u] = [A.rings[R - 1][j], A.rings[R - 1][j1], A.pole, B.rings[R - 1][j], B.rings[R - 1][j1], B.pole];
      tets.push([p, q, r, s], [q, r, s, t], [r, s, t, u]);
    }
  }

  // Särmät (uniikit) ja ihon pinta
  const outer = shellIdx[K - 1];
  const onSkin = new Uint8Array(pos.length);
  for (const ring of outer.rings) for (const n of ring) onSkin[n] = 1;
  onSkin[outer.pole] = 1;
  const edgeSet = new Map();
  for (const t of tets) for (let p = 0; p < 4; p++) for (let q = p + 1; q < 4; q++) {
    const e0 = Math.min(t[p], t[q]), e1 = Math.max(t[p], t[q]);
    edgeSet.set(e0 * 100000 + e1, [e0, e1]);
  }
  const edges = [...edgeSet.values()].filter(([p, q]) => !(fixed[p] && fixed[q]));

  // Pintakolmiot piirtämistä varten (ulkokuori)
  const tris = [];
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < L; j++) {
    const j1 = (j + 1) % L, r = outer.rings;
    tris.push([r[i][j], r[i][j1], r[i + 1][j1]], [r[i][j], r[i + 1][j1], r[i + 1][j]]);
  }
  for (let j = 0; j < L; j++) tris.push([outer.rings[R - 1][j], outer.rings[R - 1][(j + 1) % L], outer.pole]);

  // Tukisiteet: ihon yläpuoliskon solmuista rintakehään vinosti ylös
  const ligaments = [];
  for (let i = 1; i < R; i++) for (let j = 0; j < L; j++) {
    const n = outer.rings[i][j];
    const [x, y, z] = pos[n];
    if (y < -0.2 * b) continue;
    const anchor = add(x * 0.85, y + 0.9 * z, 0, true);
    ligaments.push([n, anchor]);
  }
  const ligPole = add(0, b * 0.9, 0, true);
  ligaments.push([outer.pole, ligPole]);

  // Monitahkoinen verkko on pienempi kuin sileä ellipsoidi: skaalataan tilavuus oikeaksi.
  const meshVol = tets.reduce((sum, t) => sum + Math.abs(tetVol(pos, t)), 0);
  const sc = Math.cbrt(V / meshVol);
  for (const v of pos) { v[0] *= sc; v[1] *= sc; v[2] *= sc; }
  return { pos, fixed, tets, edges, onSkin, tris, ligaments, apex: outer.pole, axes: [a * sc, b * sc, c * sc] };
}

// ---------- Simulaatio ----------
export class SoftBreast {
  constructor(params = {}) {
    this.setParams({ ...DEFAULTS, ...params }, true);
  }

  setParams(params, rebuild = false) {
    const old = this.prm;
    this.prm = { ...DEFAULTS, ...params };
    const p = this.prm;
    if (rebuild || !old || old.volumeMl !== p.volumeMl || old.projection !== p.projection || old.sag !== p.sag) {
      this.mesh = buildMesh(p);
      this.target = this.mesh.pos.map((v) => v.slice());
    }
    this._setupConstraints();
    this.relax();
  }

  _setupConstraints() {
    const m = this.mesh, p = this.prm;
    const n = m.pos.length;
    this.n = n;
    this.x = new Float64Array(n * 3);
    this.v = new Float64Array(n * 3);
    this.xp = new Float64Array(n * 3);
    this.w = new Float64Array(n); // käänteismassat
    const mass = new Float64Array(n);
    // Tetraedrien massat
    const vol = (q) => tetVol(this.target, q);
    for (const t of m.tets) { const mv = Math.abs(vol(t)) * DENSITY / 4; for (const q of t) mass[q] += mv; }
    for (let i = 0; i < n; i++) this.w[i] = m.fixed[i] || mass[i] === 0 ? 0 : 1 / mass[i];
    this.totalMass = mass.reduce((s, v, i) => s + (m.fixed[i] ? 0 : v), 0);

    // Komplianssit (XPBD: α = 1/jäykkyys)
    // Särmän jäykkyys k ≈ E·L (hilan karkea vastaavuus), iho kalvona N/m.
    const E = p.tissueKPa * 1000;
    const meanEdge = m.edges.reduce((s, [a, b]) => s + dist(this.target[a], this.target[b]), 0) / m.edges.length;
    this.kTissue = E * meanEdge;
    this.aTissue = 1 / this.kTissue;
    this.aSkin = 1 / (p.skinNpm + this.kTissue);
    this.aVol = 1 / (E * 30 * meanEdge ** 3 * 1e3); // lähes kokoonpuristumaton
    const bra = BRAS[p.bra];
    this.braAnchor = new Float64Array(n * 3);
    if (bra && bra.shape) for (let i = 0; i < n; i++) {
      const t = this.target[i];
      this.braAnchor[i * 3] = t[0] * bra.shape[0];
      this.braAnchor[i * 3 + 1] = t[1] * bra.shape[1] + bra.lift * Math.min(1, t[2] / (m.axes[2] * 0.5));
      this.braAnchor[i * 3 + 2] = t[2] * bra.shape[2];
    }
    this.aLig = p.ligament > 0 ? 1 / (Math.pow(10, 1 + 2.5 * p.ligament)) : Infinity;
  }

  // Lepomuodon lepoarvot (särmien pituudet, tilavuudet) annetusta muodosta
  _setRest(shape) {
    const m = this.mesh;
    this.edgeRest = m.edges.map(([a, b]) => dist(shape[a], shape[b]));
    this.volRest = m.tets.map((t) => tetVol(shape, t));
    this.ligRest = m.ligaments.map(([a, b]) => dist(shape[a], shape[b]));
  }

  // Painovoiman esijännityksen korjaus: lepomuotoa säädetään, kunnes
  // painovoiman alaisena asettunut muoto ≈ tavoitemuoto.
  relax() {
    const m = this.mesh;
    let rest = this.target.map((v) => v.slice());
    const bra = this.prm.bra;
    this.prm.bra = 'none';
    for (let it = 0; it < 5; it++) {
      this._setRest(rest);
      this._load(this.target);
      this._settle(1.2);
      for (let i = 0; i < m.pos.length; i++) {
        if (m.fixed[i]) continue;
        for (let d = 0; d < 3; d++) rest[i][d] += 0.9 * (this.target[i][d] - this.x[i * 3 + d]);
      }
    }
    this._setRest(rest);
    this.prm.bra = bra;
    this._load(this.target);
    this._settle(1.5);
    this.eq = Float64Array.from(this.x); // tasapainoasema (liikkeen nollakohta)
  }

  _load(shape) {
    for (let i = 0; i < this.n; i++) for (let d = 0; d < 3; d++) {
      this.x[i * 3 + d] = shape[i][d];
      this.v[i * 3 + d] = 0;
    }
  }

  _settle(seconds) {
    const damp = this.prm.damping;
    this.prm.damping = 25;
    for (let t = 0; t < seconds; t += 1 / 60) this.step([0, 0, 0], 1 / 60, 8);
    this.prm.damping = damp;
  }

  // acc = vartalon kiihtyvyys [sivu, pysty, eteen] m/s²
  step(acc, dt, substeps = 10) {
    const h = dt / substeps;
    const gx = -acc[0], gy = -G - acc[1], gz = -acc[2];
    const { x, v, xp, w } = this;
    const damp = Math.exp(-this.prm.damping * h);
    for (let s = 0; s < substeps; s++) {
      for (let i = 0; i < this.n; i++) {
        if (w[i] === 0) continue;
        const k = i * 3;
        v[k] += gx * h; v[k + 1] += gy * h; v[k + 2] += gz * h;
        xp[k] = x[k]; xp[k + 1] = x[k + 1]; xp[k + 2] = x[k + 2];
        x[k] += v[k] * h; x[k + 1] += v[k + 1] * h; x[k + 2] += v[k + 2] * h;
      }
      this._solve(h);
      for (let i = 0; i < this.n; i++) {
        if (w[i] === 0) continue;
        const k = i * 3;
        v[k] = (x[k] - xp[k]) / h * damp;
        v[k + 1] = (x[k + 1] - xp[k + 1]) / h * damp;
        v[k + 2] = (x[k + 2] - xp[k + 2]) / h * damp;
      }
    }
  }

  _solve(h) {
    const m = this.mesh, x = this.x, w = this.w, h2 = h * h;
    // Särmät
    const aT = this.aTissue / h2, aS = this.aSkin / h2;
    for (let e = 0; e < m.edges.length; e++) {
      const [a, b] = m.edges[e];
      const alpha = m.onSkin[a] && m.onSkin[b] ? aS : aT;
      distConstraint(x, w, a, b, this.edgeRest[e], alpha, false);
    }
    // Tukisiteet (vain veto)
    if (isFinite(this.aLig)) {
      const aL = this.aLig / h2;
      for (let e = 0; e < m.ligaments.length; e++) {
        const [a, b] = m.ligaments[e];
        distConstraint(x, w, a, b, this.ligRest[e], aL, true);
      }
    }
    // Tilavuudet
    const aV = this.aVol / h2;
    for (let t = 0; t < m.tets.length; t++) volConstraint(x, w, m.tets[t], this.volRest[t], aV);
    // Liivit: ihon solmut kiinni liivin muodossa (nollapituinen jousi)
    const bra = BRAS[this.prm.bra];
    if (bra && bra.stiff) {
      const alpha = 1 / bra.stiff / h2;
      const A = this.braAnchor;
      for (let i = 0; i < this.n; i++) {
        if (w[i] === 0 || !m.onSkin[i]) continue;
        const k = i * 3, f = w[i] / (w[i] + alpha);
        x[k] += (A[k] - x[k]) * f; x[k + 1] += (A[k + 1] - x[k + 1]) * f; x[k + 2] += (A[k + 2] - x[k + 2]) * f;
      }
    }
  }

  // Kärjen (nännin) siirtymä tasapainoasemasta [sivu, pysty, eteen] metreinä
  apexOffset() {
    const k = this.mesh.apex * 3;
    return [this.x[k] - this.eq[k], this.x[k + 1] - this.eq[k + 1], this.x[k + 2] - this.eq[k + 2]];
  }

  reset() { this.x.set(this.eq); this.v.fill(0); }
}

function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }

function tetVol(P, [a, b, c, d]) {
  const ax = P[b][0] - P[a][0], ay = P[b][1] - P[a][1], az = P[b][2] - P[a][2];
  const bx = P[c][0] - P[a][0], by = P[c][1] - P[a][1], bz = P[c][2] - P[a][2];
  const cx = P[d][0] - P[a][0], cy = P[d][1] - P[a][1], cz = P[d][2] - P[a][2];
  return (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
}

function distConstraint(x, w, a, b, rest, alpha, tensionOnly) {
  const wa = w[a], wb = w[b], ws = wa + wb;
  if (ws === 0) return;
  const ka = a * 3, kb = b * 3;
  const dx = x[ka] - x[kb], dy = x[ka + 1] - x[kb + 1], dz = x[ka + 2] - x[kb + 2];
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (len < 1e-9) return;
  const C = len - rest;
  if (tensionOnly && C <= 0) return;
  const dl = -C / (ws + alpha);
  const nx = dx / len, ny = dy / len, nz = dz / len;
  x[ka] += wa * dl * nx; x[ka + 1] += wa * dl * ny; x[ka + 2] += wa * dl * nz;
  x[kb] -= wb * dl * nx; x[kb + 1] -= wb * dl * ny; x[kb + 2] -= wb * dl * nz;
}

function volConstraint(x, w, t, rest, alpha) {
  const [i0, i1, i2, i3] = t;
  const p = (i) => [x[i * 3], x[i * 3 + 1], x[i * 3 + 2]];
  const P0 = p(i0), P1 = p(i1), P2 = p(i2), P3 = p(i3);
  const sub = (u, q) => [u[0] - q[0], u[1] - q[1], u[2] - q[2]];
  const cross = (u, q) => [u[1] * q[2] - u[2] * q[1], u[2] * q[0] - u[0] * q[2], u[0] * q[1] - u[1] * q[0]];
  // gradientit: ∇_i V = 1/6 · (vastakkaisen tahkon normaali)
  const g1 = cross(sub(P2, P0), sub(P3, P0));
  const g2 = cross(sub(P3, P0), sub(P1, P0));
  const g3 = cross(sub(P1, P0), sub(P2, P0));
  const g0 = [-(g1[0] + g2[0] + g3[0]), -(g1[1] + g2[1] + g3[1]), -(g1[2] + g2[2] + g3[2])];
  const vol = (sub(P1, P0)[0] * g1[0] + sub(P1, P0)[1] * g1[1] + sub(P1, P0)[2] * g1[2]) / 6;
  const C = vol - rest;
  const gs = [g0, g1, g2, g3], ids = [i0, i1, i2, i3];
  let denom = alpha;
  for (let q = 0; q < 4; q++) denom += w[ids[q]] * (gs[q][0] ** 2 + gs[q][1] ** 2 + gs[q][2] ** 2) / 36;
  if (denom === 0) return;
  const dl = -C / denom;
  for (let q = 0; q < 4; q++) {
    const wi = w[ids[q]]; if (!wi) continue;
    const k = ids[q] * 3, s = wi * dl / 6;
    x[k] += s * gs[q][0]; x[k + 1] += s * gs[q][1]; x[k + 2] += s * gs[q][2];
  }
}
