// Build heetlak web assets into www/ for the browser preview and Capacitor.
import { cp, rm, mkdir, readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');
const src = path.join(root, 'src');
const out = path.join(root, 'www');

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

for (const entry of await readdir(src)) {
  if (entry === 'parts') continue;
  await cp(path.join(src, entry), path.join(out, entry), { recursive: true });
}

// Catch broken JavaScript before it reaches a device.
const html = await readFile(path.join(out, 'index.html'), 'utf8');
const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
for (const code of inline) {
  new vm.Script(code, { filename: 'index.html#inline-script' });
}
for (const file of ['native.js']) {
  if (existsSync(path.join(out, file))) {
    new vm.Script(await readFile(path.join(out, file), 'utf8'), { filename: file });
  }
}

// Native builds must not depend on the network.
const remote = [...html.matchAll(/(?:src|href)=["'](https?:\/\/[^"']+)/g)].map(m => m[1]);
if (remote.length) {
  console.error('Remote assets found in index.html:', remote);
  process.exit(1);
}

let bytes = 0;
const walk = async dir => {
  for (const name of await readdir(dir)) {
    const p = path.join(dir, name);
    const s = await stat(p);
    if (s.isDirectory()) await walk(p); else bytes += s.size;
  }
};
await walk(out);
console.log(`Built www/ (${(bytes / 1024).toFixed(1)} KB) — syntax OK, offline assets only.`);
