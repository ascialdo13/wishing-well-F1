// ---------- Layout constants (matches assets/scene.jpg: 1376x768) ----------
const W = 1376, H = 768;
const WELL_WATER = { x: 1145, y: 434 }; // glowing blue water surface inside the well rim
const WELL_BTN   = { x: 1140, y: 572 }; // "Make A Wish" button anchor beneath the stone well
const WELL_CAM   = { x: 1032, y: 384 }; // exact center of the 2x HD close-up rect (688,192,688,384)
const ZOOM = 2.0;
const ZOOM_MS = 1350;                   // snappy, smooth camera glide

const bgEl = document.getElementById('bg');
const closeupEl = document.getElementById('closeup');
const wishBtn = document.getElementById('wishBtn');
const newWishBtn = document.getElementById('newWish');
const connectBtn = document.getElementById('connect');
const musicBtn = document.getElementById('musicBtn');
const bgm = document.getElementById('bgm');
const statusEl = document.getElementById('status');
const debugEl = document.getElementById('debug');

let armed = false;     // true between "Make A Wish" and the coin drop
let writer = null;     // serial writer (null when no hardware connected)
let wellGlowTarget = 0;
let wellGlow = 0;      // 0 = ambient, 1 = bright blue wish illumination
const send = cmd => {
  if (!writer) return;
  try { writer.write(cmd + '\n').catch(() => {}); } catch {}
};
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = t => (t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

// ---------- Soft background music ----------
const MUSIC_VOL = 0.22; // low ambient level so it never overpowers the well's chime
let musicWanted = true;
let fadeTimer = null;

function fadeBgmTo(target, ms, pauseAfter = false) {
  clearInterval(fadeTimer);
  const start = bgm.volume;
  const t0 = performance.now();
  fadeTimer = setInterval(() => {
    const p = clamp((performance.now() - t0) / ms, 0, 1);
    bgm.volume = lerp(start, target, p);
    if (p >= 1) {
      clearInterval(fadeTimer);
      if (pauseAfter) bgm.pause();
    }
  }, 30);
}
function updateMusicLabel(on) {
  musicBtn.textContent = on ? 'Music: On' : 'Music: Off';
  musicBtn.setAttribute('aria-pressed', String(on));
}
async function startMusic() {
  if (!musicWanted) return;
  bgm.volume = 0;
  try {
    await bgm.play();
    fadeBgmTo(MUSIC_VOL, 1800);
    updateMusicLabel(true);
  } catch {
    // Browser blocked autoplay; will fade in on the first click/keypress.
    updateMusicLabel(false);
  }
}
function stopMusic() {
  fadeBgmTo(0, 450, true);
  updateMusicLabel(false);
}
musicBtn.addEventListener('click', e => {
  e.stopPropagation();
  if (bgm.paused) {
    musicWanted = true;
    startMusic();
  } else {
    musicWanted = false;
    stopMusic();
  }
});
// Fade in softly on the user's first interaction if autoplay was blocked
const unlockAudio = () => {
  if (musicWanted && bgm.paused) startMusic();
};
addEventListener('pointerdown', unlockAudio, { once: true });
addEventListener('keydown', unlockAudio, { once: true });
startMusic();

// ---------- GPU-composited background + synced canvas camera ----------
let camFrom = 0, camTo = 0, camStart = 0, camT = 0;
function setCameraTarget(target) {
  camFrom = camT;
  camTo = target;
  camStart = performance.now();
}
function zoomToWell() {
  setCameraTarget(1);
  document.body.classList.add('zoomed');
}
function zoomOut() {
  setCameraTarget(0);
  document.body.classList.remove('zoomed');
}

// ---------- Wish flow ----------
const WISH_PHRASES = [
  'Your wish rises to meet the stars...',
  'The night sky has heard your whisper.',
  'A new star is born from your wish.',
  'The universe is listening...',
  'Carried by starlight into the cosmos.',
  'May your wish bloom beneath the moonlight.',
  'The well has sent your dream to the heavens.',
  'Written in stardust across the night sky.',
  'Magic is already on its way to you.',
  'Your wish now shines among the constellations.',
];
let lastPhraseIndex = -1;
function nextWishPhrase() {
  let i;
  do { i = Math.floor(Math.random() * WISH_PHRASES.length); } while (i === lastPhraseIndex);
  lastPhraseIndex = i;
  return WISH_PHRASES[i];
}

let timers = [];
const later = (fn, ms) => timers.push(setTimeout(fn, ms));

function clearWishVisuals() {
  timers.forEach(clearTimeout); timers = [];
  orb = null; sparks = [];
  wellGlowTarget = 0;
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
  if (!writer) later(() => { if (armed) statusEl.textContent = 'Close your eyes and make a wish!'; }, 1200);
}
let gotArmed = false;
function onArmed() {
  gotArmed = true;
  if (armed) statusEl.textContent = 'Close your eyes and make a wish!';
}
function onCoin() {
  if (!armed) return;                // ignore anything before the user is ready
  armed = false;
  wellGlowTarget = 1;
  document.body.classList.add('wished');
  statusEl.textContent = nextWishPhrase();
  wellRipples();
  later(zoomOut, 700);               // pull back to watch the sky
  later(launchOrb, 1000);
}
function onWishComplete() {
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
let hbTimer = null;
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
  clearInterval(hbTimer);
  hbTimer = setInterval(() => send('HB'), 2000);
  debugEl.textContent = 'connected, checking firmware...';
  setTimeout(() => { if (!fwOk) debugEl.textContent = 'connected, but no reply: upload the new firmware (close this page first)'; }, 2000);
}
// Tell the ESP32 to turn off the LED immediately when the tab is closed
const shutdownWell = () => send('RESET');
addEventListener('pagehide', shutdownWell);
addEventListener('beforeunload', shutdownWell);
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
}
connectBtn.addEventListener('click', connect);

