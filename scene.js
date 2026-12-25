// Draws the room: a wall, a lamp, the wire and its shadow. It knows nothing of the page.
// The wall is z = 0. What is on the screen is the wall as seen by an eye at z > 0, and the
// same sum that puts the wire in the view of the eye puts its shadow in the light of the lamp.
import wire from "./wire.js";

export const { lamps, room } = wire;

export function lampAt(x) {
  const way = ((x + room.reach) / (2 * room.reach)) * Math.max(1, lamps.length - 1);
  return [x, room.lampY - room.sag * Math.sin(Math.PI * way) ** 2, room.lampZ];
}

const project = `
  vec2 onWall(vec3 p, vec3 eye) { return eye.xy + (p.xy - eye.xy) * eye.z / (eye.z - p.z); }`;

const lineShader = `#version 300 es
  precision highp float;
  layout(location = 0) in vec4 before;
  layout(location = 1) in vec4 here;
  layout(location = 2) in vec4 after;
  uniform vec3 eye; uniform vec4 view; uniform vec3 lamp; uniform float size, px;
  out float across; out vec2 widths; out vec3 at; out vec2 side;
  ${project}
  void main() {
    vec3 from = eye;
    vec2 a = onWall(before.xyz, from), b = onWall(here.xyz, from), c = onWall(after.xyz, from);
    vec2 u = b - a, v = c - b;
    u = length(u) > 1e-5 ? normalize(u) : vec2(0); v = length(v) > 1e-5 ? normalize(v) : vec2(0);
    vec2 t = u + v; t = length(t) > 1e-3 ? normalize(t) : (length(u) > 0. ? u : vec2(1, 0));
    vec2 n = vec2(-t.y, t.x);
    float miter = length(u) > 0. ? 1. / max(.55, abs(dot(n, vec2(-u.y, u.x)))) : 1.;
    float grow = eye.z / (eye.z - here.z), core = abs(here.w) * grow, soft = max(size * (grow - 1.), px);
    float s = sign(here.w), wide = core + soft;
    across = s * wide; widths = vec2(core, soft); at = here.xyz; side = n;
    vec2 p = b + n * s * wide * miter;
    // An end goes on a little, so that it is soft too.
    if (length(u) == 0.) p -= t * soft; if (length(v) == 0.) p += t * soft;
    gl_Position = vec4((p - view.xy) / view.zw, 1. - here.z / 4., 1);
  }`;

