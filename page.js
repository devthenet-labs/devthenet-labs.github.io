// What the visitor does with the lamp, and what the page then shows.
import { frame, lamps, room, start } from "./scene.js";

const root = document.documentElement;
const stage = document.querySelector(".room");
const canvas = stage.querySelector("canvas");
const controls = stage.querySelector(".controls");
const slider = controls.querySelector("input");
const status = controls.querySelector("[role=status]");
const button = (name) => controls.querySelector(`[data-do=${name}]`);
const shows = controls.querySelector("#shows");
const names = [...stage.querySelectorAll(".found")];
const label = stage.querySelector(".label");
const hint = stage.querySelector(".hint");
const calm = matchMedia("(prefers-reduced-motion: reduce)");

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (t) => t * t * (3 - 2 * t);

let scene;
let lamp = lamps[0]; // where the lamp is
let want = lamps[0]; // where it goes
let speed = 6; // how fast it follows
let inside = 0; // 1 when the eye is where the lamp is
let lookInside = false;
let swinging = !calm.matches;
let swing = { from: lamps[0], to: Math.min(1, lamps.length - 1), way: 1, since: -7 }; // the lamp by itself: from a place to a name
let current = -1; // the name in the shadow, or -1
let visible = true;
let wake = 0;
let last = 0;
let quality = 1;
let free = { left: 0, below: 0 }; // the part of the stage that is not for texts
let slow = [];

const nearest = (x) => lamps.reduce((best, l, i) => (Math.abs(l - x) < Math.abs(lamps[best] - x) ? i : best), 0);

function show(index) {
  if (index === current) return;
  current = index;
  hint.classList.toggle("on", index < 0);
  names.forEach((el, i) => el.classList.toggle("on", i === index));
  for (const way of label.querySelectorAll("a")) way.classList.toggle("on", way.dataset.name === names[index]?.dataset.name);
  if (!swinging) status.textContent = index >= 0 ? `The shadow spells ${names[index].dataset.name}.` : "";
}

function fit(best) {
  const { width, height } = stage.getBoundingClientRect();
  const dots = Math.min(devicePixelRatio, 2, Math.sqrt(3.2e6 / (width * height))) * (best ? Math.max(quality, 0.75) : quality);
  const [w, h] = [Math.round(width * dots), Math.round(height * dots)];
  if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
}

function draw(best) {
  fit(best);
  const near = clamp(1 - Math.abs(lamp - lamps[nearest(lamp)]) / 0.7, 0, 1) ** 2;
  // On its place the lamp is a little brighter, and as sharp as it can be.
  scene.draw({ x: lamp, size: 0.115 - 0.04 * near, power: 0.94 + 0.1 * near, inside: ease(inside), free });
}

// Fewer dots if the pictures come too slowly. If that does not help either, the lamp stays still.
function pace(ms) {
  slow.push(ms);
  if (slow.length < 14) return;
  const middle = slow.sort((a, b) => a - b)[7];
  slow = [];
  if (middle < 30) return;
  if (quality > 0.45) quality = Math.max(0.45, quality * (middle > 60 ? 0.6 : 0.78));
  else if (middle > 110) setSwing(false);
}

function step(now) {
  wake = 0;
  if (!visible || !scene) return;
  const dt = Math.min((now - last) / 1000, 0.25);
  if (last && now - last < 500) pace(now - last);
  last = now;
  if (swinging) {
    swing.since += dt;
    const long = 11;
    const part = clamp(swing.since / long, 0, 1);
    want = lamp = swing.from + (lamps[swing.to] - swing.from) * ease(part);
    if (swing.since > long) {
      // It stays on each name for long enough to read what is said about it.
      const way = lamps[swing.to + swing.way] === undefined ? -swing.way : swing.way;
      swing = { from: lamps[swing.to], to: lamps[swing.to + way] === undefined ? swing.to : swing.to + way, way, since: -10 };
    }
    slider.value = place(lamp);
  } else {
    lamp += (want - lamp) * (calm.matches ? 1 : 1 - Math.exp(-dt * speed));
    if (Math.abs(want - lamp) < 0.0015) lamp = want;
  }
  const goal = lookInside ? 1 : 0;
  inside = calm.matches ? goal : inside + clamp(goal - inside, -dt / 1.6, dt / 1.6);
  const at = nearest(lamp);
  const off = Math.abs(lamp - lamps[at]);
  show(off < 0.2 || (at === current && off < 0.4) ? at : -1);
  say();
  const resting = !swinging && lamp === want && inside === goal;
  draw(resting);
  if (resting) last = 0;
  else run();
}

function run() {
  if (!wake && visible && scene) wake = requestAnimationFrame(step);
}

const place = (x) => Math.round(((x / room.reach + 1) / 2) * 1000);
const fromPlace = (v) => (v / 1000) * 2 * room.reach - room.reach;

