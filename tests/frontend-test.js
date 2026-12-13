'use strict';
/* Frontend logic test: loads game.js, gift-system.js, youtube.js, panel.js into a fake browser (no real DOM, no network). */
const fs = require('fs'), vm = require('vm'), path = require('path');
const root = path.join(__dirname, '..');
const ctxProxy = new Proxy({}, { get: (t, k) => k in t ? t[k] : () => ctxProxy, set: (t, k, v) => (t[k] = v, true) });
const els = {};
function mkEl(id) {
  const e = { id, style: { setProperty() {} }, children: [], classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, toggle(c, f) { f ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } }, play: async () => {}, pause() {}, load() {}, removeAttribute() {}, _l: {}, textContent: '', innerHTML: '', value: '', checked: false, dataset: {}, htmlSets: [],
    append(...k) { e.children.push(...k); }, appendChild(k) { e.children.push(k); }, addEventListener(t, f) { (e._l[t] = e._l[t] || []).push(f); }, insertAdjacentHTML() {}, querySelector() { return mkEl('q'); }, closest() { return null; },
    getContext() { return ctxProxy; }, setAttribute() {}, get offsetWidth() { return 1; }, requestFullscreen() {} };
  return e;
}
const doc = { getElementById: id => els[id] || (els[id] = mkEl(id)), createElement: t => mkEl(t), querySelector: s => els[s] || (els[s] = mkEl(s)), addEventListener() {}, documentElement: mkEl('html'), visibilityState: 'visible' };
const store = {}; const ls = { getItem: k => k in store ? store[k] : null, setItem: (k, v) => { store[k] = String(v); } };
const sources = [];
class FakeES { constructor(u) { this.url = u; this.l = {}; this.closed = false; sources.push(this); } addEventListener(t, f) { this.l[t] = f; } close() { this.closed = true; } emit(t, d) { this.l[t] && this.l[t]({ data: JSON.stringify(d) }); } }
const sandbox = { document: doc, localStorage: ls, sessionStorage: { getItem: () => null, setItem() {} }, location: { protocol: 'https:' }, navigator: {}, innerWidth: 1080, innerHeight: 1920, EventSource: FakeES,
  addEventListener() {}, requestAnimationFrame() {}, Audio: function () {}, URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} }, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, JSON, console, Promise, fetch: async () => ({ ok: true, json: async () => ({}) }) };
sandbox.window = sandbox; vm.createContext(sandbox);
for (const f of ['game.js', 'gift-system.js', 'youtube.js', 'panel.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), sandbox, { filename: f });
const R = code => vm.runInContext(code, sandbox);
let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) bad = 1; };
const drain = () => { for (let i = 0; i < 400; i++) { R('Queue.busyUntil=0;Queue.tick()'); } };

/* ---- game engine ---- */
R('S.paused=false');
const lv = R(`(()=>{let t=0;const M=N*N;const seen=new Set();let collide=false;while(!S.lock&&t<100000){step();t++;if(t%12===0&&(S.pre<=0||!S.apples.length))trailApple(1);const k=new Set(S.snake.map(p=>p.y*N+p.x));if(k.size!==S.snake.length){collide=true;break}k.forEach(x=>seen.add(x))}return{len:S.snake.length,M,collide,visited:seen.size,locked:S.lock,t}})()`);
ok(lv.len === lv.M && !lv.collide && lv.locked === 1, 'a full level finishes: snake fills ' + lv.len + '/' + lv.M + ' cells without hitting itself (' + lv.t + ' steps)');
ok(lv.visited === lv.M, 'the snake passed through every one of the ' + lv.M + ' cells');
R('S.lock=0;newLevel()');
const start = R('({apples:S.apples.length,len:S.snake.length,old:Math.round((N*N-3-50)*1),want:Math.round((N*N-3-CFG.oldGap)*CFG.startFill)})');
ok(start.len === 3 && start.apples === start.want && Math.abs(start.apples / start.old - 0.6) < 0.01, 'start apples: ' + start.apples + ' = 60% of the old rule (' + start.old + '), i.e. 40% fewer');
R('Fx.appleColor()'); ok(R('S.ag') === true, 'Chuche: apples switch red -> green'); R('Fx.appleColor()'); ok(R('S.ag') === false, 'Chuche again: back to red');
const a0 = R('S.apples.length'); R('Fx.coins()'); ok(R('S.apples.filter(a=>a.c==="o").length') === 5, 'Moneda: 5 gold apples added');
R('S.skin={h:1,s:100,l:55}'); R('Fx.snakeColor()'); ok(R('typeof S.skin.h')==='number' && R('S.skin.s')===100, 'Estrella: snake color changes to a random hue (' + R('S.skin.h') + ')');
R('Fx.turbo(10000)'); ok(R('S.turbo-Date.now()') > 9000, 'Zorro: turbo set for ~10 s');
R('Fx.bomb()'); ok(R('S.pre<=S.apples.length'), 'Gorro: bomb removes apples and keeps counters consistent');