const programs = {
  // Bumps of the plaster, once, into a picture that repeats.
  plaster: [
    `#version 300 es
    in vec2 corner; out vec2 uv; void main() { uv = corner * .5 + .5; gl_Position = vec4(corner, 0, 1); }`,
    `#version 300 es
    precision highp float; in vec2 uv; out vec4 color; uniform sampler2D dice;
    // A smooth hilly field that repeats after n hills. The heights come from a table of random numbers.
    float noise(vec2 p, float n) {
      ivec2 a = ivec2(mod(floor(p), n)), b = ivec2(mod(floor(p) + 1., n));
      vec4 corners = vec4(texelFetch(dice, a, 0).r, texelFetch(dice, ivec2(b.x, a.y), 0).r, texelFetch(dice, ivec2(a.x, b.y), 0).r, texelFetch(dice, b, 0).r);
      vec2 way = .5 - .5 * cos(3.14159265 * fract(p));
      vec2 row = corners.xz + (corners.yw - corners.xz) * way.x;
      return row.x + (row.y - row.x) * way.y; }
    float layers(vec2 p, float n) { float s = 0., a = .5; for (int i = 0; i < 6; i++) { s += a * noise(p * n, n); n *= 2.; a *= .5; } return s; }
    float height(vec2 p) {
      vec2 bent = p + .05 * vec2(sin(6.28318 * (p.y + layers(p, 3.))), 0.);
      float sweep = layers(vec2(bent.x, bent.y), 5.);
      float ridge = 1. - abs(2. * layers(p + .2 * vec2(layers(p, 4.), layers(p + .5, 4.)), 3.) - 1.);
      return sweep * 1.1 + ridge * .9 + noise(p * 256., 256.) * .035; }
    void main() { float h = height(uv);
      vec2 slope = vec2(dFdx(h), dFdy(h)) * 1024.;
      color = vec4(.5 + slope * .02, layers(uv + .37, 4.), texelFetch(dice, ivec2(uv * 1024.) & 255, 0).g); }`,
  ],
  wall: [
    `#version 300 es
    in vec2 corner; uniform vec4 view; out vec2 at, uv; void main() { uv = corner * .5 + .5; at = view.xy + corner * view.zw; gl_Position = vec4(corner, .999, 1); }`,
    `#version 300 es
    precision highp float; in vec2 at; out vec4 color; in vec2 uv; uniform sampler2D plaster, shade; uniform vec3 lamp; uniform float power, px;
    void main() {
      vec4 near = texture(plaster, at / 7.3), wide = texture(plaster, at.yx / 23. + .31);
      vec4 lit = 1. - texture(shade, uv);
      vec3 n = normalize(vec3(-(near.xy - .5) * .34 - (wide.xy - .5) * .42, 1.));
      vec3 to = lamp - vec3(at, 0.); float d2 = dot(to, to); to /= sqrt(d2);
      float light = max(dot(n, to), 0.) * 52. / (d2 + 5.) * lit.x * lit.y * lit.z * lit.w;
      vec3 paint = vec3(.84, .80, .74) * mix(.84, 1.1, near.z) * mix(.72, 1.2, wide.z);
      vec3 c = paint * (light * power * vec3(1., .56, .235) + vec3(.007, .016, .020) * (.6 + 6. / (d2 + 6.)));
      // Far from the lamp the room goes dark.
      c *= 1. / (1. + pow(length((at - vec2(lamp.x * -.25, -1.2)) / vec2(6.9, 5.0)), 4.));
      c = c * (1. + c * .12) / (1. + c); c = pow(c, vec3(1. / 2.2));
      color = vec4(c + (near.w - .5) * .022, 1); }`,
  ],
  // How much of a round lamp each piece of wire hides. The further from the wall, the softer.
  // Lines that go on into each other must not add up, so the darkest counts. Lines that cross
  // do add up, so they are spread over the four colours of the picture.
  shadow: [
    `#version 300 es
    precision highp float;
    layout(location = 0) in vec2 corner; layout(location = 1) in vec4 from; layout(location = 2) in vec4 to; layout(location = 3) in float group;
    uniform vec3 lamp; uniform vec4 view; uniform float size, px;
    out vec2 at; flat out vec4 ends, widths, mask;
    ${project}
    vec2 spread(vec4 p) { float grow = lamp.z / (lamp.z - p.z); return vec2(p.w * grow, max(size * (grow - 1.), px)); }
    void main() {
      vec2 a = onWall(from.xyz, lamp), b = onWall(to.xyz, lamp), t = b - a;
      t = length(t) > 1e-5 ? normalize(t) : vec2(1, 0);
      widths = vec4(spread(from), spread(to));
      float r = max(widths.x + widths.y, widths.z + widths.w);
      at = (corner.x < 0. ? a : b) + t * corner.x * r + vec2(-t.y, t.x) * corner.y * r;
      ends = vec4(a, b); mask = vec4(equal(vec4(group), vec4(0, 1, 2, 3)));
      gl_Position = vec4((at - view.xy) / view.zw, 0, 1); }`,
    `#version 300 es
    precision highp float; in vec2 at; flat in vec4 ends, widths, mask; out vec4 color;
    float part(float x) { x = clamp(x, -1., 1.); return .5 + x * (.75 - .25 * x * x); }
    void main() {
      vec2 line = ends.zw - ends.xy, p = at - ends.xy;
      float t = clamp(dot(p, line) / max(dot(line, line), 1e-9), 0., 1.), d = length(p - line * t);
      vec2 w = mix(widths.xy, widths.zw, t);
      color = mask * (part((d + w.x) / w.y) - part((d - w.x) / w.y)); }`,
  ],
  wire: [
    lineShader,
    `#version 300 es
    precision highp float; in float across; in vec2 widths; in vec3 at; in vec2 side; out vec4 color; uniform vec3 lamp, eye; uniform float power, px;
    void main() {
      float core = max(widths.x, px * .6), thin = widths.x / core;
      float edge = clamp((core - abs(across)) / px + .5, 0., 1.);
      float x = clamp(across / core, -1., 1.);
      vec3 n = vec3(side * x, sqrt(1. - x * x)), to = lamp - at; float d2 = max(to.x * to.x + to.y * to.y + to.z * to.z, .3); to /= sqrt(d2);
      vec3 look = normalize(eye - at), half_ = normalize(to + look);
      float d = max(n.x * to.x + n.y * to.y + n.z * to.z, 0.), h = max(n.x * half_.x + n.y * half_.y + n.z * half_.z, 0.);
      float fall = 15. / (d2 + 2.) * power;
      vec3 c = vec3(.56, .175, .055) * d * d * fall * 1.5 + vec3(1., .70, .40) * (pow(h, 60.) * 4.5 + pow(h, 9.) * .16) * fall;
      // The lit wall shines back on its edges.
      c += vec3(.10, .040, .014) * pow(1. - n.z, 2.) * power + vec3(.004, .007, .008);
      c = c * (1. + c * .12) / (1. + c); c = pow(c, vec3(1. / 2.2));
      float a = edge * thin; color = vec4(c * a, a); }`,
  ],
  // The bulb, its socket and its cable. Drawn over the rest, with the glare of the lens.
  bulb: [
    `#version 300 es
    in vec2 corner; uniform vec4 view; uniform vec2 centre, up; uniform float grow; out vec2 at;
    void main() { at = corner * vec2(5.2, 7.) + vec2(0, 1.8); vec2 p = centre + grow * (vec2(up.y, -up.x) * at.x + up * at.y); gl_Position = vec4((p - view.xy) / view.zw, 0, 1); }`,
    `#version 300 es
    precision highp float; in vec2 at; out vec4 color; uniform float power, px, grow, show;
    // The glass is a ball below and a neck above. Between them its half width goes down
    // along a cosine. x is how far a place is outside of it, y how wide the glass is there.
    float outside(vec2 p) {
      const float ball = .30, from = .10, to = .50, neck = .118;
      if (p.y < from) return length(p) - ball;
      float start = sqrt(ball * ball - from * from), way = clamp((p.y - from) / (to - from), 0., 1.);
      float half_ = mix(start, neck, .5 - .5 * cos(3.14159265 * pow(way, .86)));
      return (abs(p.x) - half_) * .88; }
    void main() {
      float e = px / grow, r = length(at);
      float glass = max(outside(at), at.y - .52);
      float socket = max(abs(at.x) - .135 + .012 * smoothstep(.70, .79, at.y), abs(at.y - .64) - .15);
      float cable = max(abs(at.x) - .024, .7 - at.y);
      vec3 c = vec3(0); float a = 0.;
      float in1 = smoothstep(e, -e, cable); c = mix(c, vec3(.018, .016, .014) + .05 * smoothstep(.02, -.01, abs(at.x + .008)) * exp(-(at.y - .7)), in1); a = max(a, in1);
      float in2 = smoothstep(e, -e, socket), shine = sqrt(max(0., 1. - pow(at.x / .137, 2.)));
      vec3 brass = vec3(.34, .20, .075) * (.12 + .5 * shine + 1.1 * pow(max(0., 1. - abs(at.x + .06) / .035), 2.)) * (.8 + .35 * sin(at.y * 130.) * step(at.y, .62)) * (1.5 - (at.y - .5) * 2.4);
      c = mix(c, brass, in2); a = max(a, in2);
      float in3 = smoothstep(e, -e, glass) * (1. - in2);
      float wires = 1e9; vec2 q = at - vec2(0, .02);
      wires = min(wires, abs(length(vec2(abs(q.x) - .07, q.y + .02)) - .062) + step(.1, q.y));
      wires = min(wires, length(vec2(abs(q.x) - .13, max(0., abs(q.y - .13) - .13))));
      float heat = exp(-max(wires, 0.) * 26.) ;
      vec3 body = vec3(1., .36, .085) * (.62 + .9 * exp(-r * r * 16.) + .5 * smoothstep(-.09, 0., glass)) + vec3(1., .86, .6) * heat * 3.;
      c = mix(c, body * power, in3 * .92); a = max(a, in3 * .92);
      c = c * (1. + c * .05) / (1. + c * .55); c = pow(c, vec3(1. / 2.2));
      float d = max(r - .30, 0.);
      vec3 glare = vec3(1., .56, .22) * (.42 * exp(-d * 5.) + .16 * exp(-d * 1.25)) * power * smoothstep(5.2, 2.5, length(at)) ;
      color = vec4(c * a + glare * (1. - in2 * .6 - in1 * .5), a) * show; }`,
  ],
};

