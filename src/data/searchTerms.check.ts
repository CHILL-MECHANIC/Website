// Run: npx tsx src/data/searchTerms.check.ts  (every quick term still finds a service)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SEARCH_TERMS } from './searchTerms';

const page = readFileSync(new URL('../pages/ServiceDetail.tsx', import.meta.url), 'utf8');
const ids = [...page.matchAll(/\bid: "([a-z0-9-]+)", name:/g)].map(m => m[1]);
assert.ok(ids.length > 20, 'service ids not found');
for (const { term, ids: pattern } of SEARCH_TERMS) assert.ok(ids.some(id => pattern.test(id)), `${term} matches nothing`);
console.log('ok');
