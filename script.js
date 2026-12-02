// ---------- Layout constants (virtual 1600x900 scene) ----------
const W = 1600, H = 900;
const WELL = { x: 1180, y: 600 };      // zoom target / well rim centre
const ZOOM = 3;

const stage = document.getElementById('stage');
const wishBtn = document.getElementById('wishBtn');
const newWishBtn = document.getElementById('newWish');
const connectBtn = document.getElementById('connect');
const statusEl = document.getElementById('status');
const debugEl = document.getElementById('debug');

let armed = false;     // true between "Make A Wish" and the coin drop
let writer = null;     // serial writer (null when no hardware connected)
const send = cmd => { if (writer) writer.write(cmd + '\n'); };
const rnd = (a, b) => a + Math.random() * (b - a);

// ---------- Zoom ----------
function zoomToWell() {
  const vw = innerWidth, vh = innerHeight;
  const w = Math.max(vw, vh * 16 / 9), h = Math.max(vh, vw * 9 / 16);
  const left = (vw - w) / 2, top = (vh - h) / 2;
  const tx = vw / 2 - left - ZOOM * (WELL.x / W) * w;
  const ty = vh / 2 - top - ZOOM * (WELL.y / H) * h;
  stage.style.transform = `translate(${tx}px, ${ty}px) scale(${ZOOM})`;
  document.body.classList.add('zoomed');
}
function zoomOut() {
  stage.style.transform = 'none';
  document.body.classList.remove('zoomed');
}
addEventListener('resize', () => { if (document.body.classList.contains('zoomed')) zoomToWell(); });

// ---------- Wish flow ----------
let timers = [];
const later = (fn, ms) => timers.push(setTimeout(fn, ms));

function clearWishVisuals() {
  timers.forEach(clearTimeout); timers = [];
  orb = null; sparks = [];
  fadeConstellation();
  newWishBtn.hidden = true;
  document.body.classList.remove('wished');
}
function startWish() {
  clearWishVisuals();                // always start from a clean state
  armed = true;
  statusEl.textContent = 'Close your eyes...';
  zoomToWell();
  send('ARM');                       // firmware tares and starts listening
  if (writer) later(() => { if (armed && !gotArmed) statusEl.textContent = 'The well did not answer. Check the connection / firmware'; }, 3000);
  gotArmed = false;
  if (!writer) later(() => { if (armed) statusEl.textContent = 'Drop your coin into the well'; }, 1500);
}
let gotArmed = false;
function onArmed() {
  gotArmed = true;
  if (armed) statusEl.textContent = 'Drop your coin into the well';
}
function onCoin() {
  if (!armed) return;                // ignore anything before the user is ready
  armed = false;
  document.body.classList.add('wished');
  statusEl.textContent = 'Your wish rises to the stars...';
  wellRipples();
  later(zoomOut, 700);               // pull back to watch the sky
  later(launchOrb, 1100);
}
function onWishComplete() {
  statusEl.textContent = 'Your wish has been sent to the universe';
  newWishBtn.hidden = false;
}
function onReady() {
  armed = false;
  debugEl.textContent = '';
  clearWishVisuals();
  statusEl.textContent = 'Make a wish when you are ready';
  zoomOut();
}
wishBtn.disabled = false;
wishBtn.addEventListener('click', startWish);
newWishBtn.addEventListener('click', () => { send('RESET'); onReady(); });  // don't wait for the reply
statusEl.textContent = 'Make a wish when you are ready';
// Handy for testing without hardware: press "c" to simulate a coin drop.
addEventListener('keydown', e => { if (e.key === 'c') onCoin(); });

