const ON_LAPTOP = location.port === '5000' || location.hostname === '192.168.4.1';   // served by the laptop app or by the Pico hub
const KEY = 'ng_api';
const saved = {
get() { try { return localStorage.getItem(KEY); } catch (e) { return null; } },
set(v) { try { localStorage.setItem(KEY, v); } catch (e) { /* private mode */ } }
};
let API = ON_LAPTOP ? '' : (saved.get() || 'http://127.0.0.1:5000');
let view = 'home';   // home | dash | bed
let live = null;     // newest result from the AI (null = none yet)
let online = false;  // can the page reach the AI?
let demo = -1;       // -1 = real data, 0..2 = demo states
let lastSig = '';
let busy = false;
const base = { is_cry: true, cry_score: 0.9, seconds: 10, ai_ms: 480, feed_h: 2.8, diaper_h: 1.1, cry_min: 1, age_s: 8, time: 'demo' };
const DEMO = [
{ ...base, id: 1, level: 'RED', why: 'Urgent cry · sounds most like pain', p_urgent: 0.82,
kinds: { Pain: 0.55, Scared: 0.27, 'Hungry / needs': 0.18 },
tips: ['Pain sounds likely: check tummy (gas), temperature and tight clothes', 'Maybe hungry (last fed 2.8 h ago)'] },
{ ...base, id: 2, level: 'YELLOW', why: 'Not urgent', p_urgent: 0.31, feed_h: 0.3,
kinds: { Pain: 0.12, Scared: 0.19, 'Hungry / needs': 0.69 }, tips: ['Just fed: maybe needs burping'] },
{ ...base, id: 3, level: 'CALM', why: 'No cry detected', is_cry: false, cry_score: 0.04, p_urgent: 0, kinds: null, cry_min: 0,
tips: ['Check comfort: position, temperature, needs holding'] }
];
const pct = (x) => Math.round(x * 100);
const ago = (h) => (h < 0.05 ? 'just now' : `${h.toFixed(1)} h ago`);
function el(tag, cls, text) {
const e = document.createElement(tag);
if (cls) e.className = cls;
if (text !== undefined) e.textContent = text;
return e;
}
function button(label, cls, onClick) {
const b = el('button', cls, label);
b.type = 'button';
b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
return b;
}
async function poll() {
if (busy) return;
busy = true;
if (demo < 0) {
try {
const r = await fetch(`${API}/latest`, { cache: 'no-store', signal: AbortSignal.timeout ? AbortSignal.timeout(3000) : undefined });
const d = await r.json();
live = d.waiting ? null : d;
online = true;
} catch (e) { live = null; online = false; }
}
busy = false;
render();
}
async function act(path, field) {
if (demo >= 0) {
if (field) live[field] = 0;
else { live.level = 'CALM'; live.why = 'Resolved by nurse'; }
render(true);
return;
}
try { await fetch(API + path, { method: 'POST' }); } catch (e) { /* offline */ }
poll();
}
function status(d) {
if (demo < 0 && !online) return { cls: 'off', pill: 'NO AI', text: 'AI not connected' };
if (!d) return { cls: 'off', pill: 'WAITING', text: 'Waiting for the first clip from the Pico' };
if (d.laptop_age_s > 20) return { cls: 'off', pill: 'AI OFFLINE', text: 'The AI laptop is not connected to the Pico Wi-Fi' };
if (d.age_s > 150) return { cls: 'off', pill: 'PICO OFFLINE?', text: `No clip for ${Math.round(d.age_s / 60)} min` };
const lv = d.level.toLowerCase();
return { cls: lv === 'calm' ? '' : lv, pill: { red: 'URGENT', yellow: 'NOT URGENT', calm: 'CALM' }[lv], text: d.why };
}
function bedCard(detail) {
const s = status(live);
const card = el(detail ? 'div' : 'article', `baby ${s.cls}`);
card.append(el('span', `pill ${s.cls === 'off' ? 'grey' : s.cls}`, s.pill));
const head = el('div', 'baby-head');
head.append(el('span', 'baby-bed', 'Bed 1'), el('span', 'baby-status', s.text));
card.append(head);
if (live && s.cls !== 'off') {
if (live.is_cry) {
const m = el('div');
m.append(el('div', 'meter-label', `AI urgency ${pct(live.p_urgent)}%`));
const meter = el('div', 'meter');
const fill = el('div');
fill.style.width = pct(live.p_urgent) + '%';
meter.append(fill);
m.append(meter);
card.append(m);
}
const facts = el('div', 'facts');
[['LAST FED', ago(live.feed_h)], ['LAST DIAPER', ago(live.diaper_h)]].forEach(([k, v]) => {
const f = el('div', 'fact');
f.append(el('small', '', k), el('b', '', v));
facts.append(f);
});
card.append(facts, el('div', 'tip', live.is_cry ? live.tips[0] : 'Resting. No action needed.'));
const actions = el('div', 'baby-actions');
actions.append(
button('Fed', 'sq', () => act('/fed', 'feed_h')),
button('Changed', 'sq', () => act('/diaper', 'diaper_h')),
button('Resolved', 'sq dark', () => act('/resolved'))
);
card.append(actions);
}
if (demo < 0 && !online) {
const help = el('div', 'connect-help');
help.append(el('p', '', ON_LAPTOP
? 'Start the AI on the laptop. This page connects by itself. No laptop here? See how an alert looks:'
: 'Start the AI on the laptop, type its address in the bar above and press Connect. No laptop here? See how an alert looks:'),
button('Show demo data', 'sq dark', () => document.getElementById('demo-btn').click()));
card.append(help);
}
if (!detail) {
card.append(el('div', 'baby-link', 'Open details · last sound · assistant →'));
card.tabIndex = 0;
card.setAttribute('role', 'link');
card.setAttribute('aria-label', `Bed 1: ${s.pill}. Open details`);
card.addEventListener('click', () => { location.hash = '#bed1'; });
card.addEventListener('keydown', (e) => { if (e.key === 'Enter') location.hash = '#bed1'; });
}
return card;
}
function lockedCard(n) {
const card = el('article', 'baby locked');
card.setAttribute('aria-label', `Bed ${n}: locked, no microphone`);
card.append(el('span', 'pill grey', 'LOCKED'));
const head = el('div', 'baby-head');
head.append(el('span', 'baby-bed', `Bed ${n}`), el('span', 'baby-status', 'No microphone'));
card.append(head, el('div', 'tip', 'This bed gets live alerts when a microphone is added.'));
return card;
}
function sig() {
const d = live;
return [view, online, demo, d && d.id, d && d.level, d && d.why, d && d.feed_h.toFixed(1), d && d.diaper_h.toFixed(1), d && d.age_s > 150, d && d.laptop_age_s > 20].join('|');
}
function render(force) {
const s = sig();
if (!force && s === lastSig) return;
lastSig = s;
if (view === 'dash') renderDashboard();
if (view === 'bed') renderBed();
}
function renderDashboard() {
const s = status(live);
const grid = document.getElementById('babies');
grid.replaceChildren(bedCard(false));
for (let n = 2; n <= 8; n++) grid.append(lockedCard(n));
document.getElementById('n-red').textContent = `${s.cls === 'red' ? 1 : 0} urgent`;
document.getElementById('n-yellow').textContent = `${s.cls === 'yellow' ? 1 : 0} not urgent`;
document.getElementById('n-calm').textContent = `${s.cls === '' ? 1 : 0} calm`;
document.getElementById('conn').textContent = demo >= 0 ? `Demo data ${demo + 1}/3` : online ? '● AI connected' : '○ AI not connected';
document.getElementById('demo-btn').textContent = demo >= 0 ? 'Next demo / live' : 'Demo data';
}
function renderBed() {
document.getElementById('bed-card').replaceChildren(bedCard(true));
const audio = document.getElementById('bed-audio');
const info = document.getElementById('bed-audio-info');
const real = live && demo < 0;
audio.hidden = !real;
if (real) {
const id = String(live.id);
if (audio.dataset.id !== id) {
if (audio.paused) { audio.dataset.id = id; audio.src = `${API}/clip?id=${id}`; }
else audio.addEventListener('ended', () => render(true), { once: true });   // do not cut a clip that is playing
}
info.textContent = `Recorded at ${live.time} · ${Math.round(live.seconds)} s · AI time ${live.ai_ms} ms`;
} else {
info.textContent = demo >= 0 ? 'Demo data has no sound.' : 'No recorded sound yet.';
}
const box = document.getElementById('bed-layers');
box.replaceChildren();
if (!live) return;
const rows = [`Layer 1 · Is it a cry? ${live.is_cry ? 'YES' : 'NO'} (${pct(live.cry_score)}%)`];
if (live.is_cry) {
rows.push(`Layer 2 · How urgent? ${pct(live.p_urgent)}% (red line 59%)`);
if (live.kinds) rows.push('What kind? ' + Object.entries(live.kinds).map(([k, v]) => `${k} ${pct(v)}%`).join(' · '));
rows.push('Layer 3 · What to check first: ' + live.tips.join(' / '));
}
rows.forEach((t) => box.append(el('p', '', t)));
}
const FLAGS = [
'Call the doctor or ward lead now if you see any of these:',
'• Fast, noisy or paused breathing, or the chest pulling in',
'• Blue, grey or very pale skin or lips',
'• Floppy, hard to wake, or a weak or very high-pitched cry',
'• Temperature 38.0 °C or higher, or below 36.5 °C',
'• Green vomit, blood, a hard swollen tummy, or seizure-like movements'
];
function nextSteps() {
if (!live) return ['No clip from the Pico yet. Check that the Pico is on and connected to the Wi-Fi.'];
if (live.level === 'CALM') return ['No cry detected: nothing to do now.', 'Ask me about feeding or diaper times if you like.'];
const steps = ['Look at colour and breathing first.', ...live.tips.slice(0, 2),
'Check diaper, temperature, clothing and position.', 'Not calm after about 10 minutes, or any danger sign: call the doctor.'];
return [live.level === 'RED' ? 'URGENT: go to Bed 1 now.' : 'Not urgent, but please check Bed 1.', ...steps.map((t, i) => `${i + 1}. ${t}`)];
}
const INTENTS = [
[/danger|emergency|doctor|breath|blue|pale|floppy|limp|seizure|red flag/, () => FLAGS],
[/fever|temperature|\bhot\b|\bcold\b|warm/, () => ['Check the temperature (armpit). Normal is about 36.5–37.5 °C.',
'Call the doctor now if it is 38.0 °C or higher, or below 36.5 °C.', 'If normal: check blankets and clothing (not too many layers, not too few).']],
[/hungry|hunger|feed|milk|breast|bottle/, () => {
if (!live) return ['Newborns usually feed every 2–3 hours.'];
const h = live.feed_h;
return [`Last fed ${h.toFixed(1)} h ago. Newborns usually feed every 2–3 hours.`,
h >= 2 ? 'It is time: feed now, then burp.' : h * 60 <= 30 ? 'Fed recently: try burping instead of feeding again.' : 'Not due yet: check diaper and comfort first.'];
}],
[/diaper|nappy|wet|dirty|poop|stool/, () => {
if (!live) return ['Check for a wet or dirty diaper and for redness.'];
const d = live.diaper_h;
return [`Last changed ${d.toFixed(1)} h ago.`, d >= 3 ? 'Overdue: check and change now.' : 'If the cry continues, check anyway: wet or dirty diaper, redness.'];
}],
[/gas|burp|wind|tummy|belly|colic/, () => ['Hold the baby upright on your shoulder and pat or rub the back gently for 1–2 minutes.',
'Try gentle bicycle legs or a clockwise tummy rub.', 'Hard or swollen tummy, or green vomit: call the doctor.']],
[/urgent|serious|how bad|urgency|why red|why/, () => {
if (!live) return ['No result yet.'];
if (!live.is_cry) return ['No cry detected, so there is no urgency rating.'];
return [`AI urgency is ${pct(live.p_urgent)}%. The red line is 59%.`, '49–58% is "unsure" and is treated as urgent. Crying 5+ minutes also turns red.',
'The AI hears how distressed the cry is. It cannot know why, so always look at the baby.'];
}],
[/calm|soothe|settle|stop|crying|cry|comfort/, () => ['Try in this order:', '1. Hold close, skin-to-skin if possible.', '2. Swaddle snugly.',
'3. Soft shushing and gentle swaying; dim the light.', '4. Offer a feed if it is due.', '5. Check fingers, toes and clothes for tight threads or hair.',
'Not calm after about 10 minutes: ask the doctor to check.']],
[/what|do|now|check|first|help|should/, nextSteps]
];
function answer(q) {
const t = q.toLowerCase();
for (const [re, fn] of INTENTS) if (re.test(t)) return fn();
return ['I can help with: what to do now, urgency, hunger, diaper, gas, soothing, temperature and danger signs.', 'Tap a button below or ask in a few words.'];
}
function say(who, lines) {
const log = document.getElementById('chat-log');
const m = el('div', `msg ${who}`);
[].concat(lines).forEach((t) => m.append(el('p', '', t)));
log.append(m);
log.scrollTop = log.scrollHeight;
}
const STEPS = ['Asking the Pico to record', 'Recording the sound', 'Sending it to the laptop', 'AI is listening', 'Result ready'];
const MARK = { wait: '○', now: '●', ok: '✓', bad: '✕' };
let recording = false;
function stepsMessage() {
const log = document.getElementById('chat-log');
const m = el('div', 'msg bot');
const head = el('p', 'think', 'Working on it…');
const list = el('ol', 'steps');
const items = STEPS.map((t) => {
const li = el('li', 'step wait');
li.append(el('span', 'dot', MARK.wait), el('span', '', t), el('span', 'time', ''));
list.append(li);
return li;
});
m.append(head, list);
log.append(m);
log.scrollTop = log.scrollHeight;
return { head, items };
}
function paint(items, s) {
const set = (i, cls, time) => {
items[i].className = `step ${cls}`;
items[i].children[0].textContent = MARK[cls];
items[i].children[2].textContent = time || '';
};
const sec = (x) => `${Math.max(0, x).toFixed(1)} s`;
const tp = s.t_pick, tu = s.t_up, td = s.t_done, rec = s.rec_s;
if (tp == null) {
set(0, 'now', sec(s.elapsed));
[1, 2, 3, 4].forEach((i) => set(i, 'wait'));
return;
}
const since = s.elapsed - tp;
set(0, 'ok', sec(tp));
if (tu != null || since >= rec) set(1, 'ok', `${rec} s`); else set(1, 'now', `${Math.floor(since)} / ${rec} s`);
if (tu != null) set(2, 'ok', sec(tu - tp - rec)); else if (since >= rec) set(2, 'now', sec(since - rec)); else set(2, 'wait');
if (td != null) set(3, 'ok', sec(td - tu)); else if (tu != null) set(3, 'now', sec(s.elapsed - tu)); else set(3, 'wait');
if (td != null) set(4, 'ok', sec(td)); else set(4, 'wait');
}
async function startRecording() {
if (recording) { say('bot', ['A recording is already running.']); return; }
if (demo >= 0 || !online) { say('bot', ['I cannot reach the AI server, so I cannot start a recording. Check the Connect box.']); return; }
recording = true;
const btn = document.getElementById('rec-btn');
btn.disabled = true;
const { head, items } = stepsMessage();
try {
await fetch(`${API}/record`, { method: 'POST' });
const t0 = Date.now();
let s;
for (;;) {
s = await (await fetch(`${API}/record/status`, { cache: 'no-store' })).json();
paint(items, s);
if (s.state === 'done' || s.state === 'failed' || Date.now() - t0 > 130000) break;
await new Promise((r) => setTimeout(r, 500));
}
if (s.state !== 'done') throw new Error(s.error || 'Timed out');
head.textContent = `Done in ${s.t_done.toFixed(1)} s`;
live = s.result;
online = true;
render(true);
say('bot', [`Result: ${status(live).pill} · ${live.why}`, ...nextSteps()]);
} catch (e) {
head.textContent = 'Something went wrong';
items.forEach((li) => { if (li.classList.contains('now')) { li.className = 'step bad'; li.children[0].textContent = MARK.bad; } });
say('bot', [String(e.message || e), 'Check that the Pico is on, connected to the Wi-Fi and running the new code.']);
}
recording = false;
btn.disabled = false;
}
function ask(text) {
say('me', text);
if (/record|listen/i.test(text)) startRecording();
else say('bot', answer(text));
}
function initChat() {
const quick = document.getElementById('chat-quick');
const rb = button('🎙 Record now', 'sq dark', () => ask('Record now'));
rb.id = 'rec-btn';
quick.append(rb);
['What should I do now?', 'Is it urgent?', "Baby won't calm", 'Hungry?', 'Diaper?', 'Gas / burping', 'Danger signs']
.forEach((t) => quick.append(button(t, 'sq', () => ask(t))));
const input = document.getElementById('chat-input');
const send = () => { if (input.value.trim()) { ask(input.value.trim()); input.value = ''; } };
document.getElementById('chat-send').addEventListener('click', send);
input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
}
function greetOnce() {
if (document.getElementById('chat-log').children.length) return;
const s = status(live);
say('bot', ['Hi, I am the NeoGuardian checklist assistant.', `Bed 1: ${s.pill} · ${s.text}`, 'Tap a question below or type your own.']);
}
function testUrl() {
const u = new URL(API || location.origin);
return `${u.protocol}//${u.hostname}:7860/`;
}
document.getElementById('demo-btn').addEventListener('click', () => {
demo = demo >= 2 ? -1 : demo + 1;
live = demo >= 0 ? { ...DEMO[demo], tips: [...DEMO[demo].tips] } : null;
if (demo < 0) online = false;
lastSig = '';
poll();
});
document.getElementById('api-box').hidden = ON_LAPTOP;
document.getElementById('api-url').value = API;
document.getElementById('api-save').addEventListener('click', () => {
API = document.getElementById('api-url').value.trim().replace(/\/+$/, '');
saved.set(API);
document.getElementById('test-link').href = testUrl();
demo = -1;
lastSig = '';
poll();
});
document.getElementById('test-link').href = testUrl();
if (location.hostname === '192.168.4.1') document.getElementById('test-link').hidden = true;   // the test page lives on the laptop
function route() {
const hash = location.hash.replace('#', '');
view = hash === 'dashboard' ? 'dash' : hash === 'bed1' ? 'bed' : 'home';
document.getElementById('view-home').hidden = view !== 'home';
document.getElementById('view-dashboard').hidden = view !== 'dash';
document.getElementById('view-bed').hidden = view !== 'bed';
document.title = { home: 'NeoGuardian', dash: 'NeoGuardian · Nurse dashboard', bed: 'NeoGuardian · Bed 1' }[view];
if (view === 'home') {
const target = hash && document.getElementById(hash);
if (target) target.scrollIntoView();
} else {
window.scrollTo(0, 0);
lastSig = '';
poll();
if (view === 'bed') greetOnce();
}
menuLinks.classList.remove('open');
menuBtn.setAttribute('aria-expanded', 'false');
}
const menuBtn = document.querySelector('.menu-btn');
const menuLinks = document.getElementById('nav-links');
menuBtn.addEventListener('click', () => {
const open = menuLinks.classList.toggle('open');
menuBtn.setAttribute('aria-expanded', String(open));
});
initChat();
window.addEventListener('hashchange', route);
route();
setInterval(() => { if (view !== 'home') poll(); }, 2000);
{
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const calmMotion = matchMedia('(prefers-reduced-motion: reduce)');
const NS = 'http://www.w3.org/2000/svg';
const make = (tag, attrs, text) => {
const e = document.createElementNS(NS, tag);
for (const k in attrs) e.setAttribute(k, attrs[k]);
if (text !== undefined) e.textContent = text;
return e;
};
const header = $('.site-header');
const onScroll = () => header.classList.toggle('scrolled', scrollY > 24);
addEventListener('scroll', onScroll, { passive: true });
onScroll();
const seen = new IntersectionObserver((list) => list.forEach((x) => {
if (x.isIntersecting) { x.target.classList.add('seen'); seen.unobserve(x.target); }
}), { threshold: 0.25 });
$$('.play-in').forEach((e) => seen.observe(e));
const loops = new IntersectionObserver((list) => list.forEach(({ target, isIntersecting }) => {
if (isIntersecting && !calmMotion.matches && !paused) target.play().catch(() => {});
else target.pause();
}), { threshold: 0.1 });
const hero = $('.hero');
const canvas = $('#cry-wave');
const ctx = canvas.getContext('2d');
const card = $('#hero-alert');
const PHASES = [
{ key: 'calm', ms: 3200, amp: 0.10, pill: 'CALM', cls: '', title: 'All quiet', note: 'Last fed 2.8 h ago' },
{ key: 'cry', ms: 3000, amp: 0.95, pill: 'LISTENING', cls: 'blue', title: 'Cry heard, recording', note: 'A 10-second clip goes to the laptop' },
{ key: 'urgent', ms: 5200, amp: 0.80, pill: 'URGENT', cls: 'red', title: 'Urgent cry, AI urgency 82%', note: 'Also check: maybe hungry, last fed 2.8 h ago' },
{ key: 'coming', ms: 3200, amp: 0.35, pill: 'ON THE WAY', cls: 'blue', title: 'Nurse is on the way', note: 'Alert answered with one tap' }
];
const TONE = { '': [169, 196, 226], blue: [220, 232, 245], red: [240, 106, 96] };
let paused = false;
let phase = 0;
let left = PHASES[0].ms;
let amp = PHASES[0].amp;
let tone = [...TONE['']];
let clock = 0;
let last = 0;
let heroVisible = true;
let raf = 0;
function setPhase(i) {
phase = i % PHASES.length;
const p = PHASES[phase];
left = p.ms;
hero.dataset.phase = p.key;
const pill = $('.pill', card);
pill.className = `pill ${p.cls}`;
pill.textContent = p.pill;
$('.alert-state', card).textContent = p.title;
$('.alert-note', card).textContent = p.note;
$('#hero-go').disabled = p.key !== 'urgent';
$('#hero-done').disabled = p.key !== 'urgent' && p.key !== 'coming';
}
function drawWave() {
const w = canvas.clientWidth;
const h = canvas.clientHeight;
const dpr = Math.min(devicePixelRatio || 1, 2);
if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
ctx.clearRect(0, 0, w, h);
const step = w < 600 ? 11 : 16;
const bar = step * 0.5;
const rgb = tone.map(Math.round).join(',');
for (let x = step / 2, i = 0; x < w; x += step, i++) {
const near = Math.exp(-(((x / w) - 0.74) ** 2) / 0.09);      // loudest next to bed 4
const n = Math.abs(Math.sin(i * 0.55 - clock * 2.6) * 0.6 + Math.sin(i * 0.21 + clock * 1.7) * 0.4);
const len = Math.max(bar, h * 0.92 * amp * (0.25 + 0.75 * near) * (0.25 + 0.75 * n));
ctx.fillStyle = `rgba(${rgb},${(0.28 + 0.62 * near).toFixed(3)})`;
ctx.beginPath();
ctx.roundRect(x - bar / 2, (h - len) / 2, bar, len, bar / 2);
ctx.fill();
}
}
function tick(t) {
raf = 0;
const real = Math.max(0, t - last || 16);      // the story keeps real time, even when frames are slow
const dt = Math.min(60, real);
last = t;
clock += dt / 1000;
left -= Math.min(1000, real);
if (left <= 0) setPhase(phase + 1);
const p = PHASES[phase];
const k = 1 - Math.exp(-dt / 260);
amp += (p.amp - amp) * k;
tone = tone.map((v, i) => v + (TONE[p.cls][i] - v) * k);
drawWave();
run();
}
function run() {
if (!raf && heroVisible && !paused && !calmMotion.matches && !document.hidden) raf = requestAnimationFrame(tick);
}
function still() {      // reduced motion: show the useful moment, without movement
setPhase(2);
amp = 0.8;
tone = [...TONE.red];
clock = 1.3;
drawWave();
}
setPhase(0);
if (calmMotion.matches) still(); else run();
new ResizeObserver(drawWave).observe(canvas);
new IntersectionObserver(([x]) => { heroVisible = x.isIntersecting; last = performance.now(); run(); }).observe(hero);
document.addEventListener('visibilitychange', () => { last = performance.now(); run(); });
$('#hero-go').addEventListener('click', () => { setPhase(3); if (calmMotion.matches) drawWave(); });
$('#hero-done').addEventListener('click', () => { setPhase(0); if (calmMotion.matches) drawWave(); });
const pauseBtn = $('#hero-pause');
pauseBtn.hidden = calmMotion.matches;
pauseBtn.addEventListener('click', () => {
paused = !paused;
pauseBtn.setAttribute('aria-pressed', String(paused));
pauseBtn.textContent = paused ? 'Play motion' : 'Pause motion';
document.documentElement.classList.toggle('motion-off', paused);
$$('video[data-loop]').forEach((v) => {
const b = v.getBoundingClientRect();
if (paused) v.pause(); else if (b.bottom > 0 && b.top < innerHeight) v.play().catch(() => {});
});
last = performance.now();
run();
});
$$('video[data-loop]').forEach((v) => loops.observe(v));
const births = $('#births');
const lost = new Set([37, 118, 176, 251, 309, 388, 442, 517, 583, 646, 731, 794, 872, 948]);
const dots = document.createDocumentFragment();
for (let i = 0; i < 1000; i++) {
const d = document.createElement('i');
if (lost.has(i)) d.className = 'lost';
dots.append(d);
}
births.append(dots);
const film = $('#film-video');
if (film) $('#film-play').addEventListener('click', (e) => {
e.currentTarget.hidden = true;
film.controls = true;
film.play().catch(() => {});
film.focus();
});
const SOUNDS = {
cry: { ok: true, text: 'It is a cry. Send it to the next step.', f: (i) => 0.35 + 0.65 * Math.abs(Math.sin(i * 0.33)) * (0.7 + 0.3 * Math.sin(i * 1.9)) },
talk: { ok: false, text: 'Talking. No alert.', f: (i) => 0.12 + 0.34 * Math.abs(Math.sin(i * 0.9) * Math.sin(i * 0.23)) },
alarm: { ok: false, text: 'A machine alarm. No cry alert.', f: (i) => (i % 8 < 4 ? 0.62 : 0.07) },
quiet: { ok: false, text: 'Silence. Keep listening.', f: (i) => 0.05 + 0.03 * Math.abs(Math.sin(i)) }
};
const bars = $('#sound-bars');
for (let i = 0; i < 40; i++) bars.append(document.createElement('i'));
function pickSound(key) {
const s = SOUNDS[key];
[...bars.children].forEach((b, i) => b.style.setProperty('--h', Math.max(0.04, s.f(i)).toFixed(3)));
bars.classList.toggle('through', s.ok);
const out = $('#sound-out');
out.textContent = s.text;
out.classList.toggle('through', s.ok);
$$('#sounds button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.sound === key)));
}
$$('#sounds button').forEach((b) => b.addEventListener('click', () => pickSound(b.dataset.sound)));
pickSound('cry');
const range = $('#urgency');
function rate() {
const v = Number(range.value);
const box = $('#urgency-box');
const [cls, pill, text] = v >= 59 ? ['red', 'URGENT', 'Pain or fear is likely. The nurse gets a red alert.']
: v >= 49 ? ['red', 'UNSURE', 'The AI is not sure, so it is treated as urgent.']
: ['yellow', 'NOT URGENT', 'More likely a need, such as hunger. The nurse still gets an alert.'];
box.dataset.level = cls;
$('.pill', box).className = `pill ${cls}`;
$('.pill', box).textContent = pill;
$('#urgency-num').textContent = `${v}%`;
$('#urgency-text').textContent = text;
range.style.setProperty('--v', `${v}%`);
range.setAttribute('aria-valuetext', `${v}%, ${pill.toLowerCase()}`);
}
range.addEventListener('input', rate);
rate();
const wifi = $('#wifi');
const system = $('#system');
wifi.addEventListener('click', () => {
const on = wifi.getAttribute('aria-checked') !== 'true';
wifi.setAttribute('aria-checked', String(on));
system.classList.toggle('wifi-off', !on);
$('#listen-state').textContent = on ? 'Listening' : 'Alerts stopped';
$('#wifi-note').textContent = on ? 'Switch it off to see what happens to the baby’s warmth.' : 'Alerts stop, but the cabin is still held at the right temperature.';
});
const READ = [37.6, 37.1, 37.8, 37.3, 36.9, 37.5, 37.2, 37.9, 37.4, 37.3];
const temp = $('#temp-chart');
function drawTemp() {
const w = temp.clientWidth;
const h = temp.clientHeight;
if (!w) return;
temp.setAttribute('viewBox', `0 0 ${w} ${h}`);
temp.replaceChildren();
const L = 10, R = 62, T = 30, B = 34;
const x = (i) => L + 8 + (i * (w - L - R - 16)) / 9;
const y = (v) => T + ((38.1 - v) * (h - T - B)) / 1.4;
temp.append(make('rect', { x: L, y: y(37.9), width: w - L - R, height: y(36.9) - y(37.9), rx: 8, class: 'band' }));
[37.9, 36.9].forEach((v) => temp.append(make('text', { x: w - R + 8, y: y(v) + 5, class: 'lab' }, `${v} °C`)));
temp.append(make('polyline', { points: READ.map((v, i) => `${x(i)},${y(v)}`).join(' '), class: 'line', pathLength: 1 }));
READ.forEach((v, i) => temp.append(make('circle', { cx: x(i), cy: y(v), r: 5, class: 'pt' })));
temp.append(make('text', { x: L, y: h - 6, class: 'lab' }, 'Start'), make('text', { x: w - R, y: h - 6, class: 'lab', 'text-anchor': 'end' }, '1 hour'));
}
new ResizeObserver(drawTemp).observe(temp);
const wave = (i, a, b) => 0.34 + 0.66 * Math.abs(Math.sin(i * a) * 0.7 + Math.sin(i * b) * 0.3);
function barRow(id, total, hit, a, b) {
const box = $(id);
for (let i = 0; i < total; i++) {
const e = document.createElement('i');
if (i >= hit) e.className = 'miss';
e.style.setProperty('--h', wave(i + 2, a, b).toFixed(3));
e.style.setProperty('--d', `${i * 14}ms`);
box.append(e);
}
}
barRow('#bars-urgent', 44, 41, 0.29, 0.83);
barRow('#bars-calm', 78, 60, 0.21, 0.67);
}
{
const queue = [...document.querySelectorAll('[data-src]')];
const tries = new Map();
let loading = false;
const next = () => {
if (loading || !queue.length || document.getElementById('view-home').hidden) return;
loading = true;
const e = queue.shift();
const url = e.dataset.src;
const pic = new Image();
const done = () => { loading = false; setTimeout(next, 60); };
pic.onload = () => { if (e.tagName === 'IMG') e.src = url; else e.style.backgroundImage = `url(${url})`; e.removeAttribute('data-src'); done(); };
pic.onerror = () => { const n = (tries.get(e) || 0) + 1; tries.set(e, n); if (n < 3) queue.push(e); setTimeout(done, 800); };
pic.src = url;
};
addEventListener('hashchange', () => setTimeout(next, 0));
next();
}
