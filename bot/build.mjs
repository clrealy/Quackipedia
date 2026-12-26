// Puts the site together in _site/: site/ + edits/ + the list of changed pages.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cleanTitle } from '../site/js/common.mjs';

fs.rmSync('_site', { recursive: true, force: true });
fs.cpSync('site', '_site', { recursive: true });
// New code gets a new address, so browsers never mix old files with new ones.
const js = fs.readdirSync('_site/js').map(f => `_site/js/${f}`);
const all = createHash('sha256');
for (const f of [...js, '_site/style.css']) all.update(fs.readFileSync(f));
const tag = all.digest('hex').slice(0, 10);
for (const f of js) fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/(from '\.\/[\w-]+\.mjs)'/g, `$1?v=${tag}'`));
fs.writeFileSync('_site/index.html', fs.readFileSync('_site/index.html', 'utf8').replace(/"(style\.css|icon\.svg|js\/app\.mjs)"/g, `"$1?v=${tag}"`));
fs.mkdirSync('_site/edits', { recursive: true });
const pages = [];
for (const f of fs.readdirSync('edits').filter(f => f.endsWith('.json'))) {
  const raw = fs.readFileSync(`edits/${f}`, 'utf8');
  const d = JSON.parse(raw);
  fs.writeFileSync(`_site/edits/${f}`, raw);
  let v = '0', at = 0;
  try { [v, at] = execFileSync('git', ['log', '-1', '--format=%h %ct', '--', `edits/${f}`], { encoding: 'utf8' }).trim().split(' '); } catch { /* no git */ }
  pages.push({ title: d.title, ...(d.name ? { name: d.name } : {}), v: v || '0', at: +at || 0, own: d.text !== undefined });
}
pages.sort((a, b) => b.at - a.at || a.title.localeCompare(b.title));
fs.writeFileSync('_site/edits/index.json', JSON.stringify({
  repo: process.env.GITHUB_REPOSITORY || 'clrealy/Quackipedia',
  art: fs.readdirSync('site/art').filter(f => /\.(png|jpe?g|gif|webp|svg)$/i.test(f)),
  locked: JSON.parse(fs.readFileSync('bot/locked.json', 'utf8')).map(cleanTitle),
  pages,
}));
console.log(`${pages.length} changed pages`);
