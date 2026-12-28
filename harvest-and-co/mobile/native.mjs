/**
 * An update can only replace the app's own code. This prints a fingerprint of everything native, and with "check"
 * it stops when that differs from native.txt: then raise runtimeVersion in app.json, run "node native.mjs write",
 * and give people a new APK.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
const app = JSON.parse(fs.readFileSync('app.json', 'utf8')).expo;
const { version: _v, android: { versionCode: _c, ...android }, ios: { buildNumber: _b, ...ios }, ...rest } = app;
const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8')).packages;
const packages = Object.keys(JSON.parse(fs.readFileSync('package.json', 'utf8')).dependencies).sort().map((n) => `${n}@${lock[`node_modules/${n}`].version}`);
const plugins = fs.readdirSync('plugins').sort().map((f) => fs.readFileSync(`plugins/${f}`, 'utf8'));
const now = crypto.createHash('sha256').update(JSON.stringify([rest, android, ios, packages, plugins, fs.readFileSync('expo-project.json', 'utf8')])).digest('hex');
if (process.argv[2] === 'write') fs.writeFileSync('native.txt', now + '\n');
else if (process.argv[2] === 'check' && fs.readFileSync('native.txt', 'utf8').trim() !== now) { console.error('Something native changed. This needs a new APK, not an update.'); process.exit(1); }
else console.log(now);
