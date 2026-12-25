import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const dir = process.argv[2];
const read = (file) => readFileSync(join(dir, file), 'utf8');
const source = read('by-data-tools.js');
const licenseText = readFileSync(new URL('../LICENSE', import.meta.url), 'utf8').replace(/\r\n/g, '\n').trim();
assert.ok(source.includes(licenseText), 'embedded artifact must carry the MIT license notice');
assert.ok(Buffer.byteLength(source) <= 300 * 1024, 'embedded artifact exceeds 300 KiB');
const context = vm.createContext({});
vm.runInContext(`
  for (const host of ['window', 'document', 'crypto', 'navigator', 'fetch', 'process', 'require', 'Intl']) {
    delete globalThis[host];
  }
  const NativeDate = Date;
  Date = class extends NativeDate {
    constructor(...args) {
      if (!args.length) throw new Error('Unexpected access to the clock');
      super(...args);
    }
    static now() { throw new Error('Unexpected access to the clock'); }
  };
  Math.random = () => { throw new Error('Unexpected access to Math.random'); };
  const objectEntries = Object.entries;
  Object.entries = () => { throw new Error('Registry was initialized on load'); };
`, context);
vm.runInContext(source, context);
vm.runInContext('Object.entries = objectEntries', context);
assert.deepEqual(Object.keys(context).sort(), ['ByDataTools', 'Date']);
const api = context.ByDataTools;
const manifest = JSON.parse(read('manifest.json'));
const seededValues = JSON.parse(readFileSync(new URL('../tests/fixtures/embedded-seeds.json', import.meta.url), 'utf8'));
for (const [id, expected] of Object.entries(seededValues)) {
  const values = [0, 1, 42, 2026, -1].map((seed) => api.generate(id, {}, { seed }).value);
  assert.equal(createHash('sha256').update(JSON.stringify(values)).digest('hex'), expected, `${id}: seeded values changed`);
}
assert.equal(JSON.stringify(api.list()), JSON.stringify(manifest));
assert.equal(api.version, manifest.version);
assert.deepEqual(JSON.parse(JSON.stringify(api.list())), manifest);
api.list().generators[0].id = 'mutated';
assert.equal(api.list().generators[0].id, manifest.generators[0].id);
assert.equal(new Set(manifest.generators.map(({ id }) => id)).size, manifest.generators.length);
assert.equal(createHash('sha256').update(source).digest('hex'), read('by-data-tools.js.sha256').trim().split(/\s+/)[0]);

for (const { id, examples } of manifest.generators) {
  for (const value of examples) assert.ok(api.validate(id, value).valid, `${id}: invalid example`);
  for (const seed of [0, 1, 42, 2026, -1]) {
    const result = api.generate(id, {}, { seed });
    assert.equal(result.ok, true, `${id}: ${JSON.stringify(result)}`);
    assert.ok(api.validate(id, result.value).valid, `${id}: ${JSON.stringify(result)}`);
    assert.ok(api.parse(id, result.value)?.length, id);
    assert.equal(JSON.stringify(result), JSON.stringify(api.generate(id, {}, { seed })), id);
  }
}

const fixedClock = (date) => api.generate('customs-declaration.dt', {}, { rng: () => 0, date });
const dated = fixedClock('2030-01-01');
assert.equal(dated.ok, true);
assert.ok(dated.value.includes('/010130/'));
assert.equal(api.validate('customs-declaration.dt', dated.value, { date: '2030-01-01' }).valid, true);
assert.equal(api.validate('customs-declaration.dt', dated.value).valid, false);
assert.equal(fixedClock('2030-02-29').ok, false);

const bulk = api.generate('phone.mobile', { count: 1000 }, { seed: 42 });
assert.equal(bulk.value.length, 1000);
assert.equal(api.validate('phone.mobile', bulk.value).valid, true);
for (const id of ['card.generic', 'persona.test']) {
  const { value } = api.generate(id, { count: 20 }, { seed: 1 });
  for (const item of value) {
    const card = typeof item === 'string' ? item : item.card;
    assert.ok(['4200000000000000', '4005550000000019', '4111111111111111', '5467929858074128'].includes(card));
  }
}
assert.equal(api.generate('card.generic', { bin: 411111 }, { seed: 1 }).ok, false);
assert.equal(api.generate('email.address', { domain: 'gmail.com' }, { seed: 1 }).ok, false);
assert.equal(api.generate('amount.byn', { max: 1000 }, { rng: () => 0 }).ok, true);
assert.equal(api.generate('name.be', { language: 'ru' }, { seed: 1 }).ok, false);
assert.throws(() => api.validate('unknown', ''), /Unknown generator/);
assert.throws(() => api.generate('phone.mobile', [], { seed: 1 }), /params/);

const cases = api.cases('unp.organization', { seed: 42 });
assert.ok(cases.some(({ kind, valid }) => kind === 'checksum' && !valid));
const schema = [{ key: 'id', generator: 'personal-number.modern', unique: true }, { key: 'country', value: 'BY' }];
const rows = api.dataset(schema, { count: 100, seed: 42 });
assert.equal(new Set(rows.map(({ id }) => id)).size, 100);
assert.equal(JSON.stringify(rows), JSON.stringify(api.dataset(schema, { count: 100, seed: 42 })));
const profile = api.generate('persona.test', { age: 12, documentType: 'id-card', numberFormat: 'modern' }, { seed: 1 });
assert.ok(profile.ok && profile.value.age === '12' && api.validate('persona.test', profile.value).valid);
const table = api.parseDelimited('id;name\n001;Иван\n001;Иван');
const report = api.analyzeTable(table, [{ column: 0, unique: true }]);
assert.equal(report.columns[0].duplicates, 1);
const redactionKey = '0123456789abcdef'.repeat(4);
const masked = api.pseudonymizeTable(table, [{ column: 0, mode: 'token', namespace: 'id' }], { key: redactionKey });
const expectedToken = 'p_' + createHmac('sha256', Buffer.from(redactionKey, 'hex')).update(JSON.stringify(['by-data-tools/pseudonym/v1', 'id', 'token', '', '001'])).digest('hex').slice(0, 32);
assert.equal(masked.rows[0][0], expectedToken);
assert.equal(masked.rows[1][0], expectedToken);
assert.equal(masked.headers.length, 1);
vm.runInContext('Math.random = () => 0.5', context);
assert.equal(JSON.stringify(api.generate('phone.mobile')), JSON.stringify(api.generate('phone.mobile', {}, { rng: () => 0.5 })));
console.log(`ByDataTools ${api.version}: ${manifest.generators.length} generators, ${Buffer.byteLength(source)} bytes`);
