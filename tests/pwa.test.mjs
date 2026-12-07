// Confere que o service worker guarda todos os arquivos do app e que eles são publicados no Vercel.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const shell = JSON.parse(read('sw.js').match(/const SHELL = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"').replace(/,\s*\]/, ']'));

test('o service worker guarda todos os módulos e fontes do app', () => {
  for (const file of readdirSync(new URL('js/', root))) assert.ok(shell.includes(`/js/${file}`), `falta /js/${file} em SHELL (sw.js)`);
  for (const file of readdirSync(new URL('fonts/', root)).filter((f) => f.endsWith('.woff2'))) assert.ok(shell.includes(`/fonts/${file}`), `falta /fonts/${file}`);
});

test('os arquivos guardados existem e são publicados pelo vercel.json', () => {
  const builds = JSON.parse(read('vercel.json')).builds.map((b) => new RegExp(`^${b.src.replace(/\./g, '\\.').replace('*', '[^/]+')}$`));
  for (const url of shell.filter((u) => u !== '/')) {
    const file = url.slice(1);
    assert.ok(existsSync(new URL(file, root)), `${file} não existe`);
    assert.ok(builds.some((pattern) => pattern.test(file)), `${file} não está nos builds do vercel.json`);
  }
});

test('o manifesto aponta para ícones que existem', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable'));
  for (const icon of manifest.icons) assert.ok(existsSync(new URL(icon.src, root)), `${icon.src} não existe`);
});
