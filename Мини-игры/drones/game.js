'use strict';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const rand = n => Math.random() * n;
const lerp = (a, b, k) => a + (b - a) * k;

function lsGet(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

const KEY = 'drones_v1';
const K_SOUND = 'drones_sound';

let S = { v: 1, best: 0, mode: 'screen' };
try { const d = JSON.parse(lsGet(KEY, 'null')); if (d && d.v === 1) S = Object.assign(S, d); } catch (e) {}

let soundOn = lsGet(K_SOUND, '1') === '1';

let AC = null, master = null, windGain = null, humOsc = null, humGain = null;

function audio() {
  if (!AC) {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    master = AC.createGain();
    master.gain.value = soundOn ? 0.5 : 0;
    master.connect(AC.destination);
  }
  if (AC.state === 'suspended') AC.resume();
  return AC;
}

function startAmbient() {
  const ac = audio();
  if (windGain) return;
  const len = ac.sampleRate * 2;
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
  const src = ac.createBufferSource();
  src.buffer = buf; src.loop = true;
  const f = ac.createBiquadFilter();
  f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = .45;
  windGain = ac.createGain();
  windGain.gain.value = .028;
  const lfo = ac.createOscillator(), lg = ac.createGain();
  lfo.frequency.value = .11; lg.gain.value = .012;
  lfo.connect(lg); lg.connect(windGain.gain);
  lfo.start();
  src.connect(f); f.connect(windGain); windGain.connect(master);
  src.start();
  humOsc = ac.createOscillator();
  humOsc.type = 'sawtooth';
  humOsc.frequency.value = 88;
  const hf = ac.createBiquadFilter();
  hf.type = 'lowpass'; hf.frequency.value = 320;
  humGain = ac.createGain();
  humGain.gain.value = 0;
  const hl = ac.createOscillator(), hg = ac.createGain();
  hl.frequency.value = 5.4; hg.gain.value = 5;
  hl.connect(hg); hg.connect(humOsc.frequency);
  hl.start();
  humOsc.connect(hf); hf.connect(humGain); humGain.connect(master);
  humOsc.start();
}

function osc(type, freq, dur, vol, delay, slideTo) {
  if (!soundOn) return;
  try {
    const ac = audio();
    const t0 = ac.currentTime + (delay || 0);
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + dur + 0.03);
  } catch (e) {}
}

function shotNoise() {
  if (!soundOn) return;
  try {
    const ac = audio();
    const len = Math.floor(ac.sampleRate * .22);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
    const src = ac.createBufferSource(); src.buffer = buf;
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1800;
    const g = ac.createGain(); g.gain.setValueAtTime(.5, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(.0001, ac.currentTime + .22);
    src.connect(f); f.connect(g); g.connect(master);
    src.start();
    osc('sine', 120, .14, .3, 0, 45);
  } catch (e) {}
}

const SND = {
  shot() { shotNoise(); },
  boom() { osc('sawtooth', 140, .5, .22, 0, 40); shotNoise(); },
  hit() { osc('square', 1100, .05, .1); },
  reload() { osc('square', 420, .06, .08); osc('square', 560, .06, .08, .14); },
  empty() { osc('square', 220, .05, .07); },
  stars() { [523, 659, 784].forEach((f, i) => osc('square', f, .09, .09, i * .07)); },
  wave() { [523, 659, 784].forEach((f, i) => osc('square', f, .1, .08, i * .09)); },
  start() { [523, 659, 784, 1046].forEach((f, i) => osc('square', f, .1, .1, i * .08)); }
};

let W = 0, H = 0, dpr = 1;
const sceneW = 720, sceneH = 420;
const scene = document.createElement('canvas');
scene.width = sceneW; scene.height = sceneH;
const sc = scene.getContext('2d');

const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');

let state = 'menu';

let yaw = 0, pitch = 0;
let aimYaw = 0, aimPitch = 0;
const YAW_MAX = 1.05, PITCH_MAX = .5;
const FOV = 1.18;
const focal = (sceneW / 2) / Math.tan(FOV / 2);
const horizon = sceneH * .42;
const eyeH = 1.7;

let cycleT = .38;
const CYCLE_SEC = 200;

let drones = [];
let parts = [];
let tracers = [];
let stars = [];
let clouds = [];
let waveN = 1;
let downedInWave = 0;
let nextSpawn = 1.2;
let score = 0;
let ammo = 8, ammoMax = 8, reloadT = 0;
let shotsFired = 0, shotsHit = 0;
let hitMark = 0, missT = 0, shotFlash = 0;
let best = S.best;
let sessionTime = 0;
const SESSION_LEN = 60;
let sessionNum = 1;
let viewMode = S.mode === 'vr' ? 'vr' : 'screen';
let prevState = 'menu';
let lastFrame = 0;

function saveNow() { lsSet(KEY, JSON.stringify(S)); }

const SKY_STOPS = [
  { t: 0, top: '#050810', bot: '#0c1224', fog: '#0d1526', ground: '#0e1218', day: 0 },
  { t: .2, top: '#0a1024', bot: '#1a2338', fog: '#141c30', ground: '#141220', day: 0 },
  { t: .27, top: '#33456e', bot: '#e89a64', fog: '#d89870', ground: '#2c2820', day: .35 },
  { t: .38, top: '#5a8ac2', bot: '#c4d8ec', fog: '#bccfe4', ground: '#3a4a34', day: 1 },
  { t: .5, top: '#4a80c4', bot: '#b8d6ee', fog: '#c4d8ea', ground: '#3e5038', day: 1 },
  { t: .62, top: '#4a80c2', bot: '#bcd4ea', fog: '#c4d8ea', ground: '#3e5038', day: 1 },
  { t: .74, top: '#4a5494', bot: '#ec9258', fog: '#e09a68', ground: '#2e2820', day: .4 },
  { t: .8, top: '#0e1430', bot: '#1a2340', fog: '#141c30', ground: '#141220', day: .08 },
  { t: 1, top: '#050810', bot: '#0c1224', fog: '#0d1526', ground: '#0e1218', day: 0 }
];

function skyNow() {
  const t = cycleT;
  let a = SKY_STOPS[0], b = SKY_STOPS[SKY_STOPS.length - 1];
  for (let i = 0; i < SKY_STOPS.length - 1; i++) {
    if (t >= SKY_STOPS[i].t && t <= SKY_STOPS[i + 1].t) { a = SKY_STOPS[i]; b = SKY_STOPS[i + 1]; break; }
  }
  const k = (t - a.t) / Math.max(.0001, b.t - a.t);
  const mix = (h1, h2) => {
    const p = x => parseInt(x.slice(1), 16);
    const A = p(h1), B = p(h2);
    const r = Math.round(lerp(A >> 16, B >> 16, k));
    const g = Math.round(lerp((A >> 8) & 255, (B >> 8) & 255, k));
    const bl = Math.round(lerp(A & 255, B & 255, k));
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1);
  };
  return {
    top: mix(a.top, b.top), bot: mix(a.bot, b.bot), fog: mix(a.fog, b.fog),
    ground: mix(a.ground, b.ground), day: lerp(a.day, b.day, k)
  };
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp((n >> 16) + k, 0, 255), g = clamp(((n >> 8) & 255) + k, 0, 255), b = clamp((n & 255) + k, 0, 255);
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}


function initDecor() {
  stars = [];
  for (let i = 0; i < 180; i++) stars.push({ x: rand(sceneW), y: rand(sceneH * .55), s: Math.random() < .25 ? 1.6 : 1, tw: rand(6.28) });
  clouds = [];
  for (let i = 0; i < 6; i++) clouds.push({ x: rand(sceneW), y: 20 + rand(70), w: 46 + rand(60), v: 2.4 + rand(3.6) });
}


