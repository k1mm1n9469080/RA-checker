// Run: node --test tests/
// Example products are regression fixtures: if a rule change alters their result,
// the test fails and the change must be reviewed on purpose.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const engine = require('../src/engine.js');
const read = p => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));

const lists = read('../src/data/lists.json');
const sets = ['kr', 'us', 'eu'].map(c => read(`../src/rules/${c}.json`));
const presets = readdirSync(new URL('../src/presets', import.meta.url)).filter(f => f.endsWith('.json')).map(f => read(`../src/presets/${f}`));
const noni = presets.find(p => p.id.startsWith('celimax-noni'));
const demo = presets.find(p => p.id === 'demo-violations');

const statusOf = (res, country, id) => res[country].findings.find(f => f.id === id)?.status;

test('every rule set is valid: id, category, source (https + type) and verification level', () => {
  for (const set of sets) assert.deepEqual(engine.validateRuleSet(set, lists), [], set.country);
});

test('every example product has the product-record shape and runs', () => {
  for (const p of presets) {
    assert.ok(p.id && p.label && p.input, p.id);
    const r = engine.run(p.input, sets, lists);
    assert.deepEqual(Object.keys(r).sort(), ['EU', 'KR', 'US']);
  }
});

test('ingredient parsing keeps 1,2-Hexanediol whole', () => {
  assert.deepEqual(engine.parseIngredients('Water, 1,2-Hexanediol, Glycerin'), ['Water', '1,2-Hexanediol', 'Glycerin']);
  assert.equal(engine.parseIngredients(noni.input.ingredients).length, 34);
});

test('Noni ampoule: Korea', () => {
  const r = engine.run(noni.input, sets, lists);
  assert.equal(statusOf(r, 'KR', 'KR-LBL-001'), 'pass');
  assert.equal(statusOf(r, 'KR', 'KR-CLM-002'), 'pass');
  assert.equal(statusOf(r, 'KR', 'KR-CLM-001'), undefined);
  assert.equal(statusOf(r, 'KR', 'KR-ING-002'), 'review');
  assert.equal(statusOf(r, 'KR', 'KR-ING-001'), 'pass');
  assert.equal(statusOf(r, 'KR', 'KR-CLS-FUNC'), 'info');
});

test('Noni ampoule: United States', () => {
  const r = engine.run(noni.input, sets, lists);
  assert.equal(statusOf(r, 'US', 'US-CLM-001'), 'review'); // "inflamed": risk signal, not a proven violation
  assert.equal(r.US.findings.find(f => f.id === 'US-CLM-001').risk, 'high');
  assert.equal(r.US.summary.fail, 0);                       // nothing objectively wrong on the US label input
  assert.equal(statusOf(r, 'US', 'US-CLS-COS'), 'info');
  assert.equal(statusOf(r, 'US', 'US-CLM-004'), 'review');
  assert.equal(statusOf(r, 'US', 'US-LBL-001'), 'pass');
  assert.equal(statusOf(r, 'US', 'US-ING-001'), 'pass');
  assert.match(r.US.findings.find(f => f.id === 'US-LBL-002').message, /1\.01 fl oz/);
});

test('Noni ampoule: EU incl. CPNP checklist', () => {
  const r = engine.run(noni.input, sets, lists);
  assert.equal(statusOf(r, 'EU', 'EU-LBL-001'), 'fail');
  assert.equal(statusOf(r, 'EU', 'EU-LBL-002'), 'review');
  assert.equal(statusOf(r, 'EU', 'EU-CLM-001'), 'review');
  assert.equal(statusOf(r, 'EU', 'EU-ING-004'), 'pass');
  assert.equal(statusOf(r, 'EU', 'EU-CPNP-F'), 'pass');
  assert.equal(statusOf(r, 'EU', 'EU-CPNP-H'), 'todo');
  assert.match(r.EU.findings.find(f => f.id === 'EU-CPNP-CD').message, /대한민국/);
});

