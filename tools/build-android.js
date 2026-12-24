// Builds the nurse app: android/NeoGuardian.apk
//   node tools/build-pico.js      first, because the app contains the same small site
//   node tools/build-android.js D:/neoguardian-android-tools
// The tools folder holds: build-tools/ (Android 35), platform/ (Android 35), jdk/ (Java 17).
// The signing key is made there on the first run. Keep it: phones only accept updates signed with the same key.
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const tools = process.argv[2];
if (!tools) { console.error('Give the tools folder'); process.exit(1); }
const inside = (dir, file) => {      // the archives unpack into a folder named after their version
  for (const d of ['.', ...fs.readdirSync(dir)]) { const p = path.join(dir, d, file); if (fs.existsSync(p)) return p; }
  throw new Error(`${file} not found in ${dir}`);
};
const java = inside(path.join(tools, 'jdk'), 'bin/java.exe');
const jbin = path.dirname(java);
const aapt2 = inside(path.join(tools, 'build-tools'), 'aapt2.exe');
const bt = path.dirname(aapt2);
const sdk = inside(path.join(tools, 'platform'), 'android.jar');
const app = path.join(__dirname, '..', 'android');
const out = path.join(app, 'build');
const run = (exe, args) => execFileSync(exe, args, { stdio: ['ignore', 'inherit', 'inherit'] });
const files = (dir, ext) => fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => f.endsWith(ext));

fs.rmSync(out, { recursive: true, force: true });
for (const d of ['classes', 'gen', 'dex', 'assets', 'test']) fs.mkdirSync(path.join(out, d), { recursive: true });

// The site, with the compressed files unpacked
const site = path.join(__dirname, '..', 'pico');
for (const f of files(site, '')) {
  if (fs.statSync(f).isDirectory()) continue;
  const to = path.join(out, 'assets', path.relative(site, f).replace(/\.gz$/, ''));
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, f.endsWith('.gz') ? zlib.gunzipSync(fs.readFileSync(f)) : fs.readFileSync(f));
}

// Alert rules are tested before every build
const src = files(path.join(app, 'src'), '.java');
run(path.join(jbin, 'javac.exe'), ['-d', path.join(out, 'test'), src.find((f) => f.endsWith('Watch.java')), ...files(path.join(app, 'test'), '.java')]);
run(java, ['-cp', path.join(out, 'test'), 'com.neoguardian.nurse.WatchTest']);

run(aapt2, ['compile', '--dir', path.join(app, 'res'), '-o', path.join(out, 'res.zip')]);
run(aapt2, ['link', '-I', sdk, '--manifest', path.join(app, 'AndroidManifest.xml'), '--java', path.join(out, 'gen'), '-A', path.join(out, 'assets'), '-o', path.join(out, 'base.apk'), path.join(out, 'res.zip')]);
run(path.join(jbin, 'javac.exe'), ['-Xlint:-options', '-source', '8', '-target', '8', '-classpath', sdk, '-d', path.join(out, 'classes'), ...src, ...files(path.join(out, 'gen'), '.java')]);
run(java, ['-cp', path.join(bt, 'lib/d8.jar'), 'com.android.tools.r8.D8', '--release', '--min-api', '26', '--lib', sdk, '--output', path.join(out, 'dex'), ...files(path.join(out, 'classes'), '.class')]);
run(path.join(jbin, 'jar.exe'), ['uf', path.join(out, 'base.apk'), '-C', path.join(out, 'dex'), 'classes.dex']);
run(path.join(bt, 'zipalign.exe'), ['-f', '4', path.join(out, 'base.apk'), path.join(out, 'aligned.apk')]);

const key = path.join(tools, 'neoguardian.keystore');
const pass = path.join(tools, 'neoguardian.keystore.password.txt');
if (!fs.existsSync(key)) {
  fs.writeFileSync(pass, crypto.randomBytes(18).toString('hex'));
  run(path.join(jbin, 'keytool.exe'), ['-genkeypair', '-keystore', key, '-storepass:file', pass, '-keypass:file', pass, '-alias', 'neoguardian', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000', '-dname', 'CN=NeoGuardian']);
}
const apk = path.join(app, 'NeoGuardian.apk');
const signer = path.join(bt, 'lib/apksigner.jar');
run(java, ['-jar', signer, 'sign', '--ks', key, '--ks-pass', `file:${pass}`, '--out', apk, path.join(out, 'aligned.apk')]);
run(java, ['-jar', signer, 'verify', '--verbose', apk]);
console.log(`${apk}  ${(fs.statSync(apk).size / 1024).toFixed(0)} KB`);