function spawnDrone() {
  const r = Math.random();
  let type = 'scout';
  if (waveN >= 2 && r < .38) type = 'swift';
  if (waveN >= 3 && r < .16) type = 'heavy';
  const diff = 1 + (sessionNum - 1) * .22;
  const spec = { scout: { hp: 1, sp: 3.4 * diff, size: 1.15, pts: 10 }, swift: { hp: 1, sp: 7.2 * diff, size: .95, pts: 15 }, heavy: { hp: 3, sp: 2.6 * diff, size: 1.5, pts: 25 } }[type];
  drones.push({
    type, hp: type === 'heavy' ? spec.hp + Math.floor(sessionNum / 2) : spec.hp, sp: spec.sp, size: spec.size, pts: spec.pts,
    az: rand(2.2) - 1.1, dist: 55 + rand(70), alt: 4 + rand(13),
    vx: rand(2) - 1, ph: rand(6.28), dartT: 3 + rand(4), dartVX: 0,
    fall: false, fvy: 0, frot: 0, smokeT: 0
  });
}

function updateDrones(dt) {
  for (let i = drones.length - 1; i >= 0; i--) {
    const d = drones[i];
    if (d.fall) {
      d.fvy -= 9.8 * dt * 2.2;
      d.alt += d.fvy * dt;
      d.frot += dt * 9;
      d.smokeT -= dt;
      if (d.smokeT <= 0) {
        d.smokeT = .06;
        parts.push({ d, ox: rand(30) - 15, oy: rand(10) - 5, vx: 0, vy: 8, life: .8, col: '#5a6470', size: 3.9 });
      }
      if (d.alt <= .4) {
        SND.boom();
        for (let k = 0; k < 14; k++) {
          parts.push({ d, ox: rand(30) - 15, oy: rand(10) - 5, vx: rand(90) - 45, vy: -rand(60), life: .9, col: k % 2 ? '#e8a858' : '#8a94a8', size: 2.6 });
        }
        drones.splice(i, 1);
      }
      continue;
    }
    d.ph += dt * 9;
    d.dartT -= dt;
    if (d.dartT <= 0) {
      d.dartT = 2.6 + rand(3.4);
      d.dartVX = (Math.random() < .3 ? 2.6 : .8) * (Math.random() < .5 ? -1 : 1);
    }
    d.vx = lerp(d.vx, d.dartVX, dt * 1.6);
    d.az += d.vx * dt / Math.max(24, d.dist * .6);
    d.alt += Math.sin(d.ph * .31) * dt * (d.type === 'swift' ? 2.4 : .9);
    d.alt = clamp(d.alt, 2.2, 19);
    if (d.az > 1.24) { d.az = 1.24; d.dartVX *= -1; d.vx *= -1; }
    if (d.az < -1.24) { d.az = -1.24; d.dartVX *= -1; d.vx *= -1; }
    d.dist += Math.sin(d.ph * .17) * dt * 1.2;
    d.dist = clamp(d.dist, 34, 135);
  }
}

function burstAt(d, n, col) {
  for (let k = 0; k < n; k++) {
    parts.push({ d, ox: rand(26) - 13, oy: rand(18) - 9, vx: rand(60) - 30, vy: -rand(50), life: .5 + rand(.4), col, size: 3 });
  }
}

function project(d) {
  const rel = d.az - yaw;
  if (Math.abs(rel) > FOV * .75) return null;
  const sx = sceneW / 2 + Math.tan(rel) * focal;
  const sy = horizon - ((d.alt - eyeH) / d.dist) * focal + pitch * focal;
  const size = (1.5 * d.size) / d.dist * focal;
  return { sx, sy, size };
}

function rrFill(x, y, w, h, r, col) {
  sc.fillStyle = col;
  sc.beginPath();
  sc.moveTo(x + r, y);
  sc.arcTo(x + w, y, x + w, y + h, r);
  sc.arcTo(x + w, y + h, x, y + h, r);
  sc.arcTo(x, y + h, x, y, r);
  sc.arcTo(x, y, x + w, y, r);
  sc.closePath();
  sc.fill();
}

function circFill(x, y, r, col) { sc.fillStyle = col; sc.beginPath(); sc.arc(x, y, r, 0, 7); sc.fill(); }

function drawDrone(d, pr, t) {
  const s = pr.size;
  sc.save();
  sc.translate(pr.sx, pr.sy);
  if (d.fall) sc.rotate(Math.sin(d.frot) * .8);
  const bodyW = 15 * s, bodyH = 5.4 * s;
  const bodyG = sc.createLinearGradient(0, -bodyH, 0, bodyH);
  bodyG.addColorStop(0, '#3e4654');
  bodyG.addColorStop(.5, '#232a36');
  bodyG.addColorStop(1, '#141a24');
  rrFill(-bodyW / 2, -bodyH / 2, bodyW, bodyH, 2.6 * s, bodyG);
  rrFill(-bodyW * .18, -bodyH * 1.5, bodyW * .36, bodyH * 1.1, 1.6 * s, '#2c3442');
  circFill(0, -bodyH * 1.7, 1.5 * s, '#e83a3a');
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([ax, ay], i) => {
    sc.strokeStyle = '#1a2028';
    sc.lineWidth = 1.8 * s;
    sc.beginPath();
    sc.moveTo(ax * bodyW * .3, ay * bodyH * .2);
    sc.lineTo(ax * bodyW * .62, ay * bodyH * .78);
    sc.stroke();
    const rx = ax * bodyW * .68, ry = ay * bodyH * .86;
    if (!d.fall) {
      sc.fillStyle = 'rgba(180,200,225,.32)';
      sc.beginPath();
      sc.ellipse(rx, ry, 9.4 * s, 1.7 * s, 0, 0, 7);
      sc.fill();
      sc.strokeStyle = 'rgba(140,160,190,.5)';
      sc.lineWidth = .8 * s;
      const sp = t * 40 * (i % 2 ? 1 : -1);
      sc.beginPath();
      sc.moveTo(rx - Math.cos(sp) * 9 * s, ry - Math.sin(sp) * 1.4 * s);
      sc.lineTo(rx + Math.cos(sp) * 9 * s, ry + Math.sin(sp) * 1.4 * s);
      sc.stroke();
    }
    const led = i < 2 ? '#ff4646' : '#46ff6e';
    if (Math.sin(t * 6 + i * 1.6) > -.2) circFill(rx, ry + 2.4 * s, 1.1 * s, led);
  });
  if (!d.fall) {
    sc.fillStyle = 'rgba(140,200,255,.85)';
    sc.fillRect(-bodyW * .34, -bodyH * .28, bodyW * .68, bodyH * .3);
  }
  sc.restore();
}

function rr(x, y, w, h, r, col) {
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fill();
}

function rrStroke(x, y, w, h, r, col, lw) {
  ctx.strokeStyle = col;
  ctx.lineWidth = lw || 1.4;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.stroke();
}

