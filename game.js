'use strict';
/* Snake LIVE PRO - game engine.
 * An auto-playing snake follows a random Hamiltonian cycle (a closed path through all 400 cells), so it never
 * hits itself and always ends by filling the whole board. Gifts change the game state through the `Fx` object. */
const N = 14, C = 62, W = N * C, D = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const $ = id => document.getElementById(id);
const ld = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } };
const sv = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const rnd = n => Math.random() * n | 0, sleep = ms => new Promise(r => setTimeout(r, ms));
const cv = $("cv"), cx = cv.getContext("2d"); cv.width = cv.height = W;
const CFG = { oldGap: 50, startFill: 0.6, stepMs: 169, turboMs: 86, spawnMs: 2000, growEvery: 2 };   /* tunable constants. stepMs = base delay per step (164 ms + 3% = 169 ms); the speed slider scales it */
const S = { lvl: ld("lvl", 1), snake: [], dir: [1, 0], apples: [], cyc: null, pos: null, pre: 0, cnt: 0, skin: { h: 250, s: 100, l: 55 }, bc: 0, speedPct: ld("speedPct", 100), ag: false, turbo: 0, paused: true, lock: 0, fx: [], eaten: 0 };

/* ---------- sound engine: every sound has its own switch and volume ---------- */
const Snd = (() => {
  let ac = null, last = {};
  const cfg = Object.assign({}, ...["move", "eat", "gift", "turbo", "bomb", "win", "lose", "level", "fart"].map(n => ({ [n]: { on: true, vol: .8 } })));
  cfg.move.vol = .6; cfg.eat.vol = .7;   /* gentle defaults */
  const saved = ld("snd", {}); for (const k in saved) if (cfg[k]) Object.assign(cfg[k], saved[k]);
  const ctx = () => ac || (ac = new (window.AudioContext || window.webkitAudioContext)());
  function tone(f, d, type, to, v) { try { const a = ctx(), t = a.currentTime, o = a.createOscillator(), g = a.createGain(); o.type = type || "sine"; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + d); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.2 * v, t + .004); g.gain.exponentialRampToValueAtTime(.0005, t + d);   /* soft 4 ms attack: no harsh clicks */ o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + d); } catch (e) {} }
  function noise(d, hz, v) { try { const a = ctx(), t = a.currentTime, len = a.sampleRate * d | 0, b = a.createBuffer(1, len, a.sampleRate), x = b.getChannelData(0); for (let i = 0; i < len; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2); const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); s.buffer = b; f.type = "bandpass"; f.frequency.value = hz; g.gain.value = .9 * v; s.connect(f); f.connect(g); g.connect(a.destination); s.start(t); } catch (e) {} }
  const bank = {
    /* turn = premium mechanical keyboard "thock": key-down click + low body + soft key-up, slightly different every time */
    move: v => { const k = 1 + (Math.random() - .5) * .16;
      noise(.012, 2600 * k, v * .55); tone(190 * k, .09, "triangle", 95 * k, v * .9); setTimeout(() => noise(.008, 4200, v * .25), 55); },
    /* apple = soft bubble pop: rising "bloop" and a tiny pop at the end, pitch varies a little */
    eat: v => { const k = 1 + (Math.random() - .5) * .3;
      tone(420 * k, .11, "sine", 980 * k, v * .8); setTimeout(() => tone(1500 * k, .05, "sine", 700, v * .25), 40); noise(.02, 5000, v * .12); },
    gift: v => tone(880, .12, "sine", 0, v),
    turbo: v => tone(500, .4, "square", 1200, v * .6),
    bomb: v => { noise(.5, 300, v); tone(90, .6, "sawtooth", 30, v); },
    win: v => { tone(523, .2, "square", 0, v * .6); setTimeout(() => tone(784, .35, "square", 0, v * .6), 180); },
    lose: v => tone(200, .6, "sawtooth", 60, v),
    level: v => { tone(660, .12, "triangle", 0, v); setTimeout(() => tone(990, .2, "triangle", 0, v), 120); },
    fart: v => tone(140, .5, "sawtooth", 50, v)
  };
  return { cfg, resume() { try { ctx().resume(); } catch (e) {} }, save() { sv("snd", cfg); },
    play(n) { const c = cfg[n]; if (!c || !c.on || !c.vol) return; const now = Date.now(); if (n === "eat" && now - (last.eat || 0) < 60) return; last[n] = now; bank[n](c.vol); } };
})();