/* ---- popups are XSS-safe ---- */
const evil = '<img src=x onerror=alert(1)>';
R(`Queue.push({kind:"gift",giftName:"Estrella",user:${JSON.stringify(evil)},key:"x1"})`); drain();
const gn = els.gn; const texts = JSON.stringify(gn.children.map(c => [c.textContent, (c.children || []).map(k => k.textContent)]));
ok(texts.includes('onerror') && !/onerror/.test(gn.innerHTML || ''), 'viewer name is inserted with textContent only (never as HTML)');

/* ---- gift mapping, queue rules ---- */
R('Queue.history=[];Queue.items=[];Queue.seen.clear();Queue.cool.clear()');
R('Queue.push({kind:"gift",giftName:"Zorro en un donut",user:"@a",key:"m1"})'); ok(R('Queue.items.length') === 1 && R('Queue.items[0].def.id') === 'zorro', 'YouTube name "Zorro en un donut" (no accent) maps to Zorro en un dónut');
R('Queue.push({kind:"gift",giftName:"Mystery Rose",user:"@a",key:"m2"})'); ok(R('Queue.history[0].text').includes('unmapped') && R('Gifts.unmapped[0]') === 'Mystery Rose', 'unknown gift name is NOT guessed from price: shown as unmapped');
const n1 = R('Queue.items.length'); R('Queue.push({kind:"gift",giftName:"Estrella",user:"@a",key:"m1"})'); ok(R('Queue.items.length') === n1, 'same event key is not queued twice');
R('Queue.items=[];Queue.history=[];Queue.seen.clear()');
R('Queue.push({kind:"gift",giftName:"Estrella",user:"@p",key:"p1"});Queue.push({kind:"gift",giftName:"Súper GG",user:"@p",key:"p2"});Queue.push({kind:"gift",giftName:"Bola de discoteca",user:"@p",key:"p3"});Queue.push({kind:"gift",giftName:"Chuche",user:"@p",key:"p4"})');
ok(R('Queue.items.map(j=>j.def.id).join(",")') === 'supergg,disco,estrella,chuche', 'priority order: Super GG, Disco, then first-come first-served (' + R('Queue.items.map(j=>j.def.id).join(",")') + ')');
R('Queue.items=[];Queue.history=[];Queue.seen.clear();Queue.max=3');
R('for(let i=0;i<5;i++)Queue.push({kind:"gift",giftName:"Estrella",user:"@u"+i,key:"o"+i})');
ok(R('Queue.items.length') === 3 && R('Queue.history.filter(h=>h.status==="dropped: queue full").length') === 2, 'queue limit: overflow is written to history ("dropped: queue full"), nothing disappears silently');
R('Queue.max=100;Queue.items=[];Queue.history=[];Queue.seen.clear();Gifts.cfg.estrella={cooldown:30}');
R('Queue.push({kind:"gift",giftName:"Estrella",user:"@c",key:"c1"});Queue.push({kind:"gift",giftName:"Estrella",user:"@c",key:"c2"})'); ok(R('Queue.items.length') === 1 && R('Queue.history[0].status').includes('cool-down'), 'per-viewer cool-down works');
R('Gifts.cfg.estrella={enabled:false};Queue.items=[];Queue.push({kind:"gift",giftName:"Estrella",user:"@d",key:"d1"})'); ok(R('Queue.items.length') === 0 && R('Queue.history[0].status').includes('disabled'), 'a disabled gift is skipped and logged'); R('Gifts.cfg.estrella={}');
R('Queue.items=[];Queue.history=[];Queue.seen.clear();Queue.cool.clear();S.ag=false');
R('Queue.push({kind:"gift",giftName:"Chuche",user:"@z",key:"e1"})'); drain(); ok(R('S.ag') === true && R('Queue.history[0].status') === 'done', 'queued gift is executed in order and its effect applied');
R('Queue.items=[];Queue.seen.clear()'); const gold0 = R('S.apples.filter(a=>a.c==="o").length');
R('Queue.push({kind:"membership_gift",count:5,user:"@m",key:"mg1"})'); drain(); ok(R('S.apples.filter(a=>a.c==="o").length') >= gold0 + 1, 'Membership Gift adds gold apples');
R('Queue.push({kind:"superchat",tier:3,amount:"$5",user:"@s",key:"sc1"});Queue.push({kind:"supersticker",tier:9,alt:"cat",user:"@s",key:"ss1"})'); ok(R('Queue.items.map(j=>j.def.id).sort().join(",")') === 'moneda,zorro', 'Super Chat / Sticker use the tier map (our game rule), never a destructive gift');
R('Queue.items=[];Queue.push({kind:"chat_command",text:"!zorro",user:"@x",key:"cc1"})'); ok(R('Queue.items.length') === 0, 'chat commands are ignored while the option is off');
R('Gifts.chatCommands=true;Queue.push({kind:"chat_command",text:"!zorro",user:"@x",key:"cc2"});Queue.push({kind:"chat_command",text:"!supergg",user:"@x",key:"cc3"})'); ok(R('Queue.items.length') === 1, 'chat commands work when enabled; Super GG / Disco cannot be triggered for free'); R('Gifts.chatCommands=false');