function drawProgressBar() {
  if (state !== 'play' && state !== 'paused') return;
  const prog = clamp(sessionTime / SESSION_LEN, 0, 1);
  const timeLeft = Math.ceil(SESSION_LEN - sessionTime);
  const barW = Math.min(W * .55, 240), barH = 9;
  const barX = (W - barW) / 2, barY = 14;
  rr(barX - 4, barY - 4, barW + 8, barH + 8, 7, 'rgba(8,14,28,.72)');
  rrStroke(barX - 4, barY - 4, barW + 8, barH + 8, 7, 'rgba(120,200,255,.45)', 1.3);
  rr(barX, barY, barW, barH, 3, 'rgba(120,220,180,.1)');
  const pg = ctx.createLinearGradient(barX, 0, barX + barW, 0);
  pg.addColorStop(0, '#5ac8a0');
  pg.addColorStop(.55, '#e8c98a');
  pg.addColorStop(1, '#e87a5a');
  if (prog > .005) {
    ctx.fillStyle = pg;
    const fw = Math.max(barH, barW * prog);
    ctx.beginPath();
    ctx.moveTo(barX + 3, barY);
    ctx.lineTo(barX + fw - 3, barY);
    ctx.quadraticCurveTo(barX + fw, barY, barX + fw, barY + 3);
    ctx.lineTo(barX + fw, barY + barH - 3);
    ctx.quadraticCurveTo(barX + fw, barY + barH, barX + fw - 3, barY + barH);
    ctx.lineTo(barX + 3, barY + barH);
    ctx.quadraticCurveTo(barX, barY + barH, barX, barY + barH - 3);
    ctx.lineTo(barX, barY + 3);
    ctx.quadraticCurveTo(barX, barY, barX + 3, barY);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(240,248,255,.92)';
  ctx.font = 'bold 11px "Consolas",monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText('СЕССИЯ ' + sessionNum, barX, barY - 5);
  ctx.textAlign = 'right';
  ctx.fillText(timeLeft + ' С', barX + barW, barY - 4);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
}

function drawScene(t) {
  const sky = skyNow();
  const night = 1 - sky.day;

  // SKY: multi-stop gradient for smooth color depth
  const sg = sc.createLinearGradient(0, 0, 0, horizon + 40);
  sg.addColorStop(0, sky.top);
  sg.addColorStop(.35, shade(sky.top, 18));
  sg.addColorStop(.65, mix2(sky.top, sky.bot, .55));
  sg.addColorStop(.88, sky.bot);
  sg.addColorStop(1, shade(sky.bot, 22));
  sc.fillStyle = sg;
  sc.fillRect(0, 0, sceneW, sceneH);

  // Stars with glow
  stars.forEach(s => {
    const a = night * (.35 + .65 * Math.abs(Math.sin(t * .0012 + s.tw)));
    if (a > .04) {
      sc.fillStyle = 'rgba(210,222,255,' + a.toFixed(2) + ')';
      sc.fillRect(s.x, s.y, s.s, s.s);
      if (s.s > 1.4) {
        sc.fillStyle = 'rgba(180,200,255,' + (a * .3).toFixed(2) + ')';
        sc.fillRect(s.x - .5, s.y - .5, s.s + 1, s.s + 1);
      }
    }
  });

  // SUN with layered glow
  if (cycleT > .24 && cycleT < .76) {
    const sunA = (cycleT - .25) / .5 * Math.PI;
    const sx2 = sceneW * (.12 + (cycleT - .25) / .5 * .76);
    const sy2 = horizon - Math.sin(sunA) * sceneH * .5 + 8;
    const sg2 = sc.createRadialGradient(sx2, sy2, 2, sx2, sy2, 80);
    sg2.addColorStop(0, 'rgba(255,250,224,.95)');
    sg2.addColorStop(.12, 'rgba(255,228,168,.7)');
    sg2.addColorStop(.3, 'rgba(255,210,140,.32)');
    sg2.addColorStop(.6, 'rgba(255,190,110,.1)');
    sg2.addColorStop(1, 'rgba(255,180,100,0)');
    sc.fillStyle = sg2;
    sc.fillRect(sx2 - 85, sy2 - 85, 170, 170);
    sc.fillStyle = '#fff8e0';
    sc.beginPath(); sc.arc(sx2, sy2, 10, 0, 7); sc.fill();
    sc.fillStyle = 'rgba(255,244,200,.6)';
    sc.beginPath(); sc.arc(sx2, sy2, 12.5, 0, 7); sc.fill();
  }

  // MOON with craters
  if (night > .4) {
    const mt = cycleT < .5 ? cycleT + .5 : cycleT - .5;
    const mx = sceneW * (.15 + mt * .7);
    const my = horizon - Math.sin(mt / .5 * Math.PI) * sceneH * .45 + 10;
    const mg = sc.createRadialGradient(mx - 2, my - 3, 1, mx, my, 10);
    mg.addColorStop(0, '#f0f4ff');
    mg.addColorStop(.7, '#c8d4ec');
    mg.addColorStop(1, '#98a8c8');
    sc.fillStyle = mg;
    sc.beginPath(); sc.arc(mx, my, 9, 0, 7); sc.fill();
    sc.fillStyle = 'rgba(150,168,200,.5)';
    sc.beginPath(); sc.arc(mx - 2.8, my - 2.2, 2.4, 0, 7); sc.fill();
    sc.beginPath(); sc.arc(mx + 3, my + 2.6, 1.5, 0, 7); sc.fill();
    sc.beginPath(); sc.arc(mx + .8, my + 3.4, .9, 0, 7); sc.fill();
    const mgl = sc.createRadialGradient(mx, my, 8, mx, my, 30);
    mgl.addColorStop(0, 'rgba(200,216,244,.14)');
    mgl.addColorStop(1, 'rgba(200,216,244,0)');
    sc.fillStyle = mgl;
    sc.fillRect(mx - 32, my - 32, 64, 64);
  }

  // CLOUDS with volume shading
  clouds.forEach(c => {
    c.x += c.v * .016;
    if (c.x > sceneW + c.w) c.x = -c.w;
    const day = sky.day;
    const top = day > .5 ? 'rgba(255,255,255,' + (.4 + day * .25) + ')' : 'rgba(130,148,186,' + (.2 + night * .18) + ')';
    const bot = day > .5 ? 'rgba(200,216,236,.35)' : 'rgba(80,96,140,.25)';
    for (let i = 3; i >= 0; i--) {
      const cy2 = c.y + Math.sin(i * 2.1) * 5 + i * 2;
      const cr2 = c.w * (.27 - i * .03);
      sc.fillStyle = i === 0 ? bot : (i === 3 ? top : bot);
      if (i === 3) sc.fillStyle = top;
      sc.beginPath();
      sc.ellipse(c.x + i * c.w * .22, cy2, cr2, cr2 * .48, 0, 0, 7);
      sc.fill();
    }
  });

  // DISTANT HILLS: 3 layers with atmospheric depth
  const hill1 = mix2(sky.fog, sky.ground, .28);
  const hill2 = mix2(sky.fog, sky.ground, .48);
  const hill3 = mix2(sky.fog, sky.ground, .68);
  sc.fillStyle = hexA(hill1, .7);
  sc.beginPath();
  sc.moveTo(0, horizon);
  for (let x = 0; x <= sceneW; x += 16) sc.lineTo(x, horizon - 22 - Math.sin(x * .006 + 1.2) * 20 - Math.sin(x * .017 + 3) * 11);
  sc.lineTo(sceneW, horizon + 6); sc.lineTo(0, horizon + 6);
  sc.closePath(); sc.fill();
  sc.fillStyle = hexA(hill2, .82);
  sc.beginPath();
  sc.moveTo(0, horizon);
  for (let x = 0; x <= sceneW; x += 14) sc.lineTo(x, horizon - 8 - Math.sin(x * .009 + 4.2) * 12 - Math.sin(x * .023 + 1) * 7);
  sc.lineTo(sceneW, horizon + 8); sc.lineTo(0, horizon + 8);
  sc.closePath(); sc.fill();

  // TREELINE silhouette
  sc.fillStyle = hexA(hill3, .92);
  sc.beginPath();
  sc.moveTo(0, horizon + 4);
  for (let x = 0; x <= sceneW; x += 8) {
    const h = 5 + Math.abs(Math.sin(x * .043 + x * .011)) * 9;
    sc.lineTo(x, horizon + 4 - h);
    sc.lineTo(x + 4, horizon + 4 - h * .4);
  }
  sc.lineTo(sceneW, horizon + 8); sc.lineTo(0, horizon + 8);
  sc.closePath(); sc.fill();

  // GROUND: multi-band gradient
  const gr = sc.createLinearGradient(0, horizon, 0, sceneH);
  gr.addColorStop(0, mix2(sky.fog, sky.ground, .5));
  gr.addColorStop(.12, mix2(sky.fog, sky.ground, .3));
  gr.addColorStop(.35, sky.ground);
  gr.addColorStop(.7, shade(sky.ground, -14));
  gr.addColorStop(1, shade(sky.ground, -34));
  sc.fillStyle = gr;
  sc.fillRect(0, horizon + 2, sceneW, sceneH - horizon - 2);

  // Ground texture: perspective lines + grass
  for (let i = 0; i < 40; i++) {
    const y = horizon + 6 + (i * i) * .38;
    if (y > sceneH) break;
    sc.fillStyle = 'rgba(0,0,0,' + (.04 + i * .01) + ')';
    sc.fillRect(0, y, sceneW, 1.2);
  }
  for (let i = 0; i < 30; i++) {
    const y = horizon + 10 + i * 7.4;
    if (y > sceneH) break;
    sc.fillStyle = hexA(shade(sky.ground, 16), .06 + .04 * Math.sin(i * 2.7));
    sc.fillRect((i * 137) % sceneW, y, 30 + (i * 53) % 60, 1);
  }

  // Drones (far to near)
  drones.map(d => ({ d, pr: project(d) })).filter(x => x.pr).sort((a, b) => b.d.dist - a.d.dist).forEach(({ d, pr }) => drawDrone(d, pr, t));

  // Particles
  parts.forEach(p => {
    let px = p.x, py = p.y;
    if (p.d) {
      const pr = project(p.d);
      if (!pr) return;
      px = pr.sx + (p.ox || 0) * (pr.size / 14);
      py = pr.sy + (p.oy || 0) * (pr.size / 14);
    }
    sc.fillStyle = p.col;
    sc.globalAlpha = clamp(p.life * 1.8, 0, 1);
    sc.fillRect(px - (p.size || 2) / 2, py - (p.size || 2) / 2, p.size || 2, p.size || 2);
    sc.globalAlpha = 1;
  });

  // Night color grade
  if (night > .15) {
    sc.fillStyle = 'rgba(8,12,32,' + (night * .3) + ')';
    sc.fillRect(0, 0, sceneW, sceneH);
  }

  // Atmospheric fog band at horizon
  const fogB = sc.createLinearGradient(0, horizon - 30, 0, horizon + 24);
  fogB.addColorStop(0, hexA(sky.fog, 0));
  fogB.addColorStop(.5, hexA(sky.fog, .35));
  fogB.addColorStop(1, hexA(sky.fog, .48));
  sc.fillStyle = fogB;
  sc.fillRect(0, horizon - 30, sceneW, 54);
}

function mix2(c1, c2, k) {
  const p = x => parseInt(x.slice(1), 16);
  const A = p(c1), B = p(c2);
  const r = Math.round(lerp(A >> 16, B >> 16, k));
  const g = Math.round(lerp((A >> 8) & 255, (B >> 8) & 255, k));
  const b = Math.round(lerp(A & 255, B & 255, k));
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}

function drawDrone(d, pr, t) {
  const s = pr.size;
  sc.save();
  sc.translate(pr.sx, pr.sy);
  if (d.fall) sc.rotate(Math.sin(d.frot) * .8);
  const bodyW = 15 * s, bodyH = 5.4 * s;
  const bodyG = sc.createLinearGradient(0, -bodyH, 0, bodyH);
  bodyG.addColorStop(0, '#3e4654');
  bodyG.addColorStop(.5, '#232a36');
  bodyG.addColorStop(1, '#141a24');
  rrFill(-bodyW / 2, -bodyH / 2, bodyW, bodyH, 2.6 * s, bodyG);
  rrFill(-bodyW * .18, -bodyH * 1.5, bodyW * .36, bodyH * 1.1, 1.6 * s, '#2c3442');
  circFill(0, -bodyH * 1.7, 1.5 * s, '#e83a3a');
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([ax, ay], i) => {
    sc.strokeStyle = '#1a2028';
    sc.lineWidth = 1.8 * s;
    sc.beginPath();
    sc.moveTo(ax * bodyW * .3, ay * bodyH * .2);
    sc.lineTo(ax * bodyW * .62, ay * bodyH * .78);
    sc.stroke();
    const rx = ax * bodyW * .68, ry = ay * bodyH * .86;
    if (!d.fall) {
      sc.fillStyle = 'rgba(180,200,225,.32)';
      sc.beginPath();
      sc.ellipse(rx, ry, 9.4 * s, 1.7 * s, 0, 0, 7);
      sc.fill();
      sc.strokeStyle = 'rgba(140,160,190,.5)';
      sc.lineWidth = .8 * s;
      const sp = t * 40 * (i % 2 ? 1 : -1);
      sc.beginPath();
      sc.moveTo(rx - Math.cos(sp) * 9 * s, ry - Math.sin(sp) * 1.4 * s);
      sc.lineTo(rx + Math.cos(sp) * 9 * s, ry + Math.sin(sp) * 1.4 * s);
      sc.stroke();
    }
    const led = i < 2 ? '#ff4646' : '#46ff6e';
    if (Math.sin(t * 6 + i * 1.6) > -.2) circFill(rx, ry + 2.4 * s, 1.1 * s, led);
  });
  if (!d.fall) {
    sc.fillStyle = 'rgba(140,200,255,.85)';
    sc.fillRect(-bodyW * .34, -bodyH * .28, bodyW * .68, bodyH * .3);
  }
  sc.restore();
}