/* ---------- background music ---------- */
const Music = { el: null, vol: ld("musicVol", .5),
  load(file) { if (this.el) { this.el.pause(); URL.revokeObjectURL(this.el.src); } this.el = new Audio(URL.createObjectURL(file)); this.el.loop = true; this.el.volume = this.vol; if (!S.paused) this.el.play().catch(() => {}); },
  toggle() { if (!this.el) return; this.el.paused ? this.el.play().catch(() => {}) : this.el.pause(); },
  setVol(v) { this.vol = v; sv("musicVol", v); if (this.el) this.el.volume = v; },
  start() { if (this.el && this.el.paused) this.el.play().catch(() => {}); } };

/* hooks are replaced by gift-system.js (popup templates) */
const Hooks = { banner: (k, v) => k === "win" ? ["YOU WIN! NEXT LEVEL " + v.level, v.tier] : ["GAME OVER", "LEVEL " + v.level], level: () => {} };
const tier = l => l < 5 ? "EASY" : l < 10 ? "NORMAL" : l < 20 ? "HARD" : "MAX DIFFICULTY";

/* ---------- Hamiltonian cycle ---------- */
function genCycle(){
 const R=N/2,m=new Uint8Array(R*R),inT=new Uint8Array(R*R),fr=[];
 const add=(X,Y)=>{inT[Y*R+X]=1;for(const[dx,dy,b,o]of[[0,-1,1,4],[1,0,2,8],[0,1,4,1],[-1,0,8,2]]){const a=X+dx,c=Y+dy;if(a>=0&&c>=0&&a<R&&c<R&&!inT[c*R+a])fr.push([X,Y,a,c,b,o])}};
 add(rnd(R),rnd(R));
 while(fr.length){const i=rnd(fr.length),[X,Y,a,c,b,o]=fr[i];fr[i]=fr[fr.length-1];fr.pop();if(inT[c*R+a])continue;m[Y*R+X]|=b;m[c*R+a]|=o;add(a,c)}
 const nb=[];
 for(let y=0;y<N;y++)for(let x=0;x<N;x++){
  const k=m[(y>>1)*R+(x>>1)],qx=x&1,qy=y&1,L=[];
  if(!(k&(qx?2:8)))L.push((y^1)*N+x);
  if(!(k&(qy?4:1)))L.push(y*N+(x^1));
  if(k&(qy?4:1))L.push((qy?y+1:y-1)*N+x);
  if(k&(qx?2:8))L.push(y*N+(qx?x+1:x-1));
  nb[y*N+x]=L}
 const cyc=[0];let p=-1,c=0;
 for(;;){const L=nb[c],nx=L[0]===p?L[1]:L[0];if(nx===0||cyc.length>N*N)break;cyc.push(nx);p=c;c=nx}
 {const M=N*N,P=new Int16Array(M);cyc.forEach((q,i)=>P[q]=i);
  const adj=(a,b)=>Math.abs((a%N)-(b%N))+Math.abs((a/N|0)-(b/N|0))===1;
  for(let it=0;it<30000;it++){
   const u=cyc[rnd(M)],d=D[rnd(4)],vx=(u%N)+d[0],vy=(u/N|0)+d[1];
   if(vx<0||vy<0||vx>=N||vy>=N)continue;
   let i=P[u],j=P[vy*N+vx];if(i>j){const t=i;i=j;j=t}
   if(j-i<2||j-i>M-2||!adj(cyc[i+1],cyc[(j+1)%M]))continue;
   for(let a=i+1,b=j;a<b;a++,b--){const t=cyc[a];cyc[a]=cyc[b];cyc[b]=t;P[cyc[a]]=a;P[cyc[b]]=b}}}
 if(Math.random()<.5)cyc.reverse();
 S.cyc=cyc;S.pos=new Int16Array(N*N);cyc.forEach((q,i)=>S.pos[q]=i)}

/* ---------- apples ---------- */
function trailApple(n, gold) {           /* new apples appear in the free cells right behind the tail */
  if (!S.snake.length || !S.pos) return;
  const M = N * N, P = S.pos, tl = S.snake[S.snake.length - 1], i = P[tl.y * N + tl.x];
  const occ = new Set(S.snake.map(p => p.y * N + p.x)); S.apples.forEach(a => occ.add(a.y * N + a.x));
  for (let k = 1; k < M && n > 0; k++) { const c = S.cyc[(i - k + M) % M]; if (!occ.has(c)) { S.apples.push({ x: c % N, y: c / N | 0, c: gold ? "o" : 0 }); occ.add(c); n--; } }
}
const addApples = (n, gold) => trailApple(n, gold);

