/* NeoGuardian website: live nurse dashboard (Bed 1), Bed 1 details and a checklist assistant */

// ---------- Where the AI runs ----------
// Opened from the laptop app (port 5000): same address. From Vercel: the laptop, default http://127.0.0.1:5000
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

// ---------- Demo states (for the public site, when no AI is connected) ----------
const base = { is_cry: true, seconds: 10, age_s: 8, time: 'demo' };
const DEMO = [
  { ...base, id: 1, level: 'RED', why: 'Urgent cry · sounds most like pain', care: [2.8, 1.1],
    tips: ['Pain sounds likely: check tummy (gas), temperature and tight clothes'] },
  { ...base, id: 2, level: 'YELLOW', why: 'Not urgent', care: [null, null], tips: [] },
  { ...base, id: 3, level: 'CALM', why: 'No cry detected', is_cry: false, care: [1.2, 0.8],
    tips: ['Check comfort: position, temperature, needs holding'] }
];

// ---------- Small helpers ----------
const ago = (h) => (h < 0.05 ? 'just now' : h < 1 ? `${Math.round(h * 60)} min ago` : `${h.toFixed(1)} h ago`);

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

// ---------- Last feed and last diaper, entered by the nurse ----------
// The Pico keeps the times, so every nurse phone shows the same ones. With older Pico code they stay on this device.
const HOUR = 3600000;
const CARE_KEY = 'ng_care';
const CARE = {
  fed: { label: 'LAST FED', question: 'When was the baby last fed?', path: '/fed', oldAfter: 3 },
  diaper: { label: 'LAST DIAPER', question: 'When was the diaper last changed?', path: '/diaper', oldAfter: 4 }
};
let care = loadCare();      // { fed: { at, set } or null, diaper: ... }: when it happened, and when a nurse entered it
let askedId = null;
let snoozeUntil = 0;

function loadCare() {
  try { return { fed: null, diaper: null, ...JSON.parse(localStorage.getItem(CARE_KEY)) }; } catch (e) { return { fed: null, diaper: null }; }
}

// Times that came with the newest result (null = nobody has entered one yet)
function readCare(d) {
  if (!('care_fed_min' in d)) return;
  const now = Date.now();
  for (const k of Object.keys(CARE)) {
    const min = d[`care_${k}_min`];
    care[k] = min == null ? null : { at: now - min * 60000, set: now - d[`care_${k}_set_min`] * 60000 };
  }
}

const hours = (k) => (care[k] ? (Date.now() - care[k].at) / HOUR : null);
const clockTime = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const missing = (k) => !care[k] || (hours(k) >= CARE[k].oldAfter && Date.now() - care[k].set > HOUR);

async function saveCare(k, minutes) {
  const now = Date.now();
  care[k] = { at: now - minutes * 60000, set: now };
  if (demo >= 0) return;
  try { localStorage.setItem(CARE_KEY, JSON.stringify(care)); } catch (e) { /* private mode */ }
  // "Just now" uses the button route, so the AI laptop hears about it too
  try { await fetch(API + (minutes ? `/care?${k}_min=${minutes}` : CARE[k].path), { method: 'POST' }); } catch (e) { /* offline */ }
}

// What to check first: the AI's advice about the sound, plus rules based on the times the nurse entered
const ABOUT_CARE = /hungr|\bfed\b|feed|burp|diaper|chang/i;
function tips() {
  const sound = live.tips.filter((t) => !ABOUT_CARE.test(t));
  const f = hours('fed');
  const d = hours('diaper');
  const out = [];
  if (f != null && f >= 2) out.push(`Likely hungry: last fed ${ago(f)}`);
  if (d != null && d >= 3) out.push(`Diaper is due: last changed ${ago(d)}`);
  if (f != null && f <= 0.5) out.push(`Fed ${ago(f)}: may need burping`);
  if (f == null || d == null) out.push('Enter the last feed and diaper times to see the likely reason');
  else if (!out.length) out.push('Not due for a feed or a diaper: check comfort, position and temperature');
  return live.level === 'RED' ? [...sound, ...out] : [...out, ...sound];
}