function drawScene(t) {
  const sky = skyNow();
  const sg = sc.createLinearGradient(0, 0, 0, horizon + 30);
  sg.addColorStop(0, sky.top);
  sg.addColorStop(1, sky.bot);
  sc.fillStyle = sg;
  sc.fillRect(0, 0, sceneW, sceneH);

  const night = 1 - sky.day;
  stars.forEach(s => {
    const a = night * (.4 + .6 * Math.abs(Math.sin(t * .0012 + s.tw)));
    if (a > .05) { sc.fillStyle = 'rgba(220,230,255,' + a.toFixed(2) + ')'; sc.fillRect(s.x, s.y, s.s, s.s); }
  });

  if (cycleT > .24 && cycleT < .76) {
    const sunA = (cycleT - .25) / .5 * Math.PI;
    const sx2 = sceneW * (.12 + (cycleT - .25) / .5 * .76);
    const sy2 = horizon - Math.sin(sunA) * sceneH * .5 + 8;
    const sg2 = sc.createRadialGradient(sx2, sy2, 2, sx2, sy2, 46);
    sg2.addColorStop(0, 'rgba(255,244,214,.9)');
    sg2.addColorStop(.18, 'rgba(255,214,140,.55)');
    sg2.addColorStop(1, 'rgba(255,200,120,0)');
    sc.fillStyle = sg2;
    sc.fillRect(sx2 - 50, sy2 - 50, 100, 100);
    sc.fillStyle = '#fff2cc';
    sc.beginPath(); sc.arc(sx2, sy2, 9, 0, 7); sc.fill();
  }
  if (night > .45) {
    const mt = cycleT < .5 ? cycleT + .5 : cycleT - .5;
    const mx = sceneW * (.15 + mt * .7);
    const my = horizon - Math.sin(mt / .5 * Math.PI) * sceneH * .45 + 10;
    sc.fillStyle = 'rgba(228,236,248,.92)';
    sc.beginPath(); sc.arc(mx, my, 8, 0, 7); sc.fill();
    sc.fillStyle = 'rgba(180,196,224,.5)';
    sc.beginPath(); sc.arc(mx - 2.6, my - 2, 2.2, 0, 7); sc.fill();
    sc.beginPath(); sc.arc(mx + 2.8, my + 2.4, 1.4, 0, 7); sc.fill();
  }

  clouds.forEach(c => {
    c.x += c.v * .016;
    if (c.x > sceneW + c.w) c.x = -c.w;
    const cc = sky.day > .5 ? 'rgba(255,255,255,.5)' : 'rgba(120,136,176,' + (.25 + night * .2) + ')';
    sc.fillStyle = cc;
    for (let i = 0; i < 4; i++) {
      sc.beginPath();
      sc.ellipse(c.x + i * c.w * .22, c.y + Math.sin(i * 2.1) * 5, c.w * .27, c.w * .13, 0, 0, 7);
      sc.fill();
    }
  });

  sc.fillStyle = hexA(sky.fog, .8);
  sc.beginPath();
  sc.moveTo(0, horizon);
  for (let x = 0; x <= sceneW; x += 24) sc.lineTo(x, horizon - 14 - Math.sin(x * .008 + 1.2) * 16 - Math.sin(x * .021) * 9);
  sc.lineTo(sceneW, horizon + 4); sc.lineTo(0, horizon + 4);
  sc.closePath(); sc.fill();
  sc.fillStyle = hexA(sky.fog, .92);
  sc.beginPath();
  sc.moveTo(0, horizon);
  for (let x = 0; x <= sceneW; x += 20) sc.lineTo(x, horizon - 4 - Math.sin(x * .012 + 4) * 8);
  sc.lineTo(sceneW, horizon + 6); sc.lineTo(0, horizon + 6);
  sc.closePath(); sc.fill();

  const gr = sc.createLinearGradient(0, horizon, 0, sceneH);
  gr.addColorStop(0, sky.fog);
  gr.addColorStop(.25, sky.ground);
  gr.addColorStop(1, shade(sky.ground, -26));
  sc.fillStyle = gr;
  sc.fillRect(0, horizon + 2, sceneW, sceneH - horizon - 2);
  for (let i = 0; i < 26; i++) {
    const y = horizon + 6 + (i * i) * .42;
    if (y > sceneH) break;
    sc.fillStyle = 'rgba(0,0,0,' + (.05 + i * .012) + ')';
    sc.fillRect(0, y, sceneW, 1.4);
  }

  drones.map(d => ({ d, pr: project(d) })).filter(x => x.pr).sort((a, b) => b.d.dist - a.d.dist).forEach(({ d, pr }) => drawDrone(d, pr, t));

  parts.forEach(p => {
    let px = p.x, py = p.y;
    if (p.d) {
      const pr = project(p.d);
      if (!pr) return;
      px = pr.sx + (p.ox || 0) * (pr.size / 14);
      py = pr.sy + (p.oy || 0) * (pr.size / 14);
    }
    sc.fillStyle = p.col;
    sc.globalAlpha = clamp(p.life * 1.8, 0, 1);
    sc.fillRect(px - (p.size || 2) / 2, py - (p.size || 2) / 2, p.size || 2, p.size || 2);
    sc.globalAlpha = 1;
  });

  if (night > .2) {
    sc.fillStyle = 'rgba(8,12,32,' + (night * .3) + ')';
    sc.fillRect(0, 0, sceneW, sceneH);
  }
  const fogB = sc.createLinearGradient(0, horizon - 26, 0, horizon + 20);
  fogB.addColorStop(0, hexA(sky.fog, 0));
  fogB.addColorStop(1, hexA(sky.fog, .5));
  sc.fillStyle = fogB;
  sc.fillRect(0, horizon - 26, sceneW, 46);
}

