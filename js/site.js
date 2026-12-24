/* NeoGuardian home page: motion and the small interactive demos. The live dashboard is in app.js. */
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

  // ---------- Header turns solid once the page is scrolled ----------
  const header = $('.site-header');
  const onScroll = () => header.classList.toggle('scrolled', scrollY > 24);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // ---------- Things that start when they come into view ----------
  const seen = new IntersectionObserver((list) => list.forEach((x) => {
    if (x.isIntersecting) { x.target.classList.add('seen'); seen.unobserve(x.target); }
  }), { threshold: 0.25 });
  $$('.play-in').forEach((e) => seen.observe(e));

  const loops = new IntersectionObserver((list) => list.forEach(({ target, isIntersecting }) => {
    if (isIntersecting && !calmMotion.matches && !paused) target.play().catch(() => {});
    else target.pause();
  }), { threshold: 0.1 });

  // ---------- Hero: one cry, from sleep to answered ----------
  const hero = $('.hero');
  const canvas = $('#cry-wave');
  const ctx = canvas.getContext('2d');
  const card = $('#hero-alert');
  const PHASES = [
    { key: 'calm', ms: 3200, amp: 0.10, pill: 'CALM', cls: '', title: 'All quiet', note: 'Last fed 2.8 h ago' },
    { key: 'cry', ms: 3000, amp: 0.95, pill: 'LISTENING', cls: 'blue', title: 'Cry heard, recording', note: 'A 10-second clip goes to the laptop' },
    { key: 'urgent', ms: 5200, amp: 0.80, pill: 'URGENT', cls: 'red', title: 'Urgent cry, go to Bed 4 now', note: 'Also check: maybe hungry, last fed 2.8 h ago' },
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

  // ---------- 1,000 births, 14 deaths ----------
  const births = $('#births');
  const lost = new Set([37, 118, 176, 251, 309, 388, 442, 517, 583, 646, 731, 794, 872, 948]);
  const dots = document.createDocumentFragment();
  for (let i = 0; i < 1000; i++) {
    const d = document.createElement('i');
    if (lost.has(i)) d.className = 'lost';
    dots.append(d);
  }
  births.append(dots);

  // ---------- The film ----------
  const film = $('#film-video');
  if (film) $('#film-play').addEventListener('click', (e) => {
    e.currentTarget.hidden = true;
    film.controls = true;
    film.play().catch(() => {});
    film.focus();
  });

  // ---------- Step 2: which sounds get through ----------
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

  // ---------- Step 3: the urgency line (same limits as the dashboard) ----------
  const range = $('#urgency');
  function rate() {
    const v = Number(range.value);
    const box = $('#urgency-box');
    const [cls, pill, action, text] = v >= 59 ? ['red', 'URGENT', 'Go now', 'Pain or fear is likely. The nurse gets a red alert.']
      : v >= 49 ? ['red', 'UNSURE', 'Go now', 'The AI is not sure, so it is treated as urgent.']
        : ['yellow', 'NOT URGENT', 'Check soon', 'More likely a need, such as hunger. The nurse still gets an alert.'];
    box.dataset.level = cls;
    $('.pill', box).className = `pill ${cls}`;
    $('.pill', box).textContent = pill;
    $('#urgency-num').textContent = action;
    $('#urgency-text').textContent = text;
    range.style.setProperty('--v', `${v}%`);
    range.setAttribute('aria-valuetext', `${pill.toLowerCase()}: ${action.toLowerCase()}`);
  }
  range.addEventListener('input', rate);
  rate();

  // ---------- Incubator: switch the Wi-Fi off, the heating keeps going ----------
  const wifi = $('#wifi');
  const system = $('#system');
  wifi.addEventListener('click', () => {
    const on = wifi.getAttribute('aria-checked') !== 'true';
    wifi.setAttribute('aria-checked', String(on));
    system.classList.toggle('wifi-off', !on);
    $('#listen-state').textContent = on ? 'Listening' : 'Alerts stopped';
    $('#wifi-note').textContent = on ? 'Switch it off to see what happens to the baby’s warmth.' : 'Alerts stop, but the cabin is still held at the right temperature.';
  });

  // ---------- Cabin temperature, ten readings in one hour ----------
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

  // ---------- Results: every bar is one recording ----------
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