const askBox = el('dialog', 'ask');
document.body.append(askBox);

function askCare(auto) {
  if (askBox.open) return;
  askBox.dataset.auto = auto ? '1' : '';
  const picked = {};
  const save = button('Save', 'sq dark', async () => {
    save.disabled = true;
    await Promise.all(Object.entries(picked).map(([k, input]) => {
      const now = new Date();
      const [h, m] = input.value.split(':').map(Number);
      let min = now.getHours() * 60 + now.getMinutes() - (h * 60 + m);
      if (min < 0) min += 1440;      // a time later than now means yesterday
      return saveCare(k, min);
    }));
    askBox.close();
    lastSig = '';
    poll();
  });
  save.disabled = true;
  const title = el('h2', '', auto ? 'Bed 1 is crying. It is not urgent.' : 'Feed and diaper times');
  title.id = 'ask-title';
  askBox.setAttribute('aria-labelledby', 'ask-title');
  askBox.replaceChildren(title, el('p', 'muted', 'These times show the likely reason for the cry.'));
  for (const [k, c] of Object.entries(CARE)) {
    const box = el('fieldset', 'ask-row');
    const input = el('input', 'field');
    input.type = 'time';
    input.setAttribute('aria-label', `${c.question} Exact time`);
    const chips = el('div', 'ask-chips');
    const pick = (chip) => {
      [...chips.children].forEach((b) => b.setAttribute('aria-pressed', String(b === chip)));
      if (input.value) picked[k] = input; else delete picked[k];
      save.disabled = !Object.keys(picked).length;
    };
    [['Just now', 0], ['30 min ago', 30], ['1 h ago', 60], ['2 h ago', 120], ['3 h ago', 180], ['4 h ago', 240]].forEach(([label, min]) => {
      const chip = button(label, 'sq', () => {
        const t = new Date(Date.now() - min * 60000);
        input.value = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
        pick(chip);
      });
      chip.setAttribute('aria-pressed', 'false');
      chips.append(chip);
    });
    input.addEventListener('input', () => pick(null));
    const exact = el('label', 'ask-exact', 'or at ');
    exact.append(input);
    box.append(el('legend', '', c.question), chips, exact);
    askBox.append(box);
  }
  const row = el('div', 'baby-actions');
  row.append(save, button('Later', 'sq', () => askBox.close()));
  askBox.append(row);
  askBox.showModal();
}
askBox.addEventListener('close', () => { snoozeUntil = Date.now() + 10 * 60000; });

// A cry that is not urgent usually has a simple cause, so ask for the times that explain it
function askIfNeeded() {
  if (askBox.open && askBox.dataset.auto && live && live.level === 'RED') { askBox.close(); return; }      // never cover an urgent alert
  if (view === 'home' || !live || status(live).cls !== 'yellow' || live.id === askedId || Date.now() < snoozeUntil) return;
  if (!missing('fed') && !missing('diaper')) return;
  askedId = live.id;
  askCare(true);
}

// ---------- Talking to the AI ----------
async function poll() {
  if (busy) return;
  busy = true;
  if (demo < 0) {
    try {
      const r = await fetch(`${API}/latest`, { cache: 'no-store', signal: AbortSignal.timeout ? AbortSignal.timeout(3000) : undefined });
      const d = await r.json();
      readCare(d);
      live = d.waiting ? null : d;
      online = true;
    } catch (e) { live = null; online = false; }
  }
  busy = false;
  render();
  askIfNeeded();
}

async function act(path, kind) {
  if (kind) { await saveCare(kind, 0); render(true); poll(); return; }
  if (demo >= 0) {
    live = { ...live, level: 'CALM', is_cry: false, why: 'Resolved by nurse' };
    render(true);
    return;
  }
  try { await fetch(API + path, { method: 'POST' }); } catch (e) { /* offline */ }
  poll();
}