function compile(gl, [vertex, fragment]) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source.trim());
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program));
  const at = {};
  for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
    const { name } = gl.getActiveUniform(program, i);
    at[name] = gl.getUniformLocation(program, name);
  }
  return { program, at };
}

// Each point twice, for the two sides of the line, with the ends doubled so that every
// point has one before and one after it.
function mesh() {
  const bytes = Uint8Array.from(atob(wire.points), (c) => c.charCodeAt(0));
  const numbers = new Int16Array(bytes.buffer);
  const all = [];
  const order = [];
  let at = 0;
  const pieces = [];
  const lines = wire.counts.map((count, k) => {
    const points = Array.from({ length: count }, (_, i) => Array.from(numbers.subarray((at + i) * 3, (at + i) * 3 + 3), (v) => v / 3500));
    at += count;
    return { points, radius: k < wire.thick ? room.thick : room.thin };
  });
  // From the wall to the eye, because the edges are see-through.
  const depth = ({ points }) => points.reduce((sum, p) => sum + p[2], 0) / points.length;
  lines.sort((a, b) => depth(a) - depth(b));
  lines.forEach(({ points, radius }, k) => {
    const base = all.length / 4;
    for (const p of [points[0], ...points, points.at(-1)]) all.push(...p, radius, ...p, -radius);
    for (let i = 0; i < points.length - 1; i++) {
      const v = base + 2 * i;
      order.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      pieces.push(...points[i], radius, ...points[i + 1], radius, k % 4);
    }
  });
  return { points: new Float32Array(all), order: new Uint16Array(order), pieces: new Float32Array(pieces) };
}

