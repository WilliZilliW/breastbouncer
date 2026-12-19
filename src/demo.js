// Piirtää neutraalin esimerkkihahmon (toppi päällä), jotta sovellusta voi
// kokeilla ilman omaa kuvaa.
export function makeDemoImage() {
  const W = 720, H = 960;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');

  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#e9e4f2'); bg.addColorStop(1, '#cfc6df');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);

  const skin = '#e3b597', skinDark = '#c9906f';
  // kaula
  g.fillStyle = skin;
  g.fillRect(310, 60, 100, 160);
  g.beginPath(); g.ellipse(360, 40, 78, 96, 0, 0, Math.PI * 2); g.fill();
  // hartiat ja käsivarret
  g.beginPath();
  g.moveTo(150, 330);
  g.quadraticCurveTo(170, 215, 360, 205);
  g.quadraticCurveTo(550, 215, 570, 330);
  g.lineTo(610, 760); g.lineTo(540, 770); g.lineTo(520, 420);
  g.lineTo(200, 420); g.lineTo(180, 770); g.lineTo(110, 760);
  g.closePath();
  g.fill();
  // varjo kaulalla
  const ns = g.createLinearGradient(0, 190, 0, 230);
  ns.addColorStop(0, 'rgba(0,0,0,0.18)'); ns.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = ns; g.fillRect(310, 190, 100, 40);

  // toppi
  const top = '#5b6fd6', topDark = '#3a4aa3', topLight = '#8796ee';
  g.fillStyle = top;
  g.beginPath();
  g.moveTo(215, 300);
  g.quadraticCurveTo(360, 340, 505, 300);
  g.lineTo(535, 960); g.lineTo(185, 960);
  g.closePath();
  g.fill();
  // olkaimet
  g.strokeStyle = top; g.lineWidth = 26; g.lineCap = 'round';
  g.beginPath(); g.moveTo(255, 230); g.lineTo(240, 310); g.stroke();
  g.beginPath(); g.moveTo(465, 230); g.lineTo(480, 310); g.stroke();

  // rinnat topin alla: varjostus ja korostus
  const breasts = [
    { cx: 285, cy: 430, rx: 78, ry: 80 },
    { cx: 435, cy: 430, rx: 78, ry: 80 },
  ];
  for (const b of breasts) {
    // alavarjo
    const sh = g.createRadialGradient(b.cx, b.cy + b.ry * 0.95, 4, b.cx, b.cy + b.ry * 0.95, b.rx * 1.1);
    sh.addColorStop(0, 'rgba(20,25,70,0.55)'); sh.addColorStop(1, 'rgba(20,25,70,0)');
    g.fillStyle = sh;
    g.beginPath(); g.ellipse(b.cx, b.cy + b.ry * 0.95, b.rx * 1.1, b.ry * 0.35, 0, 0, Math.PI * 2); g.fill();
    // muoto
    const rg = g.createRadialGradient(b.cx - b.rx * 0.25, b.cy - b.ry * 0.2, 5, b.cx, b.cy, b.rx * 1.05);
    rg.addColorStop(0, topLight); rg.addColorStop(0.55, top); rg.addColorStop(1, topDark);
    g.fillStyle = rg;
    g.beginPath(); g.ellipse(b.cx, b.cy, b.rx, b.ry, 0, 0, Math.PI * 2); g.fill();
  }
  // keskiviiva
  const mid = g.createLinearGradient(345, 0, 375, 0);
  mid.addColorStop(0, 'rgba(20,25,70,0)'); mid.addColorStop(0.5, 'rgba(20,25,70,0.35)'); mid.addColorStop(1, 'rgba(20,25,70,0)');
  g.fillStyle = mid; g.fillRect(345, 380, 30, 120);

  // kuosi, jotta liike erottuu paremmin
  g.fillStyle = 'rgba(255,255,255,0.18)';
  for (let y = 320; y < 960; y += 34) {
    for (let x = 200 + ((y / 34) % 2) * 17; x < 530; x += 34) {
      g.beginPath(); g.arc(x, y, 3.2, 0, Math.PI * 2); g.fill();
    }
  }
  // käsivarsien varjot
  g.fillStyle = skinDark;
  g.globalAlpha = 0.35;
  g.fillRect(198, 420, 12, 350); g.fillRect(510, 420, 12, 350);
  g.globalAlpha = 1;

  return { canvas: c, breasts, pxPerCm: 150 / 19 };
}