test('Fictional violations product: every country flags it', () => {
  const r = engine.run(demo.input, sets, lists);
  assert.equal(statusOf(r, 'KR', 'KR-LBL-001'), 'fail');  // 레티놀 함량 없음
  assert.equal(statusOf(r, 'KR', 'KR-CLM-001'), 'review'); // 기미 삭제, 치료 (위험 높음)
  assert.equal(statusOf(r, 'KR', 'KR-CLM-002'), 'review'); // 미백 표현, 기능성 아님 (위험 높음)
  assert.equal(statusOf(r, 'KR', 'KR-CLS-GEN'), 'info');
  assert.equal(statusOf(r, 'KR', 'KR-CLM-003'), 'review'); // 98%, 임상
  assert.equal(statusOf(r, 'KR', 'KR-ING-001'), 'review'); // Limonene, Linalool
  assert.equal(statusOf(r, 'US', 'US-LBL-001'), 'fail');  // Aqua only
  assert.equal(statusOf(r, 'US', 'US-CLM-001'), 'review'); // treats eczema, collagen
  assert.equal(statusOf(r, 'US', 'US-CLM-002'), 'review'); // SPF -> OTC M020
  assert.equal(statusOf(r, 'US', 'US-CLS-OTC'), 'info');
  assert.equal(statusOf(r, 'US', 'US-ING-002'), 'review'); // CI 77491
  assert.equal(statusOf(r, 'EU', 'EU-ING-005'), 'fail');  // Butylphenyl Methylpropional
  assert.equal(statusOf(r, 'EU', 'EU-ING-004'), 'review'); // Retinol
  assert.equal(statusOf(r, 'EU', 'EU-LBL-001'), 'pass');  // Aqua
  assert.equal(statusOf(r, 'EU', 'EU-LBL-002'), 'pass');  // 36 months -> PAO
  assert.equal(statusOf(r, 'EU', 'EU-CPNP-F'), 'review'); // nano
});

test('missing content for a named ingredient fails', () => {
  const r = engine.run({ ...noni.input, nameIngredientContent: '' }, sets, lists);
  assert.equal(statusOf(r, 'KR', 'KR-LBL-001'), 'fail');
});


test('KR tab uses the Korean label; US/EU use the shared English label', () => {
  const r = engine.run(noni.input, sets, lists);
  assert.equal(r.KR.data.ingredients, 'own');
  assert.equal(r.US.data.ingredients, 'shared');
  // 로즈마리잎오일, 만다린껍질추출물 -> aromatic heuristic on the Korean list
  const h = r.KR.findings.find(f => f.id === 'KR-ING-002');
  assert.equal(h.status, 'review');
  assert.ok(h.evidence.some(e => e.includes('로즈마리')));
  // 노니열매추출물(0.7%) is parsed with its content
  assert.ok(engine.parseIngredients(noni.input.ingredientsKr).includes('노니열매추출물(0.7%)'));
  assert.ok(engine.parseIngredients(noni.input.ingredientsKr).includes('1,2-헥산다이올'));
});

test('Korean allergen names are matched', () => {
  const input = { ...noni.input, ingredientsKr: '정제수, 리모넨, 아이소유제놀' };
  const r = engine.run(input, sets, lists);
  const f = r.KR.findings.find(x => x.id === 'KR-ING-001');
  assert.equal(f.status, 'review');
  assert.deepEqual(f.evidence.sort(), ['리모넨', '아이소유제놀']);
});

test('Empty Korean fields fall back to the shared label', () => {
  const input = { ...noni.input, ingredientsKr: '', claimsKr: '' };
  const r = engine.run(input, sets, lists);
  assert.equal(r.KR.data.ingredients, 'shared');
});

test('KR: 의료시술 연상 표현(주사기 크림 등)을 확인 필요·위험 높음으로 잡는다', () => {
  const r = engine.run({ claimsKr: '주사기 크림\n촉촉한 보습 크림', ingredientsKr: '정제수' }, [sets[0]], lists).KR;
  const f = r.findings.find(x => x.id === 'KR-CLM-004');
  assert.equal(f.status, 'review');
  assert.equal(f.risk, 'high');
  assert.deepEqual(f.evidence, ['주사기 크림']);
});