/**
 * What a canvas of this shape shows: the middle and half the size of a part of the wall.
 * `free` says which part of the canvas is not for texts: from `left`, and down to `below`,
 * both from 0 to 1. The name is in the middle of it, as large as fits, with the wire above it.
 */
export function frame(width, height, lampX, { left, below }) {
  const shadow = -lampX * (room.shadow - 1);
  const shape = ((1 - left) * width) / height;
  const tall = shape < 1;
  const half = tall ? 5.2 : Math.max(5.8 * shape, 6.9);
  const all = half / (1 - left);
  const high = (all * height) / width;
  return [shadow * (tall ? 0.86 : shape < 1.45 ? 0.5 : 0.32) - all * left, room.floor - 0.35 + high * (1 - 2 * below), all, high];
}

/** Starts the drawing on a canvas, or returns nothing if the browser cannot do it. */
export function start(canvas) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power" });
  if (!gl) return;
  const ready = Object.fromEntries(Object.entries(programs).map(([name, source]) => [name, compile(gl, source)]));

  const full = gl.createVertexArray();
  gl.bindVertexArray(full);
  const corners = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const { points, order, pieces } = mesh();
  const lines = gl.createVertexArray();
  gl.bindVertexArray(lines);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
  for (const i of [0, 1, 2]) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 16, i * 32);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, order, gl.STATIC_DRAW);

  const bits = gl.createVertexArray();
  gl.bindVertexArray(bits);
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, pieces, gl.STATIC_DRAW);
  for (const [i, n, offset] of [[1, 4, 0], [2, 4, 16], [3, 1, 32]]) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, n, gl.FLOAT, false, 36, offset);
    gl.vertexAttribDivisor(i, 1);
  }

  // The shadow is soft, so fewer dots are enough for it.
  const shade = gl.createTexture();
  const shadeTarget = gl.createFramebuffer();
  let shadeSize = "";
  const fitShade = (w, h) => {
    if (shadeSize === `${w} ${h}`) return;
    shadeSize = `${w} ${h}`;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, shade);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, shade, 0);
  };

  // The random numbers for the plaster: always the same ones, so that the wall is.
  const dice = new Uint8Array(256 * 256 * 2);
  for (let i = 0, last = 20011; i < dice.length; i++) dice[i] = (last = (last * 48271) % 2147483647) >> 12;
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, 256, 256, 0, gl.RG, gl.UNSIGNED_BYTE, dice);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);

  const size = 1024;
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texStorage2D(gl.TEXTURE_2D, 11, gl.RGBA8, size, size);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const target = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, gl.getParameter(gl.TEXTURE_BINDING_2D), 0);
  gl.viewport(0, 0, size, size);
  gl.bindVertexArray(full);
  gl.useProgram(ready.plaster.program);
  gl.uniform1i(ready.plaster.at.dice, 2);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(target);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.useProgram(ready.wall.program);
  gl.uniform1i(ready.wall.at.shade, 1);

  const use = (name, values) => {
    const { program, at } = ready[name];
    gl.useProgram(program);
    for (const [key, value] of Object.entries(values)) {
      if (at[key]) Array.isArray(value) ? gl[`uniform${value.length}f`](at[key], ...value) : gl.uniform1f(at[key], value);
    }
  };

  /** Draws one picture. `inside` is 0 for the eye of the visitor and 1 for the place of the lamp. */
  function draw({ x, power = 1, size: lampSize = 0.1, inside = 0, free = { left: 0, below: 0.12 } }) {
    const { width, height } = canvas;
    const lamp = lampAt(x);
    const view = frame(width, height, x, free);
    const px = (2 * view[2]) / width;
    // Where the picture is not wide, the eye stays in the middle, so that the wire and the bulb are in it.
    const middle = view[0] + view[2] * free.left;
    const visitor = [((1 - free.left) * width) / height < 1.45 ? 0 : middle * 0.75 - x * 0.35, -0.6, 13];
    const eye = visitor.map((v, i) => v + (lamp[i] - v) * inside);
    const all = { view, lamp, eye, power, px };
    const [w, h] = [width, height].map((v) => Math.ceil(v / (v > 1200 ? 3 : 2)));
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadeTarget);
    fitShade(w, h);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    gl.bindVertexArray(bits);
    use("shadow", { ...all, size: lampSize });
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, pieces.length / 9);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(full);
    use("wall", all);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.bindVertexArray(lines);
    gl.enable(gl.DEPTH_TEST);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // From there the light is behind the eye, so all of the wire shines.
    use("wire", { ...all, size: 0, power: power * (1 + 1.7 * inside) });
    gl.drawElements(gl.TRIANGLES, order.length, gl.UNSIGNED_SHORT, 0);

    if (inside < 0.5) {
      gl.disable(gl.DEPTH_TEST);
      gl.bindVertexArray(full);
      const grow = eye[2] / (eye[2] - lamp[2]);
      const seen = [0, 1].map((i) => eye[i] + (lamp[i] - eye[i]) * grow);
      const away = [-x * 0.9, 9];
      const length = Math.hypot(...away);
      use("bulb", { ...all, centre: seen, up: away.map((v) => v / length), grow, show: 1 - inside * 2 });
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }
  return { draw, gl };
}