function aimedDrone() {
  let bestD = null, bestA = 1e9;
  drones.forEach(d => {
    if (d.fall) return;
    const da = Math.abs(d.az - yaw), dp = Math.abs((d.alt - eyeH) / Math.max(10, d.dist) - pitch);
    const ang = Math.hypot(da, dp * .7);
    const angR = (1.6 * d.size) / d.dist + .045;
    if (ang < angR && ang < bestA) { bestD = d; bestA = ang; }
  });
  return bestD;
}

function fire() {
  if (state !== 'play') return;
  if (reloadT > 0) return;
  if (ammo <= 0) { SND.empty(); reloadT = 1.1; return; }
  ammo--;
  shotsFired++;
  SND.shot();
  shotFlash = .1;
  tracers.push({ t: 0 });
  const target = aimedDrone();
  if (target) {
    hitMark = .5;
    shotsHit++;
    SND.hit();
    target.hp--;
    burstAt(target, 6, '#ffe8a0');
    if (target.hp <= 0) {
      target.fall = true;
      target.fvy = 2.2;
      SND.boom();
      score += target.pts;
      downedInWave++;
      burstAt(target, 12, '#e8a858');
      if (score > best) { best = score; saveNow(); }
      if (downedInWave >= 4 + waveN * 2) { downedInWave = 0; startWave(waveN + 1); }
    }
  } else {
    missT = .7;
  }
  if (ammo <= 0) reloadT = 1.1;
}

function drawHUD(t) {
  sc.fillStyle = 'rgba(120,220,180,.9)';
  sc.font = 'bold 14px "Consolas",monospace';
  sc.textAlign = 'left';
  sc.textBaseline = 'top';
  sc.fillText('СЧЁТ ' + score, 12, 10);
  sc.fillText('ВЫСТРЕЛОВ ' + shotsFired, 8, 19);
  sc.fillText('ПОПАДАНИЙ ' + shotsHit, 8, 31);
  sc.textAlign = 'right';
  sc.fillText('ВОЛНА ' + waveN, sceneW - 12, 10);
  sc.fillText('ЛУЧШИЙ ' + best, sceneW - 8, 19);
  const tod = cycleT < .25 || cycleT > .75 ? 'НОЧЬ' : cycleT < .34 ? 'РАССВЕТ' : cycleT < .66 ? 'ДЕНЬ' : 'ЗАКАТ';
  sc.fillText(tod, sceneW - 12, 30);

  for (let i = 0; i < ammoMax; i++) {
    const x = sceneW / 2 - ammoMax * 5 + i * 10 + 2.5;
    if (i < ammo) { sc.fillStyle = 'rgba(120,220,180,.9)'; sc.fillRect(x - 2.4, sceneH - 24, 4.8, 13.5); }
    else { sc.strokeStyle = 'rgba(120,220,180,.3)'; sc.lineWidth = 1; sc.strokeRect(x - 2.4, sceneH - 24, 4.8, 13.5); }
  }
  if (reloadT > 0) {
    sc.strokeStyle = 'rgba(240,200,120,.9)';
    sc.lineWidth = 2;
    sc.beginPath();
    sc.arc(sceneW / 2, sceneH / 2, 30, -Math.PI / 2, -Math.PI / 2 + (1 - reloadT / 1.1) * Math.PI * 2);
    sc.stroke();
  }

  sc.fillStyle = 'rgba(120,220,180,.75)';
  sc.font = '12px "Consolas",monospace';
  sc.textAlign = 'center';
  for (let d2 = -60; d2 <= 60; d2 += 15) {
    const rel = d2 * Math.PI / 180 - yaw;
    if (Math.abs(rel) < FOV / 2.2) {
      const x = sceneW / 2 + Math.tan(rel) * focal;
      sc.fillText((d2 + 360) % 360 + '°', x, 45);
      sc.fillRect(x - .8, 54, 1.6, 6);
    }
  }
  drones.forEach(d => {
    if (d.fall) return;
    const pr = project(d);
    if (!pr || pr.sx < 30 || pr.sx > sceneW - 30) return;
    sc.fillStyle = 'rgba(255,120,120,.8)';
    sc.beginPath();
    sc.moveTo(pr.sx, pr.sy - pr.size * 2.2 - 6);
    sc.lineTo(pr.sx - 5.1, pr.sy - pr.size * 2.2 - 13.5);
    sc.lineTo(pr.sx + 5.1, pr.sy - pr.size * 2.2 - 13.5);
    sc.closePath();
    sc.fill();
  });

  const aimD = aimedDrone();
  sc.strokeStyle = aimD ? 'rgba(255,190,110,.95)' : 'rgba(140,230,200,.9)';
  sc.lineWidth = 1.6;
  sc.beginPath(); sc.arc(sceneW / 2, sceneH / 2, 16.5, 0, 7); sc.stroke();
  sc.beginPath();
  [[0, -1], [0, 1], [-1, 0], [1, 0]].forEach(([dx, dy]) => {
    sc.moveTo(sceneW / 2 + dx * 9, sceneH / 2 + dy * 9);
    sc.lineTo(sceneW / 2 + dx * 22.5, sceneH / 2 + dy * 22.5);
  });
  sc.stroke();
  circFill(sceneW / 2, sceneH / 2, 1.65, aimD ? '#ffbe6e' : 'rgba(140,230,200,.9)');
  if (aimD) {
    sc.fillStyle = 'rgba(255,190,110,.9)';
    sc.font = '11px "Consolas",monospace';
    sc.fillText(Math.round(aimD.dist) + ' М', sceneW / 2, sceneH / 2 + 36);
  }
  if (hitMark > 0) {
    sc.strokeStyle = 'rgba(255,220,120,' + clamp(hitMark * 2, 0, 1) + ')';
    sc.lineWidth = 1.8;
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([dx, dy]) => {
      sc.beginPath();
      sc.moveTo(sceneW / 2 + dx * 10.5, sceneH / 2 + dy * 10.5);
      sc.lineTo(sceneW / 2 + dx * 18, sceneH / 2 + dy * 18);
      sc.stroke();
    });
  }
  if (missT > 0) {
    sc.fillStyle = 'rgba(180,190,210,.7)';
    sc.font = '8px "Consolas",monospace';
    sc.textAlign = 'center';
    sc.fillText('МИМО', sceneW / 2, sceneH / 2 + 51);
  }
  tracers.forEach(tr => {
    const k = tr.t / .12;
    sc.strokeStyle = 'rgba(255,224,150,' + (.75 * (1 - k)).toFixed(2) + ')';
    sc.lineWidth = 1.4;
    sc.beginPath();
    sc.moveTo(sceneW / 2 + 6, sceneH / 2 + 6);
    sc.lineTo(sceneW / 2 + 6 + (1 - k) * 105, sceneH / 2 + 6 - (1 - k) * 105);
    sc.stroke();
  });
  if (shotFlash > 0) {
    sc.fillStyle = 'rgba(255,240,190,' + (shotFlash * .9).toFixed(2) + ')';
    sc.fillRect(0, 0, sceneW, sceneH);
  }
  drawDetector(t);
}