/* ---------- levels ---------- */
function showBanner(kind, extra) { const [a, b] = Hooks.banner(kind, Object.assign({ level: S.lvl }, extra || {})); $("b1").textContent = a; $("b2").textContent = b || ""; $("ban").style.display = "block"; }
function newLevel() {
  S.eaten = 0; S.cnt = 0; S.apples = []; genCycle();
  const M = N * N, s = rnd(M);
  S.snake = [0, 1, 2].map(i => { const q = S.cyc[(s - i + M) % M]; return { x: q % N, y: q / N | 0, c: 2 - i }; }); S.bc = 3;   /* c = body-segment counter: flag stripes stay attached to the body */
  S.dir = [S.snake[0].x - S.snake[1].x, S.snake[0].y - S.snake[1].y];
  const want = Math.round((M - 3 - CFG.oldGap) * CFG.startFill), skips = M - 3 - want;   /* start apples = 60% of the old rule (cells - 3 - 50): 40% fewer, so a level lasts longer */
  const skip = new Set(); for (let j = 0; j < skips; j++) { const lo = Math.floor(j * (M - 3) / skips), hi = Math.floor((j + 1) * (M - 3) / skips); skip.add(1 + lo + rnd(Math.max(1, hi - lo))); }   /* one apple-less cell per equal slice of the path: exactly `skips` distinct cells */   /* apple-less cells, spread over the whole path */
  for (let k = 1; k <= M - 3; k++) { if (skip.has(k)) continue; const q = S.cyc[(s + k) % M]; S.apples.push({ x: q % N, y: q / N | 0, c: 0 }); }
  S.pre = S.apples.length;
  $("lvl").textContent = "LEVEL " + S.lvl; sv("lvl", S.lvl); S.lock = 0; $("ban").style.display = "none"; Hooks.level(S.lvl);
}
function win() { S.lock = 1; Snd.play("win"); showBanner("win", { level: S.lvl + 1, tier: tier(S.lvl + 1) }); setTimeout(() => { S.lvl++; newLevel(); }, 2200); }
function die() { if (S.lock) return; S.lock = 1; Snd.play("lose"); showBanner("lose"); setTimeout(newLevel, 1800); }
function rip() { const o = $("over"); o.textContent = ""; o.append("RIP", document.createElement("br"), "LIVE ⚰️"); o.style.display = "flex"; Snd.play("lose"); S.lock = 1; setTimeout(() => { o.style.display = "none"; S.lvl = 1; newLevel(); }, 3500); }
function bomb() { const x = rnd(N), y = rnd(N); Snd.play("bomb"); S.fx.push({ t: "boom", x, y, u: Date.now() + 700 }); S.apples = S.apples.filter(a => Math.hypot(a.x - x, a.y - y) > 2.2); S.pre = Math.min(S.pre, S.apples.length); }

/* ---------- one game step: human-like steering that is always safe ----------
 * The board keeps a closed path (cycle) through all cells. The snake's body is always an ordered stretch of that path, so every cell at
 * "cycle distance" 1 .. dT-1 in front of the head is guaranteed free. The snake may jump to ANY neighbouring cell inside that safe zone, which
 * lets it cut straight toward the nearest apple (like a person would) without ever touching its own body or trapping itself.
 * With no apple in reach it simply follows its own tail trail along the path. */
