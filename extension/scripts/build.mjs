// VideoVault extension build: Tailwind (CLI) -> CSS, esbuild -> IIFE bundles, static assets -> dist/.
// Everything ships as local files, so the extension never needs inline scripts or remote code (zero CSP violations).
import { build, context } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderIcon } from './icons.mjs';

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const tmp = join(root, '.build');
const watch = process.argv.includes('--watch');
const tailwindCli = join(dirname(require.resolve('tailwindcss/package.json')), 'lib', 'cli.js');

function tailwind(config, input, output) {
  execFileSync(process.execPath, [tailwindCli, '-c', config, '-i', input, '-o', output, '--minify'], {
    cwd: root,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}

/** The overlay lives in the page; page `html { font-size }` varies (YouTube uses 10px), so convert rem -> px. */
function remToPx(css) {
  return css.replace(/(-?\d*\.?\d+)rem\b/g, (_, n) => `${+(parseFloat(n) * 16).toFixed(3)}px`);
}

function buildCss() {
  mkdirSync(tmp, { recursive: true });
  const overlayOut = join(tmp, 'overlay.raw.css');
  tailwind('tailwind.overlay.config.cjs', 'src/content/overlay.css', overlayOut);
  writeFileSync(join(tmp, 'overlay.css'), remToPx(readFileSync(overlayOut, 'utf8')));
  tailwind('tailwind.popup.config.cjs', 'src/popup/popup.css', join(dist, 'popup.css'));
}

function copyStatic() {
  const manifest = JSON.parse(readFileSync(join(root, 'src', 'manifest.json'), 'utf8'));
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  manifest.version = pkg.version;
  writeFileSync(join(dist, 'manifest.json'), JSON.stringify(manifest, null, 2));
  cpSync(join(root, 'src', 'popup', 'popup.html'), join(dist, 'popup.html'));
  mkdirSync(join(dist, 'icons'), { recursive: true });
  for (const size of [16, 32, 48, 128]) writeFileSync(join(dist, 'icons', `icon${size}.png`), renderIcon(size));
}

const shared = {
  bundle: true,
  format: 'iife',
  target: ['chrome110'],
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  legalComments: 'none',
  loader: { '.css': 'text' },
  logLevel: 'info',
};

const entries = [
  { entryPoints: [join(root, 'src/content/index.ts')], outfile: join(dist, 'content.js') },
  { entryPoints: [join(root, 'src/background/index.ts')], outfile: join(dist, 'background.js') },
  { entryPoints: [join(root, 'src/popup/popup.ts')], outfile: join(dist, 'popup.js') },
];

if (existsSync(dist)) rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
buildCss();
copyStatic();

if (watch) {
  const ctxs = await Promise.all(entries.map((e) => context({ ...shared, ...e })));
  await Promise.all(ctxs.map((c) => c.watch()));
  console.log('[videovault] watching for changes… (re-run for CSS/manifest changes)');
} else {
  await Promise.all(entries.map((e) => build({ ...shared, ...e })));
  console.log(`[videovault] build complete -> ${dist}`);
}