// ---------- Web Serial (ESP32) ----------
async function connect() {
  if (!('serial' in navigator)) {
    statusEl.textContent = 'Web Serial not supported. Use Chrome or Edge.';
    return;
  }
  const port = await navigator.serial.requestPort();
  await port.open({ baudRate: 115200 });
  const encoder = new TextEncoderStream();
  encoder.readable.pipeTo(port.writable);
  writer = encoder.writable.getWriter();
  connectBtn.hidden = true;
  readLoop(port);
  send('PING');
  debugEl.textContent = 'connected, checking firmware...';
  setTimeout(() => { if (!fwOk) debugEl.textContent = 'connected, but no reply: upload the new firmware (close this page first)'; }, 2000);
}
async function readLoop(port) {
  const decoder = new TextDecoderStream();
  port.readable.pipeTo(decoder.writable);
  const reader = decoder.readable.getReader();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let i;
    while ((i = buffer.indexOf('\n')) >= 0) {
      handleMessage(buffer.slice(0, i).trim());
      buffer = buffer.slice(i + 1);
    }
  }
}
let fwOk = false;
function handleMessage(msg) {
  if (msg === 'FW,2') { fwOk = true; debugEl.textContent = 'firmware OK'; return; }
  if (!msg.startsWith('W,')) debugEl.textContent = `well says: ${msg}`;
  if (msg.startsWith('W,')) {
    const [, d, th] = msg.split(',');
    debugEl.textContent = `signal ${d} / needs ±${th}`;
    return;
  }
  if (msg === 'ERR,HX711') {
    gotArmed = true;
    statusEl.textContent = 'The scale is not responding. Check the HX711 wiring';
    return;
  }
  if (msg === 'COIN') onCoin();
  else if (msg === 'ARMED') onArmed();
  // 'READY' needs no action: the page resets itself when the button is clicked
}
connectBtn.addEventListener('click', connect);

// ---------- Canvas effects (always animating, even while zoomed) ----------
const canvas = document.getElementById('fx');
const ctx = canvas.getContext('2d');
function sizeCanvas() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = stage.offsetWidth * dpr;
  canvas.height = stage.offsetHeight * dpr;
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
}
sizeCanvas();
addEventListener('resize', sizeCanvas);

const stars = Array.from({ length: 140 }, () => ({
  x: rnd(0, W), y: rnd(0, 430), r: rnd(.6, 2), p: rnd(0, 6.28), s: rnd(.6, 2.2),
}));

// Fireflies: some roam the whole scene, some stay around the well so the zoomed view is alive.
const WIDE = { x0: 0, x1: W, y0: 90, y1: 890 };
const NEAR = { x0: 930, x1: 1430, y0: 400, y1: 780 };
const mkFly = z => ({
  z, x: rnd(z.x0, z.x1), y: rnd(z.y0, z.y1), vx: rnd(-.25, .25), vy: rnd(-.25, .25),
  r: rnd(1.2, 3), p: rnd(0, 6.28),
});
const flies = [
  ...Array.from({ length: 50 }, () => mkFly(WIDE)),
  ...Array.from({ length: 28 }, () => mkFly(NEAR)),
];

// Butterflies: waypoint-steered. Big + small, wide-roaming + well-hovering.
const mkButterfly = (zone, size, hue) => {
  const b = { zone, size, hue, p: rnd(0, 6.28), sp: rnd(.5, 1.1) * (size < 8 ? 1.2 : 1), x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0 };
  b.x = rnd(zone.x0, zone.x1); b.y = rnd(zone.y0, zone.y1);
  pickTarget(b);
  return b;
};
function pickTarget(b) { b.tx = rnd(b.zone.x0, b.zone.x1); b.ty = rnd(b.zone.y0, b.zone.y1); }
const FLY_WIDE = { x0: 60, x1: 1540, y0: 360, y1: 840 };
const FLY_NEAR = { x0: 980, x1: 1400, y0: 440, y1: 720 };
const hues = [190, 300, 260, 50];
const butterflies = [];
for (let i = 0; i < 6; i++) butterflies.push(mkButterfly(i < 3 ? FLY_WIDE : FLY_NEAR, rnd(9, 15), hues[i % 4]));
for (let i = 0; i < 12; i++) butterflies.push(mkButterfly(i < 6 ? FLY_WIDE : FLY_NEAR, rnd(4, 7), hues[(i + 1) % 4]));

