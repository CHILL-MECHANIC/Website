// Run: npx tsx api/_lib/location.check.ts
import assert from 'node:assert/strict';
import { parseLocation } from './location';

assert.deepEqual(parseLocation({ latitude: 28.45, longitude: 77.02, accuracy: 12 }), { latitude: 28.45, longitude: 77.02, location_accuracy: 12 });
assert.equal(parseLocation({ latitude: 28.45, longitude: 77.02 })?.location_accuracy, null);
for (const bad of [undefined, null, {}, { latitude: '28', longitude: 77 }, { latitude: 91, longitude: 0 }, { latitude: 0, longitude: 181 }, { latitude: NaN, longitude: 0 }]) {
  assert.equal(parseLocation(bad), null, JSON.stringify(bad));
}
console.log('ok');