function step() {
  if (S.paused || S.lock) return;
  const M = N * N, P = S.pos, L = S.snake.length, h = S.snake[0], tl = S.snake[L - 1], ih = P[h.y * N + h.x];
  if (L >= M) return win();
  const dT = (P[tl.y * N + tl.x] - ih + M) % M, lim = Math.max(1, dT - 1);        /* safe zone: cycle distance 1 .. lim in front of the head */
  let best = null, bm = 1e9;
  for (const a of S.apples) {                                                      /* target: the nearest apple (straight-line) inside the safe zone */
    const da = (P[a.y * N + a.x] - ih + M) % M; if (da < 1 || da > lim) continue;
    const md = Math.abs(a.x - h.x) + Math.abs(a.y - h.y); if (md < bm || (md === bm && da < best.da)) { bm = md; best = { a, da }; }
  }
  const maxd = best ? best.da : 1, cs = [];                                        /* never jump past the target apple; no target = follow the path */
  for (const d of D) {
    const x = h.x + d[0], y = h.y + d[1]; if (x < 0 || y < 0 || x >= N || y >= N) continue;
    const dn = (P[y * N + x] - ih + M) % M; if (dn < 1 || dn > maxd) continue;
    cs.push({ x, y, d, dn, md: best ? Math.abs(best.a.x - x) + Math.abs(best.a.y - y) : 0, straight: d[0] === S.dir[0] && d[1] === S.dir[1] ? 1 : 0 });
  }
  if (!cs.length) return win();                                                    /* cannot happen: the next cell of the path is always a candidate */
  cs.sort((u, v) => u.md - v.md || v.straight - u.straight || v.dn - u.dn);        /* closest to the apple, then keep going straight, then the bigger safe jump */
  const pk = cs[0], d = pk.d;
  if (d[0] !== S.dir[0] || d[1] !== S.dir[1]) Snd.play("move");
  S.dir = d; S.snake.unshift({ x: pk.x, y: pk.y, c: S.bc++ });
  const ai = S.apples.findIndex(a => a.x === pk.x && a.y === pk.y); let grow = false;
  if (ai >= 0) { S.apples.splice(ai, 1); S.eaten++; Snd.play("eat"); if (S.pre > 0) { S.pre--; grow = true; } else { S.cnt++; grow = S.cnt % CFG.growEvery === 0; } }
  if (!grow) S.snake.pop();
}

/* ---------- effects used by gifts ---------- */
const Fx = {
  snakeColor() { S.skin = { h: rnd(360), s: 100, l: 55 }; },
  appleColor() { S.ag = !S.ag; },
  coins() { addApples(5, true); Snd.play("gift"); },
  fart() { Snd.play("fart"); S.fx.push({ t: "em", e: "💨", x: S.snake[0].x, y: S.snake[0].y, u: Date.now() + 1200 }); },
  bomb,
  turbo(ms) { S.turbo = Date.now() + (ms || 10000); Snd.play("turbo"); },
  gameOver: die,
  ripLive: rip,
  none() {}
};

