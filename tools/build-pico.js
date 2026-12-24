// Makes the small copy of the site that lives on the Raspberry Pi Pico 2 W.
// Run from the project folder after changing the site:  node tools/build-pico.js
// Then put the contents of pico/ in the data folder of the PlatformIO project and run "Upload Filesystem Image".
// Text files are rebuilt here. The small pictures and fonts in pico/img and pico/fonts are ready-made.
// The styles and script are stored compressed. The Pico's web server finds the .gz files by itself,
// so this copy works from the Pico, not by opening index.html on a computer.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const write = (f, s) => { const p = path.join(root, 'pico', f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const swap = (s, from, to) => { const out = s.replace(from, to); if (out === s) throw new Error(`Not found: ${from}`); return out; };

// ---------- Page: stills in place of video, pictures loaded by the script below ----------
let html = read('index.html');
html = swap(html, /<video class="hero-bg"[\s\S]*?<\/video>/, '<img class="hero-bg" data-src="img/night.webp" alt="">');
html = swap(html, /<video data-loop[^>]*img\/listen\.jpg[\s\S]*?<\/video>/, '<img data-src="img/listen.webp" alt="">');
html = swap(html, /<video data-loop[^>]*img\/tablet\.jpg[\s\S]*?<\/video>/, '<img data-src="img/tablet.webp" alt="">');
html = swap(html, /<video id="film-video"[\s\S]*?<\/video>\s*<button id="film-play"[\s\S]*?<\/button>/, '<img data-src="img/crying.webp" alt="Four newborns crying at once in a hospital ward">');
html = swap(html, '<a class="btn btn-ghost" href="#film">Watch the film</a>', '<a class="btn btn-ghost" href="#dashboard">Open the dashboard</a>');
html = swap(html, /src="img\/team\/(\w+)\.webp"/g, 'data-src="img/$1.webp"');
html = swap(html, 'class="next-bg"', 'class="next-bg" data-src="img/day.webp"');
html = html.replace(/<meta property="og:[^>]*>\n|<link rel="preload"[^>]*>\n|<link rel="icon" href="favicon\.ico"[^>]*>\n|<script src="js\/site\.js"><\/script>\n?/g, '');
html = html.replace(/ loading="lazy"/g, '').replace(/<!--[\s\S]*?-->\n?/g, '').replace(/^\s+/gm, '');
if (/\.mp4|\.jpg|<video/.test(html)) throw new Error('A large file is still linked');
write('index.html', html);

// ---------- Styles: two fonts, and a slow drift that keeps the stills alive ----------
let css = read('css/style.css').replace(/@font-face[^}]*\}\n/g, '');
css = swap(css, ' background: url(../img/ward-day.jpg) 50% 60% / cover;', ' background: 50% 60% / cover;');
css = `@font-face{font-family:'Fredoka';src:url(../fonts/f.woff2) format('woff2');font-weight:400 700;font-display:swap}
@font-face{font-family:'Nunito Sans';src:url(../fonts/n.woff2) format('woff2');font-weight:400 600;font-display:swap}
${css}
[data-src]{opacity:0}
img,.next-bg{transition:opacity .8s}
.hero-bg,.step-pic img,.film img{animation:drift 16s ease-in-out infinite alternate}
@keyframes drift{to{transform:scale(1.07)}}`;
css = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*\n\s*/g, '\n').replace(/\s*([{};,])\s*/g, '$1').replace(/: /g, ':').replace(/;}/g, '}').trim();
write('css/style.css.gz', zlib.gzipSync(css, { level: 9 }));

// ---------- Script: one file, with pictures fetched one at a time ----------
const pictures = path.join(root, 'pico', 'img');
const hash = crypto.createHash('sha1');
for (const f of fs.readdirSync(pictures).sort()) hash.update(fs.readFileSync(path.join(pictures, f)));
const version = hash.digest('hex').slice(0, 8);      // changes when a picture changes, so browsers fetch the new ones
const loader = `
{
  // The Pico answers one request at a time and also records sound, so pictures wait their turn.
  // Nothing is fetched while the nurse dashboard is open. After the first visit they come from the browser's own cache.
  const queue = [...document.querySelectorAll('[data-src]')];
  const tries = new Map();
  let loading = false;
  const next = () => {
    if (loading || !queue.length || document.getElementById('view-home').hidden) return;
    loading = true;
    const e = queue.shift();
    const done = (wait) => setTimeout(() => { loading = false; next(); }, wait);
    fetch(e.dataset.src + '?v=${version}', { cache: 'force-cache' })
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then((data) => {
        const url = URL.createObjectURL(new Blob([data], { type: 'image/webp' }));      // the Pico does not know this file type
        if (e.tagName === 'IMG') e.src = url; else e.style.backgroundImage = \`url(\${url})\`;
        e.removeAttribute('data-src');
        done(60);
      })
      .catch(() => { const n = (tries.get(e) || 0) + 1; tries.set(e, n); if (n < 3) queue.push(e); done(800); });
  };
  addEventListener('hashchange', () => setTimeout(next, 0));
  next();
}
`;
const js = (read('js/app.js') + read('js/site.js') + loader).replace(/^\s*\/\*.*\*\/\s*$/gm, '').replace(/^\s*\/\/.*$/gm, '').replace(/^\s+/gm, '');
new Function(js);      // stops here if the joined script has a syntax error
write('js/app.js.gz', zlib.gzipSync(js, { level: 9 }));
for (const f of ['favicon.svg', 'apple-touch-icon.png']) fs.copyFileSync(path.join(root, f), path.join(root, 'pico', f));      // the second is the icon when an iPhone adds the page to its Home Screen

// ---------- Size check ----------
const LIMIT = 400 * 1024;      // the project gives the Pico 512 KB for files (filesystem_size = 0.5m)
let bytes = 0;
let flash = 0;
(function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) { walk(p); continue; }
    const n = fs.statSync(p).size;
    bytes += n;
    flash += Math.ceil(n / 4096) * 4096;      // the Pico stores files in 4 KB blocks
    console.log(`${(n / 1024).toFixed(1).padStart(7)} KB  ${path.relative(path.join(root, 'pico'), p).replace(/\\/g, '/')}`);
  }
}(path.join(root, 'pico')));
console.log(`Total ${(bytes / 1024).toFixed(0)} KB, about ${(flash / 1024).toFixed(0)} KB on the Pico`);
if (flash > LIMIT) { console.error(`Too big: keep it under ${LIMIT / 1024} KB`); process.exit(1); }
