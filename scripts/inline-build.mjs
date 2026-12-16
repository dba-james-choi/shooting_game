// Inlines the Vite build (dist/) into one self-contained HTML file: dist-single/index.html.
// Useful for hosts that only accept a single document.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const dist = process.argv[2] ?? 'dist';
const out = process.argv[3] ?? 'dist-single/index.html';
let html = readFileSync(join(dist, 'index.html'), 'utf8');

html = html.replace(/<script type="module" crossorigin src="\.\/(assets\/[^"]+\.js)"><\/script>/, (_, file) => {
  const js = readFileSync(join(dist, file), 'utf8').replace(/<\/script/gi, '<\\/script');
  return `<!--js-->`.concat(`\n<script type="module">${js}</script>`);
});
html = html.replace(/<link rel="stylesheet" crossorigin href="\.\/(assets\/[^"]+\.css)">/, (_, file) => {
  const css = readFileSync(join(dist, file), 'utf8');
  return `<style>${css}</style>`;
});
// the module script must run after the DOM it touches exists: move it to the end of <body>
const m = html.match(/<!--js-->\n(<script type="module">[\s\S]*?<\/script>)/);
if (m) {
  html = html.replace(m[0], () => '');
  // function replacements: the bundle contains `$&`-like sequences that string replacements would expand
  html = html.replace('</body>', () => `${m[1]}\n</body>`);
}
if (html.includes('./assets/')) throw new Error('unexpected asset reference left in HTML');
html = html.replace(/^<!doctype html>/i, '<!DOCTYPE html>');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`wrote ${out} (${(html.length / 1024).toFixed(0)} KiB)`);