function drawDetector(t) {
  const cx = sceneW / 2, cy = sceneH / 2;
  const detR = 66;
  sc.strokeStyle = 'rgba(120,220,180,.25)';
  sc.lineWidth = 1;
  sc.beginPath(); sc.arc(cx, cy, detR, 0, 7); sc.stroke();
  drones.forEach(d => {
    if (d.fall) return;
    const rel = d.az - yaw;
    if (Math.abs(rel) < FOV / 2.2) return;
    const ang = Math.atan2(Math.sin(d.az - yaw), Math.cos(d.az - yaw));
    const side = Math.sign(ang);
    const edgeX = cx + (side > 0 ? 1 : -1) * detR * Math.cos(Math.abs(ang) > 1.2 ? 0 : Math.abs(ang) * .55);
    const edgeY = cy - detR * Math.sin(Math.abs(ang) * .55) * (d.alt > eyeH ? 1 : .3);
    const ax = cx + (side > 0 ? detR : -detR) * Math.cos(Math.abs(ang) * .55);
    const ay = cy - detR * Math.sin(Math.abs(ang) * .55) * (d.alt > eyeH ? 1 : .4);
    const pulse = .4 + .6 * Math.abs(Math.sin(t * .004 + d.az));
    sc.fillStyle = 'rgba(255,140,110,' + pulse.toFixed(2) + ')';
    sc.beginPath();
    const ar = ang + (side > 0 ? 0 : Math.PI);
    sc.moveTo(ax + Math.cos(ar) * 7, ay + Math.sin(ar) * 7);
    sc.lineTo(ax + Math.cos(ar + 2.3) * 5, ay + Math.sin(ar + 2.3) * 5);
    sc.lineTo(ax + Math.cos(ar - 2.3) * 5, ay + Math.sin(ar - 2.3) * 5);
    sc.closePath();
    sc.fill();
    sc.fillStyle = 'rgba(255,180,140,' + (pulse * .7).toFixed(2) + ')';
    sc.font = 'bold 6px "Consolas",monospace';
    sc.textAlign = 'center';
    sc.textBaseline = 'middle';
    sc.fillText(Math.round(d.dist) + 'м', ax, ay + 10);
  });
}

let touchLookId = null, touchLast = null;

function update(dt, t) {
  const hS = document.getElementById('hScore');
  if (hS) {
    hS.textContent = score;
    const hs2 = document.getElementById('hShots');
    const hh2 = document.getElementById('hHits');
    if (hs2) hs2.textContent = shotsFired;
    if (hh2) hh2.textContent = shotsHit;
  }
  if (state === 'play') {
    sessionTime += dt;
    if (sessionTime >= SESSION_LEN) {
      sessionTime = SESSION_LEN;
      state = 'sessionEnd';
      SND.stars();
      showSessionEnd();
      return;
    }
    cycleT = (cycleT + dt / CYCLE_SEC) % 1;
    yaw = lerp(yaw, aimYaw, dt * 7);
    pitch = lerp(pitch, aimPitch, dt * 7);
    if (reloadT > 0) { reloadT -= dt; if (reloadT <= 0) { ammo = ammoMax; SND.reload(); } }
    nextSpawn -= dt;
    const maxAlive = 2 + Math.min(6, Math.floor(waveN / 2) + sessionNum);
    if (nextSpawn <= 0 && drones.length < maxAlive) {
      nextSpawn = Math.max(.7, (3.6 - waveN * .18) / (1 + (sessionNum - 1) * .25));
      spawnDrone();
    }
    updateDrones(dt);
    if (humGain) {
      let nearest = 999;
      drones.forEach(d => { if (!d.fall) nearest = Math.min(nearest, d.dist); });
      humGain.gain.value = soundOn ? clamp(.16 - nearest * .001, 0, .16) : 0;
      humOsc.frequency.value = 88 + Math.sin(t * .0007) * 6;
    }
  }
  if (hitMark > 0) hitMark -= dt * 2.2;
  if (missT > 0) missT -= dt * 1.6;
  if (shotFlash > 0) shotFlash -= dt * 6;
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.life -= dt;
    if (p.life <= 0) { parts.splice(i, 1); continue; }
    if (p.d) {
      const pr = project(p.d);
      if (pr) { p.sx = pr.sx + (p.ox || 0); p.sy = pr.sy + (p.oy || 0); }
      if (p.vx) { p.ox += p.vx * dt; p.oy += p.vy * dt; p.vy += 60 * dt; }
    } else {
      p.sx += p.vx * dt; p.sy += p.vy * dt; p.vy += 120 * dt;
    }
  }
  for (let i = tracers.length - 1; i >= 0; i--) { tracers[i].t += dt; if (tracers[i].t > .12) tracers.splice(i, 1); }
}

function drawDrone(d, pr, t) {
  const s = pr.size;
  sc.save();
  sc.translate(pr.sx, pr.sy);
  if (d.fall) sc.rotate(Math.sin(d.frot) * .8);
  const bodyW = 15 * s, bodyH = 5.4 * s;
  const bodyG = sc.createLinearGradient(0, -bodyH, 0, bodyH);
  bodyG.addColorStop(0, '#3e4654');
  bodyG.addColorStop(.5, '#232a36');
  bodyG.addColorStop(1, '#141a24');
  rrFill(-bodyW / 2, -bodyH / 2, bodyW, bodyH, 2.6 * s, bodyG);
  rrFill(-bodyW * .18, -bodyH * 1.5, bodyW * .36, bodyH * 1.1, 1.6 * s, '#2c3442');
  circFill(0, -bodyH * 1.7, 1.5 * s, '#e83a3a');
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([ax, ay], i) => {
    sc.strokeStyle = '#1a2028';
    sc.lineWidth = 1.8 * s;
    sc.beginPath();
    sc.moveTo(ax * bodyW * .3, ay * bodyH * .2);
    sc.lineTo(ax * bodyW * .62, ay * bodyH * .78);
    sc.stroke();
    const rx = ax * bodyW * .68, ry = ay * bodyH * .86;
    if (!d.fall) {
      sc.fillStyle = 'rgba(180,200,225,.32)';
      sc.beginPath();
      sc.ellipse(rx, ry, 9.4 * s, 1.7 * s, 0, 0, 7);
      sc.fill();
      sc.strokeStyle = 'rgba(140,160,190,.5)';
      sc.lineWidth = .8 * s;
      const sp = t * 40 * (i % 2 ? 1 : -1);
      sc.beginPath();
      sc.moveTo(rx - Math.cos(sp) * 9 * s, ry - Math.sin(sp) * 1.4 * s);
      sc.lineTo(rx + Math.cos(sp) * 9 * s, ry + Math.sin(sp) * 1.4 * s);
      sc.stroke();
    }
    const led = i < 2 ? '#ff4646' : '#46ff6e';
    if (Math.sin(t * 6 + i * 1.6) > -.2) circFill(rx, ry + 2.4 * s, 1.1 * s, led);
  });
  if (!d.fall) {
    sc.fillStyle = 'rgba(140,200,255,.85)';
    sc.fillRect(-bodyW * .34, -bodyH * .28, bodyW * .68, bodyH * .3);
  }
  sc.restore();
}