/* ---------- country flags: real mini-flag artwork printed on the snake (one flag per 2 body cells) ---------- */
function star(c, x, y, r) { c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * .4 : r; c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } c.closePath(); c.fill(); }
function disc(c, x, y, r) { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); }
const FlagArt = {
  usa(c, w, h) {            /* 13 red/white stripes, navy canton with white stars */
    const sh = h / 13; for (let i = 0; i < 13; i++) { c.fillStyle = i % 2 ? "#ffffff" : "#b22234"; c.fillRect(0, i * sh, w, sh + 1); }
    const cw = w * .42, ch = sh * 7; c.fillStyle = "#3c3b6e"; c.fillRect(0, 0, cw, ch); c.fillStyle = "#ffffff";
    for (let r = 0; r < 3; r++) for (let q = 0; q < 4; q++) star(c, cw * (q + .5) / 4, ch * (r + .5) / 3, ch / 8.5);
  },
  brazil(c, w, h) {         /* green field, yellow diamond, blue globe with a white band */
    c.fillStyle = "#009b3a"; c.fillRect(0, 0, w, h);
    c.fillStyle = "#fedf00"; c.beginPath(); c.moveTo(w * .5, h * .08); c.lineTo(w * .9, h * .5); c.lineTo(w * .5, h * .92); c.lineTo(w * .1, h * .5); c.closePath(); c.fill();
    c.fillStyle = "#002776"; disc(c, w / 2, h / 2, h * .3);
    c.strokeStyle = "#ffffff"; c.lineWidth = h * .06; c.beginPath(); c.arc(w / 2, h * .85, h * .5, 4.14, 5.28); c.stroke();
  },
  uzbekistan(c, w, h) {     /* blue / white / green with thin red lines, white crescent and 12 stars */
    const b = h * .335, r = h * .02, m = h * .29;
    c.fillStyle = "#1eb4e8"; c.fillRect(0, 0, w, b); c.fillStyle = "#ce1126"; c.fillRect(0, b, w, r + 1);
    c.fillStyle = "#ffffff"; c.fillRect(0, b + r, w, m); c.fillStyle = "#ce1126"; c.fillRect(0, b + r + m, w, r + 1);
    c.fillStyle = "#27ae48"; c.fillRect(0, b + 2 * r + m, w, h);
    c.fillStyle = "#ffffff"; disc(c, w * .12, b * .5, b * .36); c.fillStyle = "#1eb4e8"; disc(c, w * .12 + b * .13, b * .5, b * .3);
    c.fillStyle = "#ffffff"; for (let row = 0; row < 3; row++) for (let i = 0; i < 3 + row; i++) star(c, w * (.25 + i * .05), b * (.22 + row * .28), b * .11);
  },
  uk(c, w, h) {             /* Union Jack: blue field, white and red diagonals, white and red cross */
    c.fillStyle = "#012169"; c.fillRect(0, 0, w, h);
    c.strokeStyle = "#ffffff"; c.lineWidth = h * .2; c.beginPath(); c.moveTo(0, 0); c.lineTo(w, h); c.moveTo(w, 0); c.lineTo(0, h); c.stroke();
    c.strokeStyle = "#c8102e"; c.lineWidth = h * .08; c.beginPath(); c.moveTo(0, 0); c.lineTo(w, h); c.moveTo(w, 0); c.lineTo(0, h); c.stroke();
    c.fillStyle = "#ffffff"; c.fillRect(w / 2 - h * .17, 0, h * .34, h); c.fillRect(0, h / 2 - h * .17, w, h * .34);
    c.fillStyle = "#c8102e"; c.fillRect(w / 2 - h * .1, 0, h * .2, h); c.fillRect(0, h / 2 - h * .1, w, h * .2);
  },
  turkey(c, w, h) {         /* red field, white crescent and star */
    c.fillStyle = "#e30a17"; c.fillRect(0, 0, w, h); const x0 = w * .36, R = h * .31;
    c.fillStyle = "#ffffff"; disc(c, x0, h / 2, R); c.fillStyle = "#e30a17"; disc(c, x0 + R * .28, h / 2, R * .8); c.fillStyle = "#ffffff"; star(c, x0 + R * 1.25, h / 2, R * .42);
  },
  germany(c, w, h) {        /* black, red, gold horizontal stripes */
    c.fillStyle = "#1b1b1b"; c.fillRect(0, 0, w, h / 3 + 1); c.fillStyle = "#dd0000"; c.fillRect(0, h / 3, w, h / 3 + 1); c.fillStyle = "#ffce00"; c.fillRect(0, h * 2 / 3, w, h / 3 + 1);
  },
  japan(c, w, h) {          /* white field with the red sun */
    c.fillStyle = "#ffffff"; c.fillRect(0, 0, w, h); c.fillStyle = "#bc002d"; disc(c, w / 2, h / 2, h * .3);
  },
  france(c, w, h) {         /* blue, white, red vertical stripes */
    c.fillStyle = "#0055a4"; c.fillRect(0, 0, w / 3 + 1, h); c.fillStyle = "#ffffff"; c.fillRect(w / 3, 0, w / 3 + 1, h); c.fillStyle = "#ef4135"; c.fillRect(w * 2 / 3, 0, w / 3 + 1, h);
  }
};
/* ---------- the flag snake: the HEAD is the whole flag, the BODY is one long flag-style ribbon ----------
 * Stripes run along the full length of the body (and bend with it). Flags with an emblem keep the emblem undistorted:
 * it is repeated every LONG_EVERY cells instead of being stretched. j = position counted from the tail (0 = tail), so the skin travels with the snake. */