// The slider says in words what there is to see.
function say() {
  const at = nearest(lamp);
  const name = (i) => names[i].dataset.name;
  const next = lamps[at + Math.sign(lamp - lamps[at])] === undefined ? at : at + Math.sign(lamp - lamps[at]);
  // So far from its place a name can still be made out.
  const almost = Math.abs(lamp - lamps[at]) < 1.4 || next === at;
  const text = current >= 0 ? `The shadow spells ${name(current)}` : almost ? `The shadow almost spells ${name(at)}` : `Between ${name(Math.min(at, next))} and ${name(Math.max(at, next))}`;
  if (shows.textContent === text) return;
  shows.textContent = text;
  slider.setAttribute("aria-valuetext", text);
}

function setSwing(on) {
  swinging = on;
  status.textContent = on ? "The lamp swings by itself." : "";
  button("swing").firstChild.data = on ? "Stop" : "Swing";
  if (on) {
    // From where it is to the next name on the right, or back from the last one.
    const right = lamps.findIndex((l) => l > lamp + 0.05);
    const to = right < 0 ? Math.max(0, lamps.length - 2) : right;
    swing = { from: lamp, to, way: right < 0 ? -1 : 1, since: -0.4 };
  }
  run();
}

/** Moves the lamp to x. Close to a name, it falls into its place. */
function move(x, pull = 0.17) {
  if (swinging) setSwing(false);
  const at = nearest(x);
  want = clamp(Math.abs(x - lamps[at]) < pull ? lamps[at] : x, -room.reach, room.reach);
  slider.value = place(want);
  speed = 7;
  run();
}

// The bulb is nearer than the wall, so it is seen further out than it is.
function under(event) {
  const box = canvas.getBoundingClientRect();
  const [, , half] = frame(box.width, box.height, 0, free);
  const seen = ((event.clientX - box.left) / box.width - 0.5 - free.left / 2) * 2 * half;
  return clamp(seen / 1.42, -room.reach, room.reach);
}

let held = false;
stage.addEventListener("pointerdown", (event) => {
  if (event.target !== canvas || event.button) return;
  held = true;
  move(under(event));
});
addEventListener("pointermove", (event) => {
  if (held || (event.pointerType === "mouse" && event.target === canvas && !calm.matches && !lookInside)) move(under(event));
}, { passive: true });
for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => (held = false));

slider.addEventListener("input", () => move(fromPlace(slider.value), 0.09));
// With the keys, a name must not hold the lamp back: each press goes on.
slider.addEventListener("keydown", (event) => {
  const way = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -4, PageUp: 4 }[event.key];
  if (!way) return;
  event.preventDefault();
  const to = clamp(want + way * 0.2, -room.reach, room.reach);
  const passed = lamps.find((l) => l !== want && (l - want) * (l - to) <= 0);
  move(passed ?? to, 0.05);
});

button("next").addEventListener("click", () => {
  const at = nearest(want);
  move(lamps[current >= 0 || Math.abs(want - lamps[at]) < 0.05 ? (at + 1) % lamps.length : at]);
  speed = 1.9;
});
button("inside").addEventListener("click", () => {
  lookInside = !lookInside;
  button("inside").setAttribute("aria-pressed", String(lookInside));
  if (lookInside && swinging) setSwing(false);
  if (lookInside && current < 0) move(lamps[nearest(want)], 9);
  run();
});
button("swing").addEventListener("click", () => {
  if (!swinging && lookInside) button("inside").click();
  setSwing(!swinging);
});
calm.addEventListener("change", () => calm.matches && setSwing(false));

function setVisible(on) {
  visible = on && !document.hidden;
  last = 0;
  slow = [];
  run();
}
let onScreen = true;
new IntersectionObserver(([entry]) => setVisible((onScreen = entry.isIntersecting))).observe(stage);
document.addEventListener("visibilitychange", () => setVisible(onScreen));
// The texts are beside the wire on a wide screen and under it on a tall one.
function measure() {
  const all = stage.getBoundingClientRect();
  const [text, form] = [label, controls].map((el) => el.getBoundingClientRect());
  const beside = form.left >= text.right;
  free = {
    left: beside ? (text.right - all.left + Math.min(56, all.width * 0.035)) / all.width : 0,
    below: (all.bottom - (beside ? form.top - 14 : text.top - 40)) / all.height,
  };
  run();
}
new ResizeObserver(measure).observe(stage);
document.fonts.ready.then(measure);

function begin() {
  try {
    scene = start(canvas);
  } catch (error) {
    console.warn("The lamp cannot be moved here.", error);
  }
  root.dataset.mode = scene ? "webgl" : "still";
  canvas.hidden = !scene;
  if (!scene) return;
  controls.hidden = false;
  measure();
  button("swing").firstChild.data = swinging ? "Stop" : "Swing";
  show(0);
  run();
}
canvas.addEventListener("webglcontextlost", (event) => {
  event.preventDefault();
  scene = undefined;
  root.dataset.mode = "still";
  canvas.hidden = true;
});
canvas.addEventListener("webglcontextrestored", begin);
begin();

/** For the test: which part of the wall is in the picture now, and where the lamp is. */
export const now = () => ({ view: frame(canvas.width, canvas.height, lamp, free), lamp, swinging });