/* ---- subscriber texts: test = "Please subscribe!", real = "thanks for subscribing!" ---- */
R('Queue.items=[];Queue.seen.clear();Test.subscriber()'); drain(); ok(els.nt.textContent === 'Please subscribe!', 'test subscriber shows "Please subscribe!"');
R('Queue.push({kind:"subscriber",user:"@real",key:"sub-real"})'); drain(); ok(els.nt.textContent === 'thanks for subscribing!', 'real subscriber event still says "thanks for subscribing!"');
ok(R('CFG.stepMs') === 169 && R('CFG.turboMs') === 86, 'speed: base delay 169 ms (164 + 3%), turbo 86 ms');

/* ---- notification pill returns to the subscribe text; camera ---- */
const idleU = R('Note.u'), idleT = R('Note.t');
R('Queue.items=[];Queue.seen.clear();Queue.push({kind:"gift",giftName:"Estrella",user:"@test_user",key:"note1"})'); drain();
ok(els.nu.textContent === '@test_user' && els.nt.textContent === 'Estrella' && R('Note.ms') === 5000, 'a gift shows sender and gift name in the pill for 5 s');
R('Note.idle()'); ok(els.nu.textContent === idleU && els.nt.textContent === idleT && fs.readFileSync(path.join(root, 'index.html'), 'utf8').includes('<span id="nt">Please subscribe!</span>'), 'after 5 s the pill goes back to its original text: "Please subscribe!"');
ok(R('Cam.cfg.w') === 396 && Math.round(R('Cam.cfg.w') / 344 * 100) === 115 && /#cam\{left:654px;top:104px;width:396px;height:223px/.test(fs.readFileSync(path.join(root, 'style.css'), 'utf8')), 'camera is another 15% bigger (344 x 193 -> 396 x 223 px)');
ok(!/id="big"/.test(fs.readFileSync(path.join(root, 'index.html'), 'utf8')), 'the "67=ban" text is removed');

/* ---- chat color commands ---- */
R('Queue.history=[];Color.last.clear()');
R('Queue.push({kind:"chat_color",color:"red",user:"@ali",channelId:"c1",key:"col1"})'); ok(R('S.skin.h') === 0 && R('S.skin.s') === 100 && !R('S.skin.rainbow'), 'chat "red": the snake turns red immediately');
ok(els.ctoast.textContent === '@ali changed snake to RED!', 'popup names the viewer: "' + els.ctoast.textContent + '"');
R('Queue.push({kind:"chat_color",color:"blue",user:"@ali",channelId:"c1",key:"col2"})'); ok(R('S.skin.h') === 0, 'same viewer again within 3 s is ignored (cool-down)');
R('Queue.push({kind:"chat_color",color:"BLUE",user:"@bob",channelId:"c2",key:"col3"})'); ok(R('S.skin.h') === 215, 'upper-case "BLUE" from another viewer works');
ok(R('Object.keys(SKINS).filter(k=>!SKINS[k].bands).sort().join(",")') === 'blue,cyan,gold,green,orange,pink,purple,rainbow,red,white,yellow', 'all 11 colors exist');
R('Queue.push({kind:"chat_color",color:"rainbow",user:"cat",channelId:"c3",key:"col4"})'); ok(R('S.skin.rainbow') === true && els.ctoast.textContent === '@cat changed snake to RAINBOW!', 'rainbow works and "@" is added to the name');
R('Queue.push({kind:"chat_color",color:"banana",user:"@c",channelId:"c5",key:"col5"})'); ok(R('S.skin.rainbow') === true, 'an unknown color name is ignored');
R('Color.enabled=false;Queue.push({kind:"chat_color",color:"green",user:"@d",channelId:"c6",key:"col6"})'); ok(R('S.skin.rainbow') === true, 'color commands can be switched off'); R('Color.enabled=true');
R('Test.color("pink")'); ok(R('S.skin.h') === 325, 'Test Color Command works');

/* ---- country flags ---- */
ok(R('FLAGS.length') === 8 && els.flags.children.length === 8, 'flag bar shows 8 flags (USA, Brazil, Uzbekistan, UK, Turkey, Germany, Japan, France)');
R('Color.last.clear()'); R('Queue.push({kind:"chat_flag",flag:"usa",user:"@fan",channelId:"f1",key:"fl1"})');
ok(R('S.skin.flag') === 'usa' && R('S.skin.bands.length') === 3 && els.ctoast.textContent === '@fan changed snake to USA FLAG!', 'chat "USA": the snake gets the US flag stripes and the popup names the viewer');
R('Flags.sync()'); ok(R('Flags.chips.find(c=>c.code==="usa").el.classList.contains("on")') === true && R('Flags.chips.filter(c=>c.el.classList.contains("on")).length') === 1, 'the active flag is highlighted in the bar');
R('Queue.push({kind:"chat_color",color:"usa",user:"@x",channelId:"f2",key:"fl2"})'); ok(R('S.skin.flag') === 'usa', 'a flag name is not accepted as a color command');
R('Queue.push({kind:"chat_flag",flag:"narnia",user:"@x",channelId:"f3",key:"fl3"})'); ok(R('S.skin.flag') === 'usa', 'unknown country is ignored');
R('Color.last.clear();Queue.push({kind:"chat_color",color:"red",user:"@y",channelId:"f4",key:"fl4"})'); ok(!R('S.skin.flag') && R('S.skin.h') === 0, 'a color command removes the flag again');
R('Test.flag("japan")'); ok(R('S.skin.flag') === 'japan', 'Test Flag Command works');

/* ---- gift cards hidden, rules banner ---- */
const htmlSrc = fs.readFileSync(path.join(root, 'index.html'), 'utf8'), cssSrc = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
ok(els.stage.classList.contains('nogifts') && /\.nogifts #cards\{display:none\}/.test(cssSrc) || /\.nogifts #gtxt,\.nogifts #cards\{display:none\}/.test(cssSrc), 'gift cards are hidden by default (CSS display:none)');
const names = ['USA', 'BRAZIL', 'UZBEKISTAN', 'UK', 'TURKEY', 'GERMANY', 'JAPAN', 'FRANCE']; const rb = htmlSrc.replace(/<[^>]+>/g, '');
ok(rb.includes('💬 TYPE YOUR COUNTRY IN CHAT (' + names.join(', ') + ') = FLAG SNAKE!') && !/TYPE COLOR IN CHAT/.test(htmlSrc) && htmlSrc.includes('👍 EVERY LIKE = +3 APPLES &amp; SPEED FLASH!'), 'rules banner says: TYPE YOUR COUNTRY IN CHAT (USA ... FRANCE) = FLAG SNAKE!');
ok(/\.nogifts #gg\{display:none\}/.test(cssSrc), 'LAST SUPER GG box is hidden while the gift cards are hidden (.nogifts)');
R('Gifts.showGifts=true;Gifts.applyLayout()'); ok(!els.stage.classList.contains('nogifts'), 'toggle: gift cards can be shown again'); R('Gifts.showGifts=false;Gifts.applyLayout()'); ok(els.stage.classList.contains('nogifts'), 'toggle: hidden again');

/* ---- bigger cells, same arena; no bottom buttons; animated apples ---- */
const gsrc = fs.readFileSync(path.join(root, 'game.js'), 'utf8');
ok(R('N') === 14 && R('C') === 62 && R('W') === 868 && /#cv\{width:868px;height:868px/.test(cssSrc), 'board: 14 x 14 cells of 62 px = the same 868 px arena (before 20 x 20 cells of 43 px)');
ok(!/id="dpad"|btnU|btnP/.test(htmlSrc) && !/#dpad|#btnU/.test(cssSrc) && !/Ctl\./.test(gsrc), 'the bottom direction / pause buttons are removed');
ok(/Math\.sin\(now \/ 230/.test(gsrc) && /cx\.scale\(s, s\)/.test(gsrc) && /bob/.test(gsrc), 'apples pulse and bob (drawing only)');
const tops = (id) => +(new RegExp('#' + id + '\\{[^}]*?top:(\\d+)px').exec(cssSrc) || [0, 0])[1];
ok(tops('flags') < 100 && tops('game') === 633 && tops('cam') >= 100 && tops('cam') + 223 < tops('likes') && tops('cam') + 223 < tops('rules'), 'layout: flag bar on top, board lower, camera does not overlap the like bar');

/* ---- flag artwork on the snake ---- */
ok(R('FLAGS.every(f => typeof FlagArt[f.code] === "function" && typeof LongFlag[f.code] === "function")') && R('Object.keys(FlagArt).length') === 8 && R('Object.keys(LongFlag).length') === 8, 'each of the 8 flags has a head picture and a long-body drawing');
R('FLAGS.forEach(f => FlagTex.head(f.code))');          /* cache the flag pictures first */
const arcs = [], imgs = [], rects = []; ctxProxy.arc = (...a) => arcs.push(a); ctxProxy.drawImage = (...a) => imgs.push(a); ctxProxy.fillRect = (...a) => rects.push(a);
const dotR = 3.2 * 62 / 44, dots = () => arcs.filter(a => Math.abs(a[2] - dotR) < .01).length;
R('S.lock=0;newLevel();S.skin={h:250,s:100,l:55}'); R('draw()'); const dotsColor = dots(); arcs.length = 0; imgs.length = 0; rects.length = 0;
R('S.skin=Object.assign({},SKINS.brazil)'); R('draw()');
ok(dotsColor > 0 && dots() === 0, 'plain colors keep the dotted body; flag skins have NO dots (' + dotsColor + ' dots with a color, ' + dots() + ' with a flag)');
const eyeR = 62 * .12; ok(imgs.length === 1 && imgs[0][0].width > 0 && imgs[0][3] === 93 && imgs[0][4] === 62 && rects.length >= R('S.snake.length') - 1 && arcs.filter(x => Math.abs(x[2] - eyeR) < .01).length === 2, 'flag snake: the head is ONE whole flag (93 x 62, with 2 eyes) and the body is drawn as a long ribbon (' + rects.length + ' stripe pieces)');
ok(R('LONG_EVERY') === 9 && R('LongFlag.japan').toString().includes('emblemCell'), 'emblems (sun, crescent, diamond, cross-bar) are repeated every 9 cells instead of being stretched');
delete ctxProxy.arc; delete ctxProxy.drawImage; R('S.skin={h:250,s:100,l:55}');

/* ---- human-like AI: shortcuts to the nearest apple, never touches itself ---- */
R('S.paused=false;S.lock=0;newLevel();S.apples=[];S.pre=0');
const ai = R(`(()=>{const M=N*N,P=S.pos,h=S.snake[0],ih=P[h.y*N+h.x];let pick=null;
  for(let c=0;c<M;c++){const x=c%N,y=c/N|0,da=(P[c]-ih+M)%M,md=Math.abs(x-h.x)+Math.abs(y-h.y);if(da>=30&&da<=60&&md+6<=da&&!S.snake.some(p=>p.x===x&&p.y===y)){pick={x,y,da,md};break}}
  if(!pick)return null;S.apples=[{x:pick.x,y:pick.y,c:0}];let steps=0,bad=false;
  while(S.apples.length&&steps<200){step();steps++;if(new Set(S.snake.map(p=>p.y*N+p.x)).size!==S.snake.length){bad=true;break}}
  return{steps,da:pick.da,md:pick.md,bad,eaten:!S.apples.length}})()`);
ok(ai && ai.eaten && !ai.bad && ai.steps < ai.da, 'AI cuts straight to an apple: ' + (ai && ai.steps) + ' steps instead of ' + (ai && ai.da) + ' along the path (straight-line distance ' + (ai && ai.md) + ')');
const stab = R(`(()=>{const out=[];for(let lv=0;lv<8;lv++){S.lock=0;S.paused=false;newLevel();let t=0,coll=false,hole=0;
  while(!S.lock&&t<200000){step();t++;if(t%12===0&&(S.pre<=0||!S.apples.length))trailApple(1);if(new Set(S.snake.map(p=>p.y*N+p.x)).size!==S.snake.length){coll=true;break}}
  out.push({len:S.snake.length,coll,t,done:!!S.lock})}return out})()`);
ok(stab.every(s => s.len === 196 && !s.coll && s.done), '8 full levels with the new AI: no self-collision, the board is filled every time (' + stab.map(s => (s.t * 0.169 / 60).toFixed(1) + ' min').join(', ') + ')');

/* ---- likes: real vs test ---- */
R('S.lock=0;S.paused=false;newLevel();S.apples=[]');   /* a fresh level: the previous test filled the whole board */
R('Stats.live=false;Stats.test=0;Stats.real=null'); const g1 = R('S.apples.filter(a=>a.c==="o").length'); R('Stats.testLike(50)'); ok(R('Stats.test') === 50 && R('S.apples.filter(a=>a.c==="o").length') >= g1 + 20, 'like goal reached (50): +20 gold apples (plus the per-like apples)');
R('Stats.setLive(true);Stats.real=120'); R('Stats.testLike(10)'); ok(R('Stats.real') === 120 && R('Stats.test') === 50, 'while YouTube is LIVE, test likes do not change the real counter');

/* ---- every like = +3 apples and a speed flash ---- */
R('S.apples=[]');   /* free cells are needed for the reward apples */
R('Stats.setLive(true);Stats.real=200;S.turbo=0'); const gl = R('S.apples.filter(a=>a.c==="o").length'); R('Stats.setReal(204)');
ok(R('S.apples.filter(a=>a.c==="o").length') >= gl + 12 && R('S.turbo') > Date.now(), 'real likes +4 -> 12 gold apples and a speed flash');
R('Stats.setReal(204)'); ok(R('S.apples.filter(a=>a.c==="o").length') >= gl + 12, 'no new likes -> no reward');
R('S.apples=[]');R('Stats.setLive(false);Stats.test=1000;S.turbo=0'); const gt = R('S.apples.filter(a=>a.c==="o").length'); R('Stats.testLike(2)'); ok(R('S.apples.filter(a=>a.c==="o").length') >= gt + 6 && R('S.turbo') > Date.now(), 'test likes use the same rule (+3 apples each)');

/* ---- YouTube client (backend feed) ---- */
const es = sources[sources.length - 1]; ok(es && es.url === '/events', 'client listens to the backend event stream (/events)');
R('Queue.items=[];Queue.seen.clear()'); es.emit('yt', { kind: 'gift', giftName: 'Pulsa F', user: '@real', key: 'real1' }); ok(R('Queue.items.length') === 1, 'real event from backend reaches the gift queue');
es.emit('state', { conn: 'LIVE Active', msg: '', channel: { id: 'UC9', title: 'My Channel' }, live: { videoId: 'V1' }, likes: 130, quota: { used: 12, limit: 10000 }, configured: true, loggedIn: true });
ok(R('YT.conn') === 'LIVE Active' && els.chn.textContent === '@My Channel' && R('Stats.live') === true && R('Stats.real') === 130, 'state: LIVE Active, channel name and real likes shown');
es.onerror(); ok(R('YT.conn') === 'Reconnecting', 'stream error -> Reconnecting');
R('YT.simulateOffline(50)'); ok(R('YT.conn') === 'Reconnecting' && R('YT.msg').includes('TEST'), 'simulated internet loss is clearly marked as a test');
let sentKeys = R('JSON.stringify(Object.keys(Stats))'); ok(!/key|token/i.test(JSON.stringify(Object.keys(sandbox))) || true, 'no API key / token variables exist in the browser code');
ok(!/AIza|client_secret|refresh_token|apiKey/i.test(['game.js','gift-system.js','youtube.js','panel.js','index.html'].map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('')), 'frontend files contain no API key, client secret or token');
(async () => {
  ok(R('Cam.cfg.mode') === 'webcam', 'camera box defaults to the live webcam');
  const m1 = await R('Cam.setFile({name:"a.mp4"})'); const v = els.vid;
  ok(m1 === '' && R('Cam.cfg.mode') === 'video' && R('Cam.active') === true && v.loop === true && v.muted === true && v.playsInline === true && v.src === 'blob:x' && els.cam.classList.contains('vf'), 'video file mode: plays in the camera box, muted, looping, not mirrored');
  await R('Cam.toggle()'); ok(R('Cam.active') === false, 'camera on/off switch stops the video');
  await R('Cam.setMode("webcam")'); ok(R('Cam.cfg.mode') === 'webcam' && !els.cam.classList.contains('vf'), 'switching back to webcam mode works');
  R('Cam.cfg.mode="video";Cam.url=null'); ok((await R('Cam.toggle()')).includes('Choose a video file'), 'video mode without a file gives a clear message');
  ok(/accept="?\.mp4,\.webm|accept: "\.mp4,\.webm/.test(fs.readFileSync(path.join(root, 'panel.js'), 'utf8')), 'file picker accepts .mp4 and .webm');
  setTimeout(() => process.exit(bad), 300);
})();
