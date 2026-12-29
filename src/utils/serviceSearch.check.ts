// Run: npx tsx src/utils/serviceSearch.check.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { catalogueFromDetails, rankServiceSuggestions, shouldFilterSuggestions, type SearchableCategory } from './serviceSearch';

const page = readFileSync(new URL('../pages/ServiceDetail.tsx', import.meta.url), 'utf8');
const block = page.slice(page.indexOf('export const serviceDetails'), page.indexOf('export default function ServiceDetail'));
const categories: SearchableCategory[] = [];
for (const match of block.matchAll(/^\s{2}(?:"([^"]+)"|([a-z]+)): \{[\s\S]*?title: "([^"]+)"[\s\S]*?description: "([^"]+)"[\s\S]*?services: \[([\s\S]*?)\],/gm)) {
  const type = match[1] || match[2];
  const services = [...match[5].matchAll(/\{ id: "([^"]+)", name: "([^"]+)", price: (\d+), description: "([^"]+)" \}/g)]
    .map(item => ({ id: item[1], name: item[2], price: Number(item[3]), description: item[4] }));
  categories.push({ type, title: match[3], description: match[4], services });
}
assert.equal(categories.length, 8, 'catalogue categories not parsed');
assert.ok(categories.reduce((n, c) => n + c.services.length, 0) > 20, 'catalogue services not parsed');

const catalogue = catalogueFromDetails(Object.fromEntries(categories.map(c => [c.type, c])));
const ids = (query: string) => rankServiceSuggestions(query, catalogue).flatMap(group => group.services.map(item => item.id));
const names = (query: string) => rankServiceSuggestions(query, catalogue).flatMap(group => group.services.map(item => item.name));
const types = (query: string) => rankServiceSuggestions(query, catalogue).map(group => group.type);

assert.equal(shouldFilterSuggestions(''), false);
assert.equal(shouldFilterSuggestions('ac'), false);
assert.equal(shouldFilterSuggestions('acs'), true);
assert.equal(shouldFilterSuggestions('ac s'), true);
assert.equal(shouldFilterSuggestions('ac se'), true);

assert.equal(ids('ac s').length, catalogue.find(category => category.type === 'ac')?.services.length, 'ac s should fall back to related AC services');

const acSe = types('ac se');
assert.deepEqual(acSe, ['ac'], `ac se types: ${acSe}`);
assert.ok(ids('ac se').every(id => id.startsWith('ac-')));
assert.ok(names('ac se').every(name => /service/i.test(name)), `ac se names: ${names('ac se')}`);
assert.ok(!ids('ac se').includes('ac-not-cooling'), 'ac se should stay on service-name matches');

assert.deepEqual(ids('ac not cooling'), ['ac-not-cooling'], `ac not cooling: ${ids('ac not cooling')}`);
assert.deepEqual(ids('ac gas refill'), ['ac-gas-refill'], `ac gas refill: ${ids('ac gas refill')}`);

const acService = types('ac service');
assert.equal(acService[0], 'ac');
assert.ok(ids('ac service').every(id => id.startsWith('ac-')));
assert.ok(names('ac service').every(name => /service/i.test(name)), `ac service names: ${names('ac service')}`);

for (const query of ['frige', 'frig', 'refrigerator', 'refregerator', 'refrigrator']) {
  assert.deepEqual(types(query), ['refrigerator'], `${query} types: ${types(query)}`);
  assert.ok(ids(query).every(id => id.startsWith('fridge-')), `${query} ids: ${ids(query)}`);
  assert.equal(ids(query).length, catalogue.find(category => category.type === 'refrigerator')?.services.length, `${query} should show related fridge services`);
}

for (const query of ['washng machine', 'washing machine repair', 'washing']) {
  assert.deepEqual(types(query), ['washing-machine'], `${query} types: ${types(query)}`);
}

assert.deepEqual(types('geyser'), ['geyser']);
assert.deepEqual(ids('geyser repar'), catalogue.find(category => category.type === 'geyser')?.services.map(service => service.id), `geyser repar: ${ids('geyser repar')}`);

assert.deepEqual(types('water purifier'), ['ro']);
assert.ok(names('water purifier').every(name => /purifier/i.test(name)), `water purifier names: ${names('water purifier')}`);
assert.deepEqual(types('ro rep'), ['ro']);
assert.equal(ids('ro rep').length, catalogue.find(category => category.type === 'ro')?.services.length, 'ro rep should fall back to related RO services');
assert.deepEqual(types('air conditoner'), ['ac']);
assert.equal(ids('air conditoner').length, catalogue.find(category => category.type === 'ac')?.services.length, 'air conditoner should show related AC services');
assert.equal(ids('ac xyzz').length, catalogue.find(category => category.type === 'ac')?.services.length, 'ac xyzz should show related AC services');

assert.equal(rankServiceSuggestions('xyzabc', catalogue).length, 0, 'xyzabc should fall back');
assert.ok(rankServiceSuggestions('ac not cooling', catalogue).every(group => group.showAll === false), 'filtered groups should hide the category header');

const geyserService = names('Geyser Service');
assert.equal(geyserService[0], 'Geyser Service');
assert.deepEqual(ids('Geyser Service'), ['geyser-service']);

const fridge = ids('fridge');
assert.equal(new Set(fridge).size, fridge.length, 'duplicate fridge suggestions');

console.log('ok', {
  acSe: ids('ac se'),
  acNotCooling: ids('ac not cooling'),
  fridge: ids('fridge'),
  washing: ids('washing'),
  geyserRepar: ids('geyser repar'),
});
