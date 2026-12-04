// Build: inlines styles, rule data, engine and app into one dist/index.html.
// One self-contained file deploys anywhere static (GitHub Pages, Vercel, Netlify, S3).
// Usage: node scripts/build.mjs
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = new URL('..', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const json = p => JSON.parse(read(p));

const lists = json('src/data/lists.json');
const rules = ['kr', 'us', 'eu'].map(c => json(`src/rules/${c}.json`));
// Every JSON file in src/presets becomes an example product. Noni first, then alphabetical.
const presets = readdirSync(new URL('src/presets', root)).filter(f => f.endsWith('.json')).sort()
  .map(f => json(`src/presets/${f}`))
  .sort((a, b) => (a.id.startsWith('celimax') ? -1 : 0) - (b.id.startsWith('celimax') ? -1 : 0));

// Refuse to build with an invalid rule set.
const engine = require('../src/engine.js');
const errors = rules.flatMap(s => engine.validateRuleSet(s, lists));
if (errors.length) { console.error('Rule validation failed:\n' + errors.join('\n')); process.exit(1); }

const build = new Date().toISOString().slice(0, 10);
const data = JSON.stringify({ build, lists, rules, presets }).replace(/</g, '\\u003c');

const html = read('src/index.html')
  .replace('/*INJECT:CSS*/', () => read('src/styles.css'))
  .replace('/*INJECT:DATA*/', () => data)
  .replace('/*INJECT:ENGINE*/', () => read('src/engine.js'))
  .replace('/*INJECT:APP*/', () => read('src/app.js'));

mkdirSync(new URL('dist', root), { recursive: true });
writeFileSync(new URL('dist/index.html', root), html);
console.log(`dist/index.html — ${(html.length / 1024).toFixed(1)} KB, ${rules.reduce((a, s) => a + s.rules.length, 0)} rules`);
