// Packages dist/ into a Chrome-loadable zip: extension/release/videovault-extension.zip
// and copies it into the web companion (web/public) so the dashboard can serve it as a download.
import { zipSync } from 'fflate';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
if (!existsSync(join(dist, 'manifest.json'))) {
  console.error('dist/ is missing — run `npm run build` first.');
  process.exit(1);
}

const files = {};
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else files[relative(dist, full).split(sep).join('/')] = new Uint8Array(readFileSync(full));
  }
})(dist);

const zip = zipSync(files, { level: 9 });
const releaseDir = join(root, 'release');
mkdirSync(releaseDir, { recursive: true });
const out = join(releaseDir, 'videovault-extension.zip');
writeFileSync(out, zip);
console.log(`[videovault] packaged ${Object.keys(files).length} files -> ${out} (${(zip.length / 1024).toFixed(1)} KB)`);

const webPublic = resolve(root, '..', 'web', 'public');
if (existsSync(webPublic)) {
  writeFileSync(join(webPublic, 'videovault-extension.zip'), zip);
  console.log(`[videovault] copied zip -> ${join(webPublic, 'videovault-extension.zip')}`);
}