let ripples = [];
function addRipple(x, y, max = 90, delay = 0, w = 1) { ripples.push({ x, y, max, t: -delay, w }); }
function wellRipples() {
  for (let i = 0; i < 4; i++) addRipple(WELL.x, WELL.y + 2, 70, i * .25, 1.4);
  for (let i = 0; i < 3; i++) addRipple(WELL.x, WELL.y + 70, 200, .2 + i * .35, 1.2);
}

// --- Wish orb, sparks, constellation ---
let orb = null;            // {t0}
let sparks = [];
let cons = null;           // {pts, born, fade}
const P0 = { x: WELL.x, y: WELL.y }, PC = { x: 1290, y: 380 }, P2 = { x: 1130, y: 170 };
const ORB_MS = 3200;

function launchOrb() { orb = { t0: performance.now() }; }
function bez(t) {
  const u = 1 - t;
  return {
    x: u * u * P0.x + 2 * u * t * PC.x + t * t * P2.x,
    y: u * u * P0.y + 2 * u * t * PC.y + t * t * P2.y,
  };
}
function burst(x, y) {
  for (let i = 0; i < 70; i++) {
    const a = rnd(0, 6.28), s = rnd(40, 220);
    sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, d: rnd(.5, 1.2), r: rnd(1, 3), h: rnd(40, 300) });
  }
}
function makeConstellation() {
  const n = 7, pts = [];
  for (let i = 0; i < n; i++) {
    pts.push({ x: 1130 + (i - (n - 1) / 2) * rnd(40, 60) + rnd(-20, 20), y: 170 + rnd(-90, 90), r: rnd(2.5, 4.5) });
  }
  pts.sort((a, b) => a.x - b.x);
  cons = { pts, born: performance.now(), fade: null };
}
function fadeConstellation() { if (cons) cons.fade = performance.now(); }

function drawOrb(now, dt) {
  if (!orb) return;
  const t = Math.min((now - orb.t0) / ORB_MS, 1);
  const e = t * t * (3 - 2 * t);
  const p = bez(e);
  // trail
  for (let i = 0; i < 2; i++) sparks.push({ x: p.x + rnd(-6, 6), y: p.y + rnd(-6, 6), vx: rnd(-15, 15), vy: rnd(10, 40), life: 1, d: rnd(.6, 1.2), r: rnd(1, 2.4), h: rnd(190, 300) });
  const r = 16 + 4 * Math.sin(now / 90);
  const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(.25, 'rgba(200,220,255,.85)');
  g.addColorStop(1, 'rgba(140,160,255,0)');
  ctx.globalAlpha = 1; ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(p.x, p.y, r * 3.2, 0, 6.28); ctx.fill();
  if (t >= 1) {
    orb = null;
    burst(P2.x, P2.y);
    makeConstellation();
    later(onWishComplete, 1800);
  }
}
function drawSparks(dt) {
  sparks = sparks.filter(s => s.life > 0);
  for (const s of sparks) {
    s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= .985; s.vy *= .985;
    s.life -= dt / s.d;
    ctx.globalAlpha = Math.max(0, s.life);
    ctx.fillStyle = `hsl(${s.h} 100% 85%)`;
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.28); ctx.fill();
  }
}
function drawConstellation(now) {
  if (!cons) return;
  let master = 1;
  if (cons.fade) {
    master = 1 - (now - cons.fade) / 1500;
    if (master <= 0) { cons = null; return; }
  }
  const age = (now - cons.born) / 1000;
  ctx.strokeStyle = '#dfe6ff'; ctx.lineWidth = 1.4;
  cons.pts.forEach((p, i) => {
    const a = Math.min(Math.max((age - i * .25) / .5, 0), 1);
    if (a <= 0) return;
    if (i > 0) {
      const q = cons.pts[i - 1];
      ctx.globalAlpha = .6 * a * master;
      ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(q.x + (p.x - q.x) * a, q.y + (p.y - q.y) * a); ctx.stroke();
    }
    const tw = .75 + .25 * Math.sin(now / 400 + i * 2);
    const R = p.r * 5;
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, R);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.3, 'rgba(210,225,255,.6)'); g.addColorStop(1, 'rgba(180,200,255,0)');
    ctx.globalAlpha = a * master * tw; ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, 6.28); ctx.fill();
  });
}

