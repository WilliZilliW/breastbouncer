// WebGL-renderöijä: piirtää kuvan ja siirtää rintojen alueen pehmeällä
// painofunktiolla (inverse warp). Kaikki tapahtuu laitteella paikallisesti.

const VS = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = (a_pos + 1.0) * 0.5;
  v_uv.y = 1.0 - v_uv.y;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FS = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_img;
uniform vec2 u_size;        // kuvan koko px
uniform vec2 u_offset;      // koko kehon siirtymä px
uniform vec4 u_b[2];        // cx, cy, rx, ry (px)
uniform vec2 u_d[2];        // rinnan siirtymä px (näytön koordinaatit, y alas)
uniform float u_z[2];       // eteen-taakse-liikkeen skaalaus (eteen = suurempi)
uniform vec3 u_q[2];        // hölskyntä alaosassa: siirtymä px (x, y) ja skaalaus (z)

vec2 warp(vec2 p, vec4 b, vec2 d, float z, vec3 sl) {
  vec2 q = (p - b.xy) / (b.zw * 1.45);
  float r = length(q);
  float w = 1.0 - smoothstep(0.0, 1.0, r);
  // Yläosa on kiinni rintakehässä → liikkuu vähemmän kuin alaosa.
  float t = clamp((p.y - (b.y - b.w * 1.2)) / (b.w * 2.4), 0.0, 1.0);
  float wl = w * smoothstep(0.3, 0.85, t); // alaosa (hölskyntä)
  w *= mix(0.35, 1.0, t);
  return p - d * w - (p - b.xy) * z * w - sl.xy * wl - (p - b.xy) * sl.z * wl;
}

void main() {
  vec2 p = v_uv * u_size - u_offset;
  p = warp(p, u_b[0], u_d[0], u_z[0], u_q[0]);
  p = warp(p, u_b[1], u_d[1], u_z[1], u_q[1]);
  vec2 uv = p / u_size;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) {
    gl_FragColor = vec4(0.09, 0.09, 0.11, 1.0);
  } else {
    gl_FragColor = texture2D(u_img, uv);
  }
}`;

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl', { preserveDrawingBuffer: false, antialias: true });
    if (!gl) throw new Error('WebGL ei ole käytettävissä');
    this.gl = gl;
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      gl.attachShader(prog, sh);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    this.prog = prog;

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    this.u = {};
    for (const n of ['u_img', 'u_size', 'u_offset', 'u_b', 'u_d', 'u_z', 'u_q']) this.u[n] = gl.getUniformLocation(prog, n);
    gl.uniform1i(this.u.u_img, 0);
  }

  setImage(source) {
    const gl = this.gl;
    this.w = source.width;
    this.h = source.height;
    this.canvas.width = this.w;
    this.canvas.height = this.h;
    gl.viewport(0, 0, this.w, this.h);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  draw(breasts, disp, offset) {
    const gl = this.gl;
    gl.uniform2f(this.u.u_size, this.w, this.h);
    gl.uniform2f(this.u.u_offset, offset.x, offset.y);
    const b = new Float32Array(8), d = new Float32Array(4), z = new Float32Array(2), q = new Float32Array(6);
    for (let i = 0; i < 2; i++) {
      const br = breasts[i];
      b.set([br.cx, br.cy, Math.max(br.rx, 1), Math.max(br.ry, 1)], i * 4);
      d.set([disp[i].x, disp[i].y], i * 2);
      z[i] = disp[i].z || 0;
      if (disp[i].q) q.set(disp[i].q, i * 3);
    }
    gl.uniform4fv(this.u.u_b, b);
    gl.uniform2fv(this.u.u_d, d);
    gl.uniform1fv(this.u.u_z, z);
    gl.uniform3fv(this.u.u_q, q);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