const LONG_EVERY = 9, LONG_AT = 4;
function bands(c, Wd, list) { let y = -Wd / 2; for (const [f, col] of list) { c.fillStyle = col; c.fillRect(-C / 2 - .5, y, C + 1, f * Wd + .6); y += f * Wd; } }
function emblemCell(j) { return j % LONG_EVERY === LONG_AT; }
const LongFlag = {      /* each function draws ONE body cell in local coordinates: x along the body (tail -> head), y across, centre = cell centre */
  germany(c, j, L, Wd) { bands(c, Wd, [[1 / 3, "#1b1b1b"], [1 / 3, "#dd0000"], [1 / 3, "#ffce00"]]); },
  france(c, j, L, Wd) { const f = (j + .5) / L; c.fillStyle = f < 1 / 3 ? "#0055a4" : f < 2 / 3 ? "#ffffff" : "#ef4135"; c.fillRect(-C / 2 - .5, -Wd / 2, C + 1, Wd); },
  usa(c, j, L, Wd) {    /* red/white stripes the whole length, navy canton with stars at the tail end (the hoist) */
    const sh = Wd / 13; for (let i = 0; i < 13; i++) { c.fillStyle = i % 2 ? "#ffffff" : "#b22234"; c.fillRect(-C / 2 - .5, -Wd / 2 + i * sh, C + 1, sh + .6); }
    if (j < 3) { const ch = sh * 7; c.fillStyle = "#3c3b6e"; c.fillRect(-C / 2 - .5, -Wd / 2, C + 1, ch); c.fillStyle = "#ffffff";
      for (let r = 0; r < 3; r++) for (let q = 0; q < 5; q++) { const gx = (q + .5) / 5 * 3 * C - (j * C + C / 2); if (Math.abs(gx) <= C / 2) star(c, gx, -Wd / 2 + ch * (r + .5) / 3, ch / 7.5); } }
  },
  uzbekistan(c, j, L, Wd) {
    bands(c, Wd, [[.335, "#1eb4e8"], [.02, "#ce1126"], [.29, "#ffffff"], [.02, "#ce1126"], [.335, "#27ae48"]]);
    if (emblemCell(j)) { const cy = -Wd / 2 + Wd * .335 / 2; c.fillStyle = "#ffffff"; disc(c, -C * .12, cy, Wd * .13); c.fillStyle = "#1eb4e8"; disc(c, -C * .12 + Wd * .045, cy, Wd * .11); c.fillStyle = "#ffffff"; for (let i = 0; i < 3; i++) star(c, C * (.08 + i * .13), cy, Wd * .04); }
  },
  uk(c, j, L, Wd) {     /* blue field, white-red cross arm along the body, a cross-bar at every emblem cell */
    c.fillStyle = "#012169"; c.fillRect(-C / 2 - .5, -Wd / 2, C + 1, Wd);
    c.fillStyle = "#ffffff"; c.fillRect(-C / 2 - .5, -Wd * .17, C + 1, Wd * .34); c.fillStyle = "#c8102e"; c.fillRect(-C / 2 - .5, -Wd * .1, C + 1, Wd * .2);
    if (emblemCell(j)) { c.fillStyle = "#ffffff"; c.fillRect(-C * .17, -Wd / 2, C * .34, Wd); c.fillStyle = "#c8102e"; c.fillRect(-C * .1, -Wd / 2, C * .2, Wd); }
  },
  japan(c, j, L, Wd) { c.fillStyle = "#ffffff"; c.fillRect(-C / 2 - .5, -Wd / 2, C + 1, Wd); if (emblemCell(j)) { c.fillStyle = "#bc002d"; disc(c, 0, 0, Wd * .34); } },
  brazil(c, j, L, Wd) {
    c.fillStyle = "#009b3a"; c.fillRect(-C / 2 - .5, -Wd / 2, C + 1, Wd);
    if (emblemCell(j)) { c.fillStyle = "#fedf00"; c.beginPath(); c.moveTo(-C / 2, 0); c.lineTo(0, -Wd * .46); c.lineTo(C / 2, 0); c.lineTo(0, Wd * .46); c.closePath(); c.fill(); c.fillStyle = "#002776"; disc(c, 0, 0, Wd * .24); }
  },
  turkey(c, j, L, Wd) {
    c.fillStyle = "#e30a17"; c.fillRect(-C / 2 - .5, -Wd / 2, C + 1, Wd);
    if (emblemCell(j)) { c.fillStyle = "#ffffff"; disc(c, -C * .1, 0, Wd * .3); c.fillStyle = "#e30a17"; disc(c, -C * .1 + Wd * .08, 0, Wd * .24); c.fillStyle = "#ffffff"; star(c, C * .2, 0, Wd * .13); }
  }
};
const FlagTex = {       /* the head: the complete flag as one picture (3:2), drawn at 2x for sharpness */
  cache: {},
  head(code) {
    const key = code + ":" + C; if (this.cache[key]) return this.cache[key];
    const cv2 = document.createElement("canvas"); cv2.width = Math.round(C * 1.5 * 2); cv2.height = Math.round(C * 2);
    FlagArt[code](cv2.getContext("2d"), cv2.width, cv2.height); return (this.cache[key] = cv2);
  }
};
function drawFlagBody(sn, pts, code) {
  const Wd = C * .92, L = sn.length, art = LongFlag[code];
  cx.lineCap = "round"; cx.lineJoin = "round"; cx.beginPath(); pts.forEach((p, i) => i ? cx.lineTo(p[0], p[1]) : cx.moveTo(p[0], p[1]));
  cx.strokeStyle = "#a5aab0"; cx.lineWidth = Wd + 6; cx.stroke();          /* thin light outline: dark stripes stay visible on the black board */
  for (let i = L - 1; i >= 1; i--) {                                       /* tail up to the cell behind the head */
    const p = sn[i], nx = sn[i - 1], dx = nx.x - p.x, dy = nx.y - p.y;
    cx.save(); cx.translate(p.x * C + C / 2, p.y * C + C / 2);
    if (dx === -1) cx.scale(-1, 1); else if (dy === 1) cx.rotate(Math.PI / 2); else if (dy === -1) cx.rotate(-Math.PI / 2);   /* flag stays upright when going left or right */
    art(cx, L - 1 - i, L, Wd); cx.restore();
  }
  const hd = S.dir, fx = sn[0].x * C + C / 2 + hd[0] * C * .12, fy = sn[0].y * C + C / 2 + hd[1] * C * .12, hw = C * 1.5, hh = C;
  cx.fillStyle = "#e8eaed"; cx.fillRect(fx - hw / 2 - 3, fy - hh / 2 - 3, hw + 6, hh + 6);       /* head = the whole flag, upright, a little bigger than the body */
  cx.drawImage(FlagTex.head(code), fx - hw / 2, fy - hh / 2, hw, hh);
  return { fx, fy, hw, hh };
}