// What Bed 1 shows: colour class, pill text and one line of status
function status(d) {
  if (demo < 0 && !online) return location.hostname === '192.168.4.1' ? { cls: 'off', pill: 'NO CONNECTION', text: 'Pico not reached' } : { cls: 'off', pill: 'NO AI', text: 'AI not connected' };
  if (!d) return { cls: 'off', pill: 'WAITING', text: 'Waiting for the first clip from the Pico' };
  if (d.laptop_age_s > 20) return { cls: 'off', pill: 'AI OFFLINE', text: 'The AI laptop is not connected to the Pico Wi-Fi' };
  if (d.age_s > 150) return { cls: 'off', pill: 'PICO OFFLINE?', text: `No clip for ${Math.round(d.age_s / 60)} min` };
  const lv = d.level.toLowerCase();
  return { cls: lv === 'calm' ? '' : lv, pill: { red: 'URGENT', yellow: 'NOT URGENT', calm: 'CALM' }[lv], text: lv === 'yellow' && ABOUT_CARE.test(d.why) ? 'Not urgent' : d.why.replace(/\s*\(?\d+(\.\d+)?\s*%\)?/g, '') };
}

// ---------- Bed cards ----------
function bedCard(detail) {
  const s = status(live);
  const card = el(detail ? 'div' : 'article', `baby ${s.cls}`);
  card.append(el('span', `pill ${s.cls === 'off' ? 'grey' : s.cls}`, s.pill));
  const head = el('div', 'baby-head');
  head.append(el('span', 'baby-bed', 'Bed 1'), el('span', 'baby-status', s.text));
  card.append(head);

  if (live && s.cls !== 'off') {
    const facts = el('div', 'facts');
    Object.entries(CARE).forEach(([k, c]) => {
      const f = button('', `fact${care[k] ? '' : ' empty'}`, () => askCare(false));
      f.append(el('small', '', c.label), el('b', '', care[k] ? clockTime(care[k].at) : 'Tap to enter'), el('span', '', care[k] ? ago(hours(k)) : 'Not entered yet'));
      facts.append(f);
    });
    card.append(facts, el('div', 'tip', live.is_cry ? tips()[0] : 'Resting. No action needed.'));
    const actions = el('div', 'baby-actions');
    actions.append(
      button('Fed now', 'sq', () => act('/fed', 'fed')),
      button('Changed now', 'sq', () => act('/diaper', 'diaper')),
      button('Resolved', 'sq dark', () => act('/resolved'))
    );
    card.append(actions);
  }

  if (demo < 0 && !online) {
    const help = el('div', 'connect-help');
    help.append(el('p', '', location.hostname === '192.168.4.1'
      ? 'This phone cannot reach the incubator. Join the NeoGuardian-Pico Wi-Fi and check that the Pico is on. This page connects by itself.'
      : ON_LAPTOP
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

// ---------- Rendering ----------
function sig() {
  const d = live;
  return [view, online, demo, d && d.id, d && d.level, d && d.why, ...Object.keys(CARE).map((k) => care[k] && clockTime(care[k].at) + ago(hours(k))), d && d.age_s > 150, d && d.laptop_age_s > 20].join('|');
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
    info.textContent = `Recorded at ${live.time} · ${Math.round(live.seconds)} s`;
  } else {
    info.textContent = demo >= 0 ? 'Demo data has no sound.' : 'No recorded sound yet.';
  }
  const box = document.getElementById('bed-layers');
  box.replaceChildren();
  if (!live) return;
  // No AI scores here: a score such as 82% is easily mistaken for the accuracy of the system
  const rows = [`Is it a cry? ${live.is_cry ? 'Yes' : 'No'}`];
  if (live.is_cry) rows.push(`Is it urgent? ${live.level === 'RED' ? 'Yes' : 'No'}`, 'What to check first: ' + tips().join(' / '));
  rows.forEach((t) => box.append(el('p', '', t)));
}

// ---------- Checklist assistant (runs in the browser: no internet, no cloud) ----------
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
  const steps = ['Look at colour and breathing first.', ...tips().slice(0, 2),
    'Check diaper, temperature, clothing and position.', 'Not calm after about 10 minutes, or any danger sign: call the doctor.'];
  return [live.level === 'RED' ? 'URGENT: go to Bed 1 now.' : 'Not urgent, but please check Bed 1.', ...steps.map((t, i) => `${i + 1}. ${t}`)];
}

const INTENTS = [
  [/danger|emergency|doctor|breath|blue|pale|floppy|limp|seizure|red flag/, () => FLAGS],
  [/fever|temperature|\bhot\b|\bcold\b|warm/, () => ['Check the temperature (armpit). Normal is about 36.5–37.5 °C.',
    'Call the doctor now if it is 38.0 °C or higher, or below 36.5 °C.', 'If normal: check blankets and clothing (not too many layers, not too few).']],
  [/hungry|hunger|feed|milk|breast|bottle/, () => {
    const h = hours('fed');
    if (h == null) return ['Newborns usually feed every 2–3 hours.', 'The last feed is not entered yet. Tap LAST FED on the bed card.'];
    return [`Last fed ${ago(h)}. Newborns usually feed every 2–3 hours.`,
      h >= 2 ? 'It is time: feed now, then burp.' : h * 60 <= 30 ? 'Fed recently: try burping instead of feeding again.' : 'Not due yet: check diaper and comfort first.'];
  }],
  [/diaper|nappy|wet|dirty|poop|stool/, () => {
    const d = hours('diaper');
    if (d == null) return ['Check for a wet or dirty diaper and for redness.', 'The last change is not entered yet. Tap LAST DIAPER on the bed card.'];
    return [`Last changed ${ago(d)}.`, d >= 3 ? 'Overdue: check and change now.' : 'If the cry continues, check anyway: wet or dirty diaper, redness.'];
  }],
  [/gas|burp|wind|tummy|belly|colic/, () => ['Hold the baby upright on your shoulder and pat or rub the back gently for 1–2 minutes.',
    'Try gentle bicycle legs or a clockwise tummy rub.', 'Hard or swollen tummy, or green vomit: call the doctor.']],
  [/urgent|serious|how bad|urgency|why red|why/, () => {
    if (!live) return ['No result yet.'];
    if (!live.is_cry) return ['No cry detected, so there is no urgency rating.'];
    return [live.level === 'RED' ? 'Yes, this cry is urgent. Go to Bed 1 now.' : 'No, this cry is not urgent, but please check Bed 1.',
      'If the AI is unsure, the cry is treated as urgent. Crying for 5 minutes or more also turns red.',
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

// ---------- Instant recording: the Pico records when asked, and the assistant shows every step ----------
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
    readCare(s.result);
    live = s.result;
    online = true;
    render(true);
    askIfNeeded();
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

// ---------- Dashboard controls ----------
function testUrl() {
  const u = new URL(API || location.origin);
  return `${u.protocol}//${u.hostname}:7860/`;
}

document.getElementById('demo-btn').addEventListener('click', () => {
  demo = demo >= 2 ? -1 : demo + 1;
  live = demo >= 0 ? { ...DEMO[demo] } : null;
  snoozeUntil = 0;
  askedId = null;
  const at = (h) => (h == null ? null : { at: Date.now() - h * HOUR, set: Date.now() });
  care = demo >= 0 ? { fed: at(live.care[0]), diaper: at(live.care[1]) } : loadCare();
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

// ---------- Page switching (home / #dashboard / #bed1) ----------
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
    poll().then(() => { if (view === 'bed') greetOnce(); });      // greet once the state of Bed 1 is known
  }
  menuLinks.classList.remove('open');
  menuBtn.setAttribute('aria-expanded', 'false');
}

// ---------- Mobile menu ----------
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