function drawScene(t) {
  const sky = skyNow();
  const sg = sc.createLinearGradient(0, 0, 0, horizon + 30);
  sg.addColorStop(0, sky.top);
  sg.addColorStop(1, sky.bot);
  sc.fillStyle = sg;
  sc.fillRect(0, 0, sceneW, sceneH);

  const night = 1 - sky.day;
  stars.forEach(s => {
    const a = night * (.4 + .6 * Math.abs(Math.sin(t * .0012 + s.tw)));
    if (a > .05) { sc.fillStyle = 'rgba(220,230,255,' + a.toFixed(2) + ')'; sc.fillRect(s.x, s.y, s.s, s.s); }
  });

  if (cycleT > .24 && cycleT < .76) {
    const sunA = (cycleT - .25) / .5 * Math.PI;
    const sx2 = sceneW * (.12 + (cycleT - .25) / .5 * .76);
    const sy2 = horizon - Math.sin(sunA) * sceneH * .5 + 8;
    const sg2 = sc.createRadialGradient(sx2, sy2, 2, sx2, sy2, 46);
    sg2.addColorStop(0, 'rgba(255,244,214,.9)');
    sg2.addColorStop(.18, 'rgba(255,214,140,.55)');
    sg2.addColorStop(1, 'rgba(255,200,120,0)');
    sc.fillStyle = sg2;
    sc.fillRect(sx2 - 50, sy2 - 50, 100, 100);
    sc.fillStyle = '#fff2cc';
    sc.beginPath(); sc.arc(sx2, sy2, 9, 0, 7); sc.fill();
  }
  if (night > .45) {
    const mt = cycleT < .5 ? cycleT + .5 : cycleT - .5;
    const mx = sceneW * (.15 + mt * .7);
    const my = horizon - Math.sin(mt / .5 * Math.PI) * sceneH * .45 + 10;
    sc.fillStyle = 'rgba(228,236,248,.92)';
    sc.beginPath(); sc.arc(mx, my, 8, 0, 7); sc.fill();
    sc.fillStyle = 'rgba(180,196,224,.5)';
    sc.beginPath(); sc.arc(mx - 2.6, my - 2, 2.2, 0, 7); sc.fill();
    sc.beginPath(); sc.arc(mx + 2.8, my + 2.4, 1.4, 0, 7); sc.fill();
  }

  clouds.forEach(c => {
    c.x += c.v * .016;
    if (c.x > sceneW + c.w) c.x = -c.w;
    const cc = sky.day > .5 ? 'rgba(255,255,255,.5)' : 'rgba(120,136,176,' + (.25 + night * .2) + ')';
    sc.fillStyle = cc;
    for (let i = 0; i < 4; i++) {
      sc.beginPath();
      sc.ellipse(c.x + i * c.w * .22, c.y + Math.sin(i * 2.1) * 5, c.w * .27, c.w * .13, 0, 0, 7);
      sc.fill();
    }
  });

  sc.fillStyle = hexA(sky.fog, .8);
  sc.beginPath();
  sc.moveTo(0, horizon);
  for (let x = 0; x <= sceneW; x += 24) sc.lineTo(x, horizon - 14 - Math.sin(x * .008 + 1.2) * 16 - Math.sin(x * .021) * 9);
  sc.lineTo(sceneW, horizon + 4); sc.lineTo(0, horizon + 4);
  sc.closePath(); sc.fill();
  sc.fillStyle = hexA(sky.fog, .92);
  sc.beginPath();
  sc.moveTo(0, horizon);
  for (let x = 0; x <= sceneW; x += 20) sc.lineTo(x, horizon - 4 - Math.sin(x * .012 + 4) * 8);
  sc.lineTo(sceneW, horizon + 6); sc.lineTo(0, horizon + 6);
  sc.closePath(); sc.fill();

  const gr = sc.createLinearGradient(0, horizon, 0, sceneH);
  gr.addColorStop(0, sky.fog);
  gr.addColorStop(.25, sky.ground);
  gr.addColorStop(1, shade(sky.ground, -26));
  sc.fillStyle = gr;
  sc.fillRect(0, horizon + 2, sceneW, sceneH - horizon - 2);
  for (let i = 0; i < 26; i++) {
    const y = horizon + 6 + (i * i) * .42;
    if (y > sceneH) break;
    sc.fillStyle = 'rgba(0,0,0,' + (.05 + i * .012) + ')';
    sc.fillRect(0, y, sceneW, 1.4);
  }

  drones.map(d => ({ d, pr: project(d) })).filter(x => x.pr).sort((a, b) => b.d.dist - a.d.dist).forEach(({ d, pr }) => drawDrone(d, pr, t));

  parts.forEach(p => {
    let px = p.x, py = p.y;
    if (p.d) {
      const pr = project(p.d);
      if (!pr) return;
      px = pr.sx + (p.ox || 0) * (pr.size / 14);
      py = pr.sy + (p.oy || 0) * (pr.size / 14);
    }
    sc.fillStyle = p.col;
    sc.globalAlpha = clamp(p.life * 1.8, 0, 1);
    sc.fillRect(px - (p.size || 2) / 2, py - (p.size || 2) / 2, p.size || 2, p.size || 2);
    sc.globalAlpha = 1;
  });

  if (night > .2) {
    sc.fillStyle = 'rgba(8,12,32,' + (night * .3) + ')';
    sc.fillRect(0, 0, sceneW, sceneH);
  }
  const fogB = sc.createLinearGradient(0, horizon - 26, 0, horizon + 20);
  fogB.addColorStop(0, hexA(sky.fog, 0));
  fogB.addColorStop(1, hexA(sky.fog, .5));
  sc.fillStyle = fogB;
  sc.fillRect(0, horizon - 26, sceneW, 46);
}





function render(t) {
  drawScene(t);
  drawHUD(t);
  ctx.fillStyle = '#07090f';
  ctx.fillRect(0, 0, W, H);
  if (viewMode !== 'vr') {
    const cover = Math.max(W / sceneW, H / sceneH) * 1.02;
    const dw = sceneW * cover, dh = sceneH * cover;
    ctx.drawImage(scene, (W - dw) / 2, (H - dh) / 2, dw, dh);
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .3, W / 2, H / 2, Math.max(W, H) * .72);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(2,4,10,.5)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
    drawProgressBar();
    return;
  }
  drawProgressBar();
  const portrait = H > W;
  const R = (portrait ? Math.min(W / 2, H / 4) : Math.min(W * .26, H / 2)) * .98;
  const c1 = portrait ? [W / 2, H * .26] : [W / 2 - R - 2, H / 2];
  const c2 = portrait ? [W / 2, H * .76] : [W / 2 + R + 2, H / 2];
  [c1, c2].forEach((c, eye) => {
    const cx = c[0], cy = c[1];
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, 7);
    ctx.clip();
    const cover = Math.max(R * 2 / sceneW, R * 2 / sceneH) * 1.12;
    const dw = sceneW * cover;
    const dh = sceneH * cover;
    const eyeShift = (eye === 0 ? -3 : 3) * (R / 130);
    const shiftX = portrait ? 0 : eyeShift;
    const shiftY = portrait ? eyeShift : 0;
    ctx.drawImage(scene, cx - dw / 2 + shiftX, cy - dh / 2 + shiftY, dw, dh);
    const vg = ctx.createRadialGradient(cx, cy, R * .55, cx, cy, R);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(.75, 'rgba(4,8,16,.18)');
    vg.addColorStop(1, 'rgba(2,4,10,.72)');
    ctx.fillStyle = vg;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
    ctx.strokeStyle = 'rgba(140,200,255,.35)';
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(cx, cy, R - 1.4, 0, 7); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,120,120,.22)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, R - 4, 0, 7); ctx.stroke();
    ctx.restore();
  });
  if (portrait) {
    ctx.fillStyle = '#07090f';
    ctx.fillRect(W / 2 - 2, c1[1] + R, 4, c2[1] - R - c1[1] + 2);
    ctx.fillStyle = 'rgba(120,180,240,.25)';
    ctx.fillRect(W / 2 - 1, c1[1] + R, 2, c2[1] - R - c1[1] + 2);
  } else {
    ctx.fillStyle = '#07090f';
    ctx.fillRect(W / 2 - 2, c1[1] - R - 4, 4, R * 2 + 8);
    ctx.fillStyle = 'rgba(120,180,240,.25)';
    ctx.fillRect(W / 2 - 1, c1[1] - R, 2, R * 2);
  }
}

function showCard(title, subHtml, actions) {
  document.getElementById('cmTitle').textContent = title;
  document.getElementById('cardSub').innerHTML = subHtml;
  const box = document.getElementById('cardActions');
  box.innerHTML = '';
  actions.filter(a => a).forEach(a => {
    const b = document.createElement('button');
    b.className = 'btn ' + (a.cls || 'small');
    b.textContent = a.text;
    b.onclick = a.fn;
    box.appendChild(b);
  });
  document.getElementById('overlay').classList.add('show');
}