// ---------- Canvas setup & pre-rendered glow sprites (fast 60fps) ----------
const canvas = document.getElementById('fx');
const ctx = canvas.getContext('2d');
let vw = innerWidth, vh = innerHeight, dpr = 1, baseScale = 1;

function makeGlowSprite(inner, mid, outer) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.35, mid);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}
const warmSprite = makeGlowSprite('rgba(255,242,190,1)', 'rgba(255,205,115,0.4)', 'rgba(255,205,115,0)');
const coolSprite = makeGlowSprite('rgba(232,242,255,1)', 'rgba(160,195,255,0.38)', 'rgba(160,195,255,0)');
const mistSprite = makeGlowSprite('rgba(215,222,255,0.85)', 'rgba(210,218,255,0.35)', 'rgba(210,218,255,0)');

function applyBgTransform(camX, camY, camZoom) {
  const cssScale = camZoom / ZOOM; // 0.5 zoomed out -> 1.0 zoomed in (native 1:1 sharpness)
  const tx = vw / 2 - camX * baseScale * camZoom;
  const ty = vh / 2 - camY * baseScale * camZoom;
  bgEl.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${cssScale})`;
  closeupEl.style.opacity = clamp((camT - 0.1) / 0.7, 0, 1).toFixed(3);
}

function sizeCanvas() {
  vw = innerWidth;
  vh = innerHeight;
  dpr = Math.min(devicePixelRatio || 1, 1.5);
  canvas.width = Math.round(vw * dpr);
  canvas.height = Math.round(vh * dpr);
  baseScale = Math.max(vw / W, vh / H);
  // Pre-size .bg to 2x viewport-cover so zoomed-in scale is 1.0 (zero GPU blur)
  bgEl.style.width = `${W * baseScale * ZOOM}px`;
  bgEl.style.height = `${H * baseScale * ZOOM}px`;
  // Keep "Make A Wish" button locked beneath the wishing well
  wishBtn.style.left = `${vw / 2 + (WELL_BTN.x - W / 2) * baseScale}px`;
  wishBtn.style.top  = `${vh / 2 + (WELL_BTN.y - H / 2) * baseScale}px`;
}
sizeCanvas();
addEventListener('resize', sizeCanvas);

// Twinkling sky stars
const stars = Array.from({ length: 100 }, () => ({
  x: rnd(300, 1120), y: rnd(12, 310), r: rnd(.6, 1.8), p: rnd(0, 6.28), s: rnd(.7, 2.4),
  flare: Math.random() < 0.14,
}));

// Drifting pond mist wisps
const mists = Array.from({ length: 6 }, (_, i) => ({
  x: rnd(180, 1080), y: rnd(350, 412), rx: rnd(150, 250), ry: rnd(22, 40),
  vx: rnd(4, 9) * (i % 2 ? 1 : -1), a: rnd(.06, .12), p: rnd(0, 6.28),
}));

// Shimmering moon-reflection glints on the pond surface
const glints = Array.from({ length: 20 }, (_, i) => {
  const frac = i / 19;
  return {
    x: 678 + rnd(-16, 16) * (0.4 + frac),
    y: 394 + frac * 245,
    w: rnd(18, 48) * (0.5 + frac * 0.9),
    p: rnd(0, 6.28),
    s: rnd(1.1, 2.4),
    a: rnd(.14, .28) * (1 - frac * 0.45),
  };
});

// Subtle flickering glow on the two fairy lanterns
const lanterns = [
  { x: 78, y: 608, r: 46, p: 0.4 },
  { x: 130, y: 628, r: 44, p: 2.3 },
];

// Fireflies & floating magic motes (wide pond + near well)
const WIDE = { x0: 20, x1: W - 20, y0: 90, y1: H - 20 };
const NEAR = { x0: 840, x1: 1350, y0: 210, y1: 570 };
const mkFly = z => ({
  z, x: rnd(z.x0, z.x1), y: rnd(z.y0, z.y1), vx: rnd(-.22, .22), vy: rnd(-.2, .2),
  r: rnd(1.2, 2.8), p: rnd(0, 6.28), warm: Math.random() < 0.72,
});
const flies = [
  ...Array.from({ length: 44 }, () => mkFly(WIDE)),
  ...Array.from({ length: 26 }, () => mkFly(NEAR)),
];

// Butterflies (fast glow without shadowBlur)
const FLY_WIDE = { x0: 70, x1: 1280, y0: 300, y1: 710 };
const FLY_NEAR = { x0: 800, x1: 1320, y0: 220, y1: 530 };
const hues = [195, 295, 240, 48];
function pickTarget(b) { b.tx = rnd(b.zone.x0, b.zone.x1); b.ty = rnd(b.zone.y0, b.zone.y1); }
const mkButterfly = (zone, size, hue) => {
  const b = {
    zone, size, hue, p: rnd(0, 6.28), sp: rnd(.45, 1.0) * (size < 7 ? 1.2 : 1),
    x: rnd(zone.x0, zone.x1), y: rnd(zone.y0, zone.y1), vx: 0, vy: 0, tx: 0, ty: 0,
  };
  pickTarget(b);
  return b;
};
const butterflies = [
  ...Array.from({ length: 6 }, (_, i) => mkButterfly(i < 3 ? FLY_WIDE : FLY_NEAR, rnd(8, 12.5), hues[i % 4])),
  ...Array.from({ length: 12 }, (_, i) => mkButterfly(i < 6 ? FLY_WIDE : FLY_NEAR, rnd(3.8, 6.2), hues[(i + 1) % 4])),
];

// Water ripples
let ripples = [];
function addRipple(x, y, max = 70, delay = 0, w = 1, tint = '#dfeaff') {
  ripples.push({ x, y, max, t: -delay, w, tint });
}
function wellRipples() {
  for (let i = 0; i < 4; i++) addRipple(WELL_WATER.x, WELL_WATER.y, 58, i * .22, 1.5, '#bfe6ff');
  for (let i = 0; i < 2; i++) addRipple(920, 560, 120, .35 + i * .35, 1.1, '#dce8ff');
}

// --- Wish orb, sparks, constellation ---
let orb = null;
let sparks = [];
let cons = null;
const P0 = { x: WELL_WATER.x, y: WELL_WATER.y };
const PC = { x: 1120, y: 240 };
const P2 = { x: 940, y: 140 };
const ORB_MS = 3000;

function launchOrb() { orb = { t0: performance.now() }; }
function bez(t) {
  const u = 1 - t;
  return {
    x: u * u * P0.x + 2 * u * t * PC.x + t * t * P2.x,
    y: u * u * P0.y + 2 * u * t * PC.y + t * t * P2.y,
  };
}
function burst(x, y) {
  for (let i = 0; i < 75; i++) {
    const a = rnd(0, 6.28), s = rnd(30, 195);
    sparks.push({
      x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      life: 1, d: rnd(.55, 1.35), r: rnd(.9, 2.6),
      h: Math.random() < 0.35 ? rnd(40, 60) : rnd(195, 290),
    });
  }
}
function makeConstellation() {
  const n = 7, pts = [];
  for (let i = 0; i < n; i++) {
    pts.push({
      x: 935 + (i - (n - 1) / 2) * rnd(32, 48) + rnd(-14, 14),
      y: 135 + rnd(-65, 65),
      r: rnd(2.2, 3.8),
    });
  }
  pts.sort((a, b) => a.x - b.x);
  cons = { pts, born: performance.now(), fade: null };
}
function fadeConstellation() { if (cons) cons.fade = performance.now(); }

function drawMist(t, dt) {
  for (const m of mists) {
    m.x += m.vx * dt;
    if (m.x > 1180) m.x = 120;
    if (m.x < 100) m.x = 1160;
    ctx.globalAlpha = m.a * (0.75 + 0.25 * Math.sin(t * 0.4 + m.p));
    ctx.drawImage(mistSprite, m.x - m.rx, m.y - m.ry, m.rx * 2, m.ry * 2);
  }
}

function drawWaterGlints(t) {
  ctx.fillStyle = '#f2f5ff';
  for (const g of glints) {
    const wave = Math.sin(t * g.s + g.p);
    const alpha = g.a * (0.45 + 0.55 * wave);
    if (alpha <= 0.03) continue;
    const x = g.x + Math.sin(t * 0.9 + g.p) * 5;
    const w = g.w * (0.85 + 0.25 * wave);
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.ellipse(x, g.y, w, 1.4, 0, 0, 6.28);
    ctx.fill();
  }
}

function drawLanternsAndWellGlow(t, dt) {
  wellGlow += (wellGlowTarget - wellGlow) * Math.min(1, dt * 3.5);
  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  for (const l of lanterns) {
    ctx.globalAlpha = 0.26 + 0.09 * Math.sin(t * 4.2 + l.p) + 0.04 * Math.sin(t * 9.7 + l.p * 2);
    ctx.drawImage(warmSprite, l.x - l.r, l.y - l.r, l.r * 2, l.r * 2);
  }

  const strength = 0.28 + 0.1 * Math.sin(t * 2.2) + wellGlow * 0.65;
  const rx = 74 + wellGlow * 36;
  ctx.save();
  ctx.translate(WELL_WATER.x, WELL_WATER.y);
  ctx.scale(1, 0.42);
  ctx.globalAlpha = Math.min(1, strength);
  ctx.drawImage(coolSprite, -rx, -rx, rx * 2, rx * 2);
  ctx.restore();

  if (wellGlow > 0.02) {
    ctx.globalAlpha = wellGlow * 0.45;
    ctx.drawImage(coolSprite, WELL_WATER.x - 95, WELL_WATER.y - 119, 190, 190);
  }
  ctx.restore();
}

function drawOrb(now) {
  if (!orb) return;
  const t = Math.min((now - orb.t0) / ORB_MS, 1);
  const e = t * t * (3 - 2 * t);
  const p = bez(e);
  for (let i = 0; i < 3; i++) {
    sparks.push({
      x: p.x + rnd(-5, 5), y: p.y + rnd(-5, 5),
      vx: rnd(-14, 14), vy: rnd(8, 34),
      life: 1, d: rnd(.55, 1.25), r: rnd(.9, 2.2),
      h: Math.random() < 0.35 ? rnd(42, 58) : rnd(195, 285),
    });
  }
  const r = (14 + 3.5 * Math.sin(now / 85)) * 3.5;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = 1;
  ctx.drawImage(coolSprite, p.x - r, p.y - r, r * 2, r * 2);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(p.x, p.y, 7.5, 0, 6.28); ctx.fill();
  ctx.restore();
  if (t >= 1) {
    orb = null;
    burst(P2.x, P2.y);
    makeConstellation();
    later(onWishComplete, 1800);
  }
}

function drawSparks(dt) {
  sparks = sparks.filter(s => s.life > 0);
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (const s of sparks) {
    s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= .982; s.vy *= .982;
    s.life -= dt / s.d;
    ctx.globalAlpha = Math.max(0, s.life);
    ctx.fillStyle = `hsl(${s.h} 100% 86%)`;
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.28); ctx.fill();
  }
  ctx.restore();
}

function drawConstellation(now) {
  if (!cons) return;
  let master = 1;
  if (cons.fade) {
    master = 1 - (now - cons.fade) / 1500;
    if (master <= 0) { cons = null; return; }
  }
  const age = (now - cons.born) / 1000;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.strokeStyle = '#e6eeff';
  ctx.lineWidth = 1.25;
  cons.pts.forEach((p, i) => {
    const a = Math.min(Math.max((age - i * .24) / .5, 0), 1);
    if (a <= 0) return;
    if (i > 0) {
      const q = cons.pts[i - 1];
      ctx.globalAlpha = .58 * a * master;
      ctx.beginPath();
      ctx.moveTo(q.x, q.y);
      ctx.lineTo(q.x + (p.x - q.x) * a, q.y + (p.y - q.y) * a);
      ctx.stroke();
    }
    const tw = .75 + .25 * Math.sin(now / 380 + i * 2.1);
    const R = p.r * 5.2;
    ctx.globalAlpha = a * master * tw;
    ctx.drawImage(coolSprite, p.x - R, p.y - R, R * 2, R * 2);
  });
  ctx.restore();
}

function drawStar(s, t) {
  const a = Math.max(.08, .35 + .65 * Math.sin(t * s.s + s.p));
  ctx.globalAlpha = a;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.28); ctx.fill();
  if (s.flare && a > 0.65) {
    const len = s.r * 4.2 * a;
    ctx.strokeStyle = 'rgba(235, 242, 255, 0.7)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(s.x - len, s.y); ctx.lineTo(s.x + len, s.y);
    ctx.moveTo(s.x, s.y - len); ctx.lineTo(s.x, s.y + len);
    ctx.stroke();
  }
}

function drawFly(f, t) {
  const z = f.z;
  f.x += f.vx + Math.sin(t + f.p) * .14;
  f.y += f.vy + Math.cos(t * .8 + f.p) * .14;
  if (f.x < z.x0) f.x = z.x1; if (f.x > z.x1) f.x = z.x0;
  if (f.y < z.y0) f.y = z.y1; if (f.y > z.y1) f.y = z.y0;
  ctx.globalAlpha = .45 + .55 * Math.sin(t * 1.6 + f.p);
  const R = f.r * 5.5;
  ctx.drawImage(f.warm ? warmSprite : coolSprite, f.x - R, f.y - R, R * 2, R * 2);
}

function drawButterfly(b, t, dt) {
  const dx = b.tx - b.x, dy = b.ty - b.y, d = Math.hypot(dx, dy) || 1;
  if (d < 36) pickTarget(b);
  const spd = b.sp * 56;
  b.vx += ((dx / d) * spd - b.vx) * dt * 1.2 + Math.sin(t * 3 + b.p) * dt * 36;
  b.vy += ((dy / d) * spd - b.vy) * dt * 1.2 + Math.cos(t * 2.3 + b.p) * dt * 36;
  b.x += b.vx * dt; b.y += b.vy * dt;
  const flap = Math.abs(Math.sin(t * 8.5 + b.p));
  const wing = b.size * (.22 + .78 * flap);
  const tilt = clamp(b.vx * 0.008, -0.35, 0.35);

  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(tilt);
  // Fast soft halo sprite instead of expensive shadowBlur
  ctx.globalAlpha = 0.35;
  const halo = b.size * 2.2;
  ctx.drawImage(b.hue === 48 ? warmSprite : coolSprite, -halo, -halo, halo * 2, halo * 2);
  ctx.globalAlpha = 0.88;
  ctx.fillStyle = `hsla(${b.hue} 100% 85% / .88)`;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(side * wing * .58, -b.size * .22, wing, b.size * .58, side * .48, 0, 6.28);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(side * wing * .42, b.size * .32, wing * .68, b.size * .38, -side * .38, 0, 6.28);
    ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.ellipse(0, 0, b.size * .1, b.size * .36, 0, 0, 6.28); ctx.fill();
  ctx.restore();
}

function drawRipples(dt) {
  ripples = ripples.filter(r => r.t < 1);
  for (const r of ripples) {
    r.t += dt * .42;
    if (r.t < 0) continue;
    const ease = 1 - Math.pow(1 - r.t, 2);
    const rad = r.max * ease;
    const alpha = (1 - r.t) * .62;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = r.tint;
    ctx.lineWidth = 1.45 * r.w;
    ctx.beginPath(); ctx.ellipse(r.x, r.y, rad, rad * .26, 0, 0, 6.28); ctx.stroke();
    if (rad > 10) {
      ctx.globalAlpha = alpha * .38;
      ctx.lineWidth = 0.8 * r.w;
      ctx.beginPath(); ctx.ellipse(r.x, r.y, rad * .72, rad * .72 * .26, 0, 0, 6.28); ctx.stroke();
    }
  }
}

let last = performance.now(), nextAmbient = 0, nextWellAmbient = 0;
function frame(now) {
  const dt = Math.min((now - last) / 1000, .05); last = now;
  const t = now / 1000;

  // Update smooth camera zoom
  if (camT !== camTo) {
    const p = clamp((now - camStart) / ZOOM_MS, 0, 1);
    camT = lerp(camFrom, camTo, easeInOut(p));
    if (p >= 1) camT = camTo;
  }
  const camZoom = lerp(1, ZOOM, camT);
  const scale = baseScale * camZoom;
  const halfVisW = (vw / 2) / scale;
  const halfVisH = (vh / 2) / scale;
  const camX = clamp(lerp(W / 2, WELL_CAM.x, camT), halfVisW, W - halfVisW);
  const camY = clamp(lerp(H / 2, WELL_CAM.y, camT), halfVisH, H - halfVisH);

  // Move GPU-composited backdrop in perfect sync with canvas camera
  applyBgTransform(camX, camY, camZoom);

  // Clear and apply canvas camera transform
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.translate(vw / 2, vh / 2);
  ctx.scale(scale, scale);
  ctx.translate(-camX, -camY);

  drawMist(t, dt);
  drawWaterGlints(t);
  drawLanternsAndWellGlow(t, dt);
  stars.forEach(s => drawStar(s, t));

  if ((nextAmbient -= dt) <= 0) {
    addRipple(rnd(260, 960), rnd(455, 720), rnd(35, 78));
    nextAmbient = rnd(.9, 2.1);
  }
  if ((nextWellAmbient -= dt) <= 0) {
    addRipple(WELL_WATER.x + rnd(-10, 10), WELL_WATER.y + rnd(-3, 3), rnd(22, 42), 0, 0.9, '#c8ebff');
    nextWellAmbient = rnd(1.4, 2.8);
  }

  drawRipples(dt);
  flies.forEach(f => drawFly(f, t));
  butterflies.forEach(b => drawButterfly(b, t, dt));
  drawConstellation(now);
  drawSparks(dt);
  drawOrb(now);

  ctx.globalAlpha = 1;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