/* ---------- drawing (limited to about 30 fps to save battery) ---------- */
function draw(t) {
  if (t && t - (draw.l || 0) < 30) { requestAnimationFrame(draw); return; } draw.l = t || 0;
  cx.clearRect(0, 0, W, W); const now = Date.now(), k = C / 44;
  cx.font = (C * .78) + "px serif"; cx.textAlign = "center"; cx.textBaseline = "middle";
  /* apples: heartbeat pulse + gentle bobbing. Only the drawing moves; the apple's cell (collision) never changes. */
  for (const a of S.apples) {
    const ph = ((a.x * 7 + a.y * 13) % 10) * .63, s = 1 + .13 * Math.sin(now / 230 + ph), bob = Math.sin(now / 330 + ph) * C * .045;
    cx.save(); cx.translate(a.x * C + C / 2, a.y * C + C / 2 + bob); cx.scale(s, s);
    if (a.c === "o") {
      cx.fillStyle = "#ffd23f"; cx.strokeStyle = "#c98f00"; cx.lineWidth = 3 * k; cx.beginPath(); cx.arc(0, 2, C * .33, 0, 7); cx.fill(); cx.stroke();
      cx.fillStyle = "#fff9"; cx.beginPath(); cx.arc(-C * .1, -C * .02, C * .08, 0, 7); cx.fill();
      cx.fillStyle = "#8a5a00"; cx.fillRect(-1.5 * k, -C * .42, 3 * k, C * .14);
      cx.fillStyle = "#7bd84a"; cx.beginPath(); cx.ellipse(C * .12, -C * .32, C * .12, C * .06, -.5, 0, 7); cx.fill();
    } else cx.fillText(S.ag ? "🍏" : "🍎", 0, 2);
    cx.restore();
  }
  const sn = S.snake;
  if (sn.length) {
    const pts = sn.map(p => [p.x * C + C / 2, p.y * C + C / 2]); if (pts.length < 2) pts.push([pts[0][0] + .1, pts[0][1]]);
    cx.lineCap = "round"; cx.lineJoin = "round"; cx.lineWidth = C * .92; const sk = S.skin;
    if (sk.flag && FlagArt[sk.flag]) {
      drawFlagBody(sn, pts, sk.flag);
    } else if (sk.rainbow) {   /* rainbow: the hue runs along the body and slowly moves */
      for (let i = 0; i < pts.length - 1; i += 5) { cx.beginPath(); const e = Math.min(i + 6, pts.length); for (let j = i; j < e; j++) j === i ? cx.moveTo(pts[j][0], pts[j][1]) : cx.lineTo(pts[j][0], pts[j][1]); cx.strokeStyle = "hsl(" + ((i * 4 + now / 12) % 360) + " 100% 55%)"; cx.stroke(); }
    } else {
      cx.beginPath(); pts.forEach((p, i) => i ? cx.lineTo(p[0], p[1]) : cx.moveTo(p[0], p[1])); cx.strokeStyle = "hsl(" + sk.h + " " + sk.s + "% " + sk.l + "%)"; cx.stroke();
    }
    if (!sk.flag) {          /* the dotted body is only for plain colors; flags stay clean */
      cx.fillStyle = "#000"; cx.beginPath();
      for (const p of pts) for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const dx = p[0] + a * C * .2, dy = p[1] + b * C * .2; cx.moveTo(dx + 3.2 * k, dy); cx.arc(dx, dy, 3.2 * k, 0, 7); }
      cx.fill();
    }
    const px = pts[0][0], py = pts[0][1], d = S.dir, ex = -d[1], ey = d[0];
    if (sk.flag && FlagArt[sk.flag]) {          /* eyes on the flag head so it still looks like a snake */
      const horiz = d[0] !== 0, hw = C * 1.5, hh = C, fx = px + d[0] * C * .12, fy = py + d[1] * C * .12, fwd = (horiz ? hw : hh) * .3, spr = (horiz ? hh : hw) * .26;
      for (const s of [-1, 1]) { const x = fx + d[0] * fwd + ex * s * spr, y = fy + d[1] * fwd + ey * s * spr;
        cx.fillStyle = "#ffffff"; cx.beginPath(); cx.arc(x, y, C * .12, 0, 7); cx.fill(); cx.lineWidth = 2; cx.strokeStyle = "#222"; cx.stroke();
        cx.fillStyle = "#111"; cx.beginPath(); cx.arc(x + d[0] * C * .035, y + d[1] * C * .035, C * .06, 0, 7); cx.fill(); }
    } else {
      cx.fillStyle = "#ff2fa8"; for (const s of [-1, 1]) { cx.beginPath(); cx.arc(px + d[0] * 7 * k + ex * s * 9 * k, py + d[1] * 7 * k + ey * s * 9 * k, 8 * k, 0, 7); cx.fill(); }
      cx.fillStyle = "#fff"; for (const s of [-1, 1]) { cx.beginPath(); cx.arc(px + d[0] * 9 * k + ex * s * 9 * k, py + d[1] * 9 * k + ey * s * 9 * k, 3 * k, 0, 7); cx.fill(); }
    }
  }
  S.fx = S.fx.filter(f => f.u > now);
  for (const f of S.fx) { const q = (f.u - now) / 700;
    if (f.t === "boom") { cx.fillStyle = "rgba(255," + (150 * q | 0) + ",0," + q + ")"; cx.beginPath(); cx.arc(f.x * C + C / 2, f.y * C + C / 2, C * 3.5 * (1.2 - q * .6), 0, 7); cx.fill(); }
    else { cx.font = (C * 1.3) + "px serif"; cx.fillText(f.e, f.x * C + C / 2, f.y * C - (1 - (f.u - now) / 1200) * 30); } }
  requestAnimationFrame(draw);
}