function hideCard() { document.getElementById('overlay').classList.remove('show'); }

function stopHunt() {
  prevState = 'menu';
  state = 'menu';
  sessionNum = 1;
  sessionTime = 0;
  document.querySelector('header').style.display = 'flex';
  drones = []; parts = []; tracers = []; 
  showToast('Охота остановлена · счёт ' + score);
  menuCard();
}

function showSessionEnd() {
  const acc = shotsFired ? Math.round(shotsHit / shotsFired * 100) : 0;
  S.best = Math.max(S.best, score);
  saveNow();
  showCard(
    'Сессия ' + sessionNum + ' завершена!',
    'Счёт: <b>' + score + '</b> · Точность: <b>' + acc + '%</b><br>Рекорд: <b>' + best + '</b>',
    [
      { text: 'Сессия ' + (sessionNum + 1) + ' · сложнее', cls: 'primary', fn: () => { sessionNum++; sessionTime = 0; score = 0; waveN = 1; downedInWave = 0; shotsFired = 0; shotsHit = 0; ammo = ammoMax; reloadT = 0; drones = []; parts = []; tracers = []; nextSpawn = .8; cycleT = .38; state = 'play'; hideCard(); } },
      { text: 'В меню', fn: () => { state = 'menu'; menuCard(); } }
    ]
  );
}

function menuCard() {
  const hb = document.getElementById('hudBar');
  if (hb) hb.style.display = 'none';
  document.querySelector('header').style.display = 'flex';
  const inProgress = state === 'play' || state === 'paused';
  if (state === 'play') { state = 'paused'; }
  showCard(
    'Охотник за дронами',
    'Охота на дроны, нарушившие границу заповедника.<br><br>Смена дня и ночи идёт непрерывно: днём дроны маскируются, ночью их выдают LED-огни.<br><br>Рекорд: <b>' + best + '</b>',
    [
      inProgress
        ? { text: 'Продолжить', cls: 'primary', fn: () => { hideCard(); state = 'play'; if (drones.length) { audio(); startAmbient(); } else startHunt(); } }
        : { text: 'Начать охоту', cls: 'primary', fn: () => { hideCard(); startHunt(); } },
      { text: 'Режим: ' + (viewMode === 'vr' ? 'VR-шлем' : 'Монитор'), fn: toggleMode },
      { text: 'Мануал', fn: showManual },
      inProgress ? { text: 'Стоп и сброс', fn: () => stopHunt() } : null
    ]
  );
}

function toggleMode() {
  viewMode = viewMode === 'vr' ? 'screen' : 'vr';
  S.mode = viewMode;
  saveNow();
  menuCard();
}

function showManual() {
  showCard(
    'Мануал',
    '<b>Обзор.</b> Водите мышью или пальцем — шлем поворачивается за вами. Нажмите на полку режима в меню, чтобы играть на весь экран или в VR-шлеме.' +
    '<b>Стрельба.</b> Наведите центр прицела на дрон — прицел пожелтеет и покажет дистанцию — и нажмите. На телефоне: первое касание — обзор, второе — выстрел.' +
    '<b>Патроны.</b> Магазин 8 выстрелов, перезарядка автоматическая (или клавиша R).' +
    '<b>Дроны.</b> Разведчики (10 очков), стремительные (15), тяжёлые — три попадания (25). Волны меняются каждые несколько сбитых.' +
    '<b>День и ночь.</b> Цикл непрерывный: ночью дроны выдают себя LED-огнями, днём их сложнее заметить.',
    [
      { text: 'Назад', cls: 'primary', fn: menuCard }
    ]
  );
}

function startHunt() {
  const hb = document.getElementById('hudBar');
  if (hb) hb.style.display = 'flex';
  document.querySelector('header').style.display = 'none';
  state = 'play';
  prevState = 'play';
  score = 0;
  waveN = 1;
  downedInWave = 0;
  shotsFired = 0; shotsHit = 0;
  ammo = ammoMax; reloadT = 0;
  drones = []; parts = []; tracers = [];
  cycleT = .38;
  nextSpawn = .8;
  hideCard();
  startAmbient();
  SND.start();
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(showToast.t);
  showToast.t = setTimeout(() => el.classList.remove('show'), 2600);
}

window.addEventListener('mousemove', e => {
  aimYaw = ((e.clientX / window.innerWidth) - .5) * 2 * YAW_MAX * 1.4;
  aimPitch = clamp(((e.clientY / window.innerHeight) - .5) * 2 * PITCH_MAX * 1.2, -PITCH_MAX, PITCH_MAX);
});

window.addEventListener('keydown', e => {
  if (e.code === 'KeyR' && state === 'play' && ammo < ammoMax) { reloadT = 1.1; SND.reload(); }
  if (e.code === 'Escape' && state !== 'menu') menuCard();
});
cv.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse') {
    if (state === 'play') { audio(); startAmbient(); fire(); }
    return;
  }
  e.preventDefault();
  audio(); startAmbient();
  if (state !== 'play') return;
  if (touchLookId === null) {
    touchLookId = e.pointerId;
    touchLast = { x: e.clientX, y: e.clientY };
  } else {
    fire();
  }
});
cv.addEventListener('pointermove', e => {
  if (e.pointerId !== touchLookId || !touchLast) return;
  aimYaw = clamp(aimYaw + (e.clientX - touchLast.x) * .0035, -YAW_MAX, YAW_MAX);
  aimPitch = clamp(aimPitch - (e.clientY - touchLast.y) * .0035, -PITCH_MAX, PITCH_MAX);
  yaw = aimYaw; pitch = aimPitch;
  touchLast = { x: e.clientX, y: e.clientY };
});
window.addEventListener('pointerup', e => {
  if (e.pointerId === touchLookId) { touchLookId = null; touchLast = null; }
});

document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play') menuCard(); });
window.addEventListener('keydown', e => { if (e.code === 'Escape' && viewMode === 'screen' && state === 'play') menuCard(); });

const ICON_SND_ON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/><path d="M19 6a8.5 8.5 0 0 1 0 12"/></svg>';
const ICON_SND_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>';

function initUI() {
  const stopBtn = document.getElementById('hStop');
  if (stopBtn) { stopBtn.onclick = null; stopBtn.addEventListener('click', () => { stopHunt(); }); }
  const hPause = document.getElementById('hPause');
  if (hPause) hPause.onclick = null;
  hPause.addEventListener('click', () => {
    if (state === 'play') { state = 'paused'; menuCard(); }
    else if (state === 'paused') { state = 'play'; hideCard(); }
  });
  const hScore = document.getElementById('hScore');
  const hShots = document.getElementById('hShots');
  const hHits = document.getElementById('hHits');
  document.getElementById('soundBtn').innerHTML = soundOn ? ICON_SND_ON : ICON_SND_OFF;
  document.getElementById('soundBtn').onclick = () => {
    soundOn = !soundOn;
    lsSet(K_SOUND, soundOn ? '1' : '0');
    document.getElementById('soundBtn').innerHTML = soundOn ? ICON_SND_ON : ICON_SND_OFF;
    if (master) master.gain.value = soundOn ? 0.5 : 0;
  };
}

function frame(ts) {
  const dt = Math.min(.05, (ts - lastFrame) / 1000 || .016);
  lastFrame = ts;
  update(dt, ts);
  render(ts);
  requestAnimationFrame(frame);
}

function resize() {
  const wrap = document.getElementById('vrWrap');
  const r = wrap.getBoundingClientRect();
  W = Math.round(r.width); H = Math.round(r.height);
  dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
if (window.ResizeObserver) new ResizeObserver(resize).observe(document.getElementById('vrWrap'));
window.addEventListener('resize', resize);

window.PU = {
  get S() { return S; },
  scene: () => state,
  viewMode: () => viewMode,
  menuOpen: () => menuCard(),
  stats: () => ({ score, wave: waveN, drones: drones.length, ammo, cycleT: +cycleT.toFixed(2), shotsFired, shotsHit }),
  save: saveNow,
  setSession: n => { sessionTime = n; }
};

function init() {
  initUI();
  resize();
  initDecor();
  menuCard();
  requestAnimationFrame(frame);
}

init();