// --- Ambient drawing ---
function drawStar(s, t) {
  ctx.globalAlpha = Math.max(.1, .45 + .55 * Math.sin(t * s.s + s.p));
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.28); ctx.fill();
}
function drawFly(f, t) {
  const z = f.z;
  f.x += f.vx + Math.sin(t + f.p) * .15;
  f.y += f.vy + Math.cos(t * .8 + f.p) * .15;
  if (f.x < z.x0) f.x = z.x1; if (f.x > z.x1) f.x = z.x0;
  if (f.y < z.y0) f.y = z.y1; if (f.y > z.y1) f.y = z.y0;
  const a = .5 + .5 * Math.sin(t * 1.6 + f.p);
  const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 6);
  g.addColorStop(0, `rgba(255,235,160,${.9 * a})`);
  g.addColorStop(1, 'rgba(255,235,160,0)');
  ctx.globalAlpha = 1; ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(f.x, f.y, f.r * 6, 0, 6.28); ctx.fill();
}
function drawButterfly(b, t, dt) {
  const dx = b.tx - b.x, dy = b.ty - b.y, d = Math.hypot(dx, dy);
  if (d < 40) pickTarget(b);
  const spd = b.sp * 60;
  b.vx += ((dx / d) * spd - b.vx) * dt * 1.2 + Math.sin(t * 3 + b.p) * dt * 40;
  b.vy += ((dy / d) * spd - b.vy) * dt * 1.2 + Math.cos(t * 2.3 + b.p) * dt * 40;
  b.x += b.vx * dt; b.y += b.vy * dt;
  const flap = Math.abs(Math.sin(t * 8 + b.p));
  const wing = b.size * (.25 + .75 * flap);
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.globalAlpha = .9;
  ctx.shadowColor = `hsl(${b.hue} 100% 75%)`; ctx.shadowBlur = 12;
  ctx.fillStyle = `hsla(${b.hue} 100% 82% / .85)`;
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.ellipse(side * wing * .6, -b.size * .2, wing, b.size * .6, side * .5, 0, 6.28); ctx.fill();
    ctx.beginPath(); ctx.ellipse(side * wing * .45, b.size * .35, wing * .7, b.size * .4, -side * .4, 0, 6.28); ctx.fill();
  }
  ctx.restore();
}
function drawRipples(dt) {
  ripples = ripples.filter(r => r.t < 1);
  for (const r of ripples) {
    r.t += dt * .45;
    if (r.t < 0) continue;
    const rad = r.max * (1 - Math.pow(1 - r.t, 2));
    ctx.globalAlpha = (1 - r.t) * .7;
    ctx.strokeStyle = '#e4eaff'; ctx.lineWidth = 1.6 * r.w;
    ctx.beginPath(); ctx.ellipse(r.x, r.y, rad, rad * .28, 0, 0, 6.28); ctx.stroke();
  }
}

let last = performance.now(), nextAmbient = 0, nextNear = 0;
function frame(now) {
  const dt = Math.min((now - last) / 1000, .05); last = now;
  const t = now / 1000;
  ctx.clearRect(0, 0, W, H);
  stars.forEach(s => drawStar(s, t));
  if ((nextAmbient -= dt) <= 0) { addRipple(rnd(150, 1450), rnd(540, 880), rnd(40, 90)); nextAmbient = rnd(.8, 2); }
  if ((nextNear -= dt) <= 0) { addRipple(rnd(1000, 1380), rnd(650, 790), rnd(30, 70)); nextNear = rnd(.6, 1.4); }
  drawRipples(dt);
  flies.forEach(f => drawFly(f, t));
  butterflies.forEach(b => drawButterfly(b, t, dt));
  drawConstellation(now);
  drawSparks(dt);
  drawOrb(now, dt);
  ctx.globalAlpha = 1;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