/* ---------- main loop: constant speed, independent of the frame rate ---------- */
let lastT = 0, acc = 0;
function loop(t) {
  const sp = (Date.now() < S.turbo ? CFG.turboMs : CFG.stepMs) * 100 / (S.speedPct || 100);   /* speed slider: 100 = base speed */
  acc += Math.min(t - lastT, 200); lastT = t; let n = 0;
  while (acc >= sp && n++ < 4) { step(); acc -= sp; }
  if (acc >= sp) acc = 0;
  requestAnimationFrame(loop);
}
let spawnTimer = null;
const Game = {
  pause() { S.paused = true; }, resume() { S.paused = false; Music.start(); },
  restart() { S.lvl = 1; newLevel(); }, nextLevel() { S.lvl++; newLevel(); },
  setSpeed(p) { S.speedPct = Math.max(50, Math.min(150, +p || 100)); sv("speedPct", S.speedPct); },
  start() {
    newLevel(); draw(); requestAnimationFrame(t => { lastT = t; loop(t); });
    if (!spawnTimer) spawnTimer = setInterval(() => { if (!S.paused && !S.lock && (S.pre <= 0 || !S.apples.length)) trailApple(1); }, CFG.spawnMs);
    fit(); addEventListener("resize", fit);
  }
};
function fit() { const s = Math.min(innerWidth / 1080, innerHeight / 1920); $("stage").style.transform = "scale(" + s + ") translate(-50%,-50%)"; }
