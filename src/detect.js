// Rintojen automaattinen paikannus kuvasta.
//
// 1) MediaPipe Pose Landmarker (ajetaan selaimessa, kuva ei lähde laitteelta)
//    antaa olkapäiden ja lantion sijainnit → rintojen likimääräinen paikka
//    ja mittakaava.
// 2) Kuva-analyysi: etsitään rinnan alapuolen varjo (rinnanalusvako)
//    kirkkausprofiilista → tarkennetaan alareunaa ja kokoa.
//
// Tunnistus on arvio. Käyttäjä voi aina korjata ellipsit käsin.

const MP_VERSION = '0.10.14';
const MP_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

let landmarkerPromise = null;

async function getLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const vision = await import(/* @vite-ignore */ `${MP_URL}/vision_bundle.mjs`);
      const fileset = await vision.FilesetResolver.forVisionTasks(`${MP_URL}/wasm`);
      return vision.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL },
        runningMode: 'IMAGE',
        numPoses: 1,
      });
    })().catch((e) => { landmarkerPromise = null; throw e; });
  }
  return landmarkerPromise;
}

function luminanceAt(data, w, x, y) {
  const i = (y * w + x) * 4;
  return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
}

// Etsii rinnan alareunan: voimakkain kirkas→tumma -siirtymä keskikohdan alapuolella.
function refineLowerEdge(imgData, b, searchFrom, searchTo) {
  const { data, width: w, height: h } = imgData;
  const x0 = Math.max(0, Math.round(b.cx - b.rx * 0.5));
  const x1 = Math.min(w - 1, Math.round(b.cx + b.rx * 0.5));
  const y0 = Math.max(1, Math.round(searchFrom));
  const y1 = Math.min(h - 2, Math.round(searchTo));
  if (y1 - y0 < 6 || x1 <= x0) return null;
  const prof = [];
  for (let y = y0; y <= y1; y++) {
    let s = 0;
    for (let x = x0; x <= x1; x += 2) s += luminanceAt(data, w, x, y);
    prof.push(s / Math.ceil((x1 - x0 + 1) / 2));
  }
  // pehmennys
  const k = 3, sm = prof.map((_, i) => {
    let s = 0, n = 0;
    for (let j = -k; j <= k; j++) if (prof[i + j] !== undefined) { s += prof[i + j]; n++; }
    return s / n;
  });
  let best = -1, bestScore = 0;
  const gap = 4;
  for (let i = gap; i < sm.length - gap; i++) {
    const drop = sm[i - gap] - sm[i + gap]; // kirkkaasta tummaan alaspäin
    // suositaan siirtymiä lähempänä odotettua kohtaa (hakualueen keskiosa)
    const pos = i / sm.length;
    const score = drop * (1 - Math.abs(pos - 0.5) * 0.8);
    if (score > bestScore) { bestScore = score; best = i; }
  }
  if (best < 0 || bestScore < 6) return null;
  return y0 + best;
}

export async function detectBreasts(source, onStatus = () => {}) {
  onStatus('Ladataan tunnistusmallia…');
  const lm = await getLandmarker();
  onStatus('Tunnistetaan kehon asentoa…');
  const res = lm.detect(source);
  const pts = res.landmarks && res.landmarks[0];
  if (!pts) throw new Error('Kuvasta ei löytynyt henkilöä. Säädä rintojen paikat käsin.');

  const W = source.width, H = source.height;
  const P = (i) => ({ x: pts[i].x * W, y: pts[i].y * H, v: pts[i].visibility ?? 1 });
  // MediaPipe: 11 = vasen olkapää, 12 = oikea, 23 = vasen lonkka, 24 = oikea
  const ls = P(11), rs = P(12), lh = P(23), rh = P(24);
  if (ls.v < 0.3 || rs.v < 0.3) throw new Error('Olkapäät eivät näy kuvassa selvästi.');

  const sMid = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
  const shoulderW = Math.hypot(ls.x - rs.x, ls.y - rs.y);
  let hMid, torsoL;
  if (lh.v > 0.3 && rh.v > 0.3) {
    hMid = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 };
    torsoL = Math.hypot(hMid.x - sMid.x, hMid.y - sMid.y);
  } else {
    torsoL = shoulderW * 1.45; // tyypillinen suhde, jos lantio ei näy
    hMid = { x: sMid.x, y: sMid.y + torsoL };
  }
  const down = { x: (hMid.x - sMid.x) / torsoL, y: (hMid.y - sMid.y) / torsoL };
  // olkapäävektori kuvan vasemmalta oikealle
  const across = rs.x < ls.x
    ? { x: (ls.x - rs.x) / shoulderW, y: (ls.y - rs.y) / shoulderW }
    : { x: (rs.x - ls.x) / shoulderW, y: (rs.y - ls.y) / shoulderW };

  const centerDown = 0.30 * torsoL;
  const half = 0.235 * shoulderW;
  const base = { x: sMid.x + down.x * centerDown, y: sMid.y + down.y * centerDown };
  const rx0 = 0.2 * shoulderW, ry0 = 0.2 * shoulderW;

  const breasts = [-1, 1].map((sgn) => ({
    cx: base.x + across.x * half * sgn,
    cy: base.y + across.y * half * sgn,
    rx: rx0, ry: ry0,
  }));

  // Kuva-analyysi alareunan tarkentamiseksi
  onStatus('Analysoidaan muotoa…');
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0);
  const imgData = ctx.getImageData(0, 0, W, H);
  let refined = 0;
  for (const b of breasts) {
    const lower = refineLowerEdge(imgData, b, b.cy + b.ry * 0.2, b.cy + b.ry * 2.0);
    if (lower !== null) {
      // alareuna = cy + ry → säädetään kokoa ja keskikohtaa maltillisesti
      const top = b.cy - b.ry * 0.9;
      const newRy = Math.min(Math.max((lower - top) / 1.9, ry0 * 0.6), ry0 * 1.9);
      b.ry = newRy;
      b.cy = top + newRy * 0.9;
      b.rx = Math.min(Math.max(rx0 * (0.55 + 0.45 * newRy / ry0), rx0 * 0.7), rx0 * 1.6);
      refined++;
    }
  }

  // Mittakaava: naisten olkapääleveys (acromion–acromion) keskimäärin ~36 cm
  const pxPerCm = shoulderW / 36;
  // Kuppikoon arvio rinnan leveydestä (rinnan pohjan leveys ~11 cm A … ~18 cm H)
  const widthCm = (breasts[0].rx + breasts[1].rx) / pxPerCm;
  const cupGuess = Math.max(0, Math.min(8, Math.round((widthCm - 11) / 1.1)));

  onStatus('');
  return { breasts, pxPerCm, cupGuess, refined, landmarks: { ls, rs, lh, rh } };
}
