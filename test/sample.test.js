const test = require('node:test');
const assert = require('node:assert');
const { sampleOf, rangeOf, adviceOf } = require('../app/sample.js');

const tasks = Array.from({ length: 238 }, (_, i) => ({ id: i + 1, is: i % 10 ? 'validated' : 'waiting' }));
const answer = (sample, bad, fine, unclear = 0) => Object.fromEntries(sample.slice(0, bad + fine + unclear).map((t, i) => [t.id, i < bad ? 'problem' : i < bad + fine ? 'fine' : 'unclear']));

test('the same validated tasks for everybody, and 40 begins with the same 20', () => {
  const a = sampleOf(tasks, 7, 20), b = sampleOf([...tasks].reverse(), 7, 40);
  assert.deepEqual(b.slice(0, 20), a);
  assert.ok(a.every(t => t.is === 'validated') && new Set(a.map(t => t.id)).size === 20);
  assert.notDeepEqual(sampleOf(tasks, 8, 20), a);
});

test('range: known values, and certainty when everything was checked', () => {
  assert.deepEqual([rangeOf(0, 20, 20), rangeOf(2, 20, 20)], [[0, 0], [2, 2]]);
  // For very large projects the exact range comes close to the textbook one for 5 of 20: 8.7% to 49.1%.
  const [low, high] = rangeOf(5, 20, 20000);
  assert.ok(Math.abs(low / 20000 - .087) < .003 && Math.abs(high / 20000 - .491) < .003, low + ' ' + high);
});

test('range: it holds the truth in at least 95 of 100 samples', () => {
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (const truth of [0, 5, 30, 90]) {
    let hits = 0;
    for (let i = 0; i < 2000; i++) {
      const pool = Array.from({ length: 238 }, (_, n) => n < truth);
      let bad = 0;
      for (let k = 0; k < 20; k++) bad += pool.splice(Math.floor(random() * pool.length), 1)[0];
      const [low, high] = rangeOf(bad, 20, 238);
      hits += low <= truth && truth <= high;
    }
    assert.ok(hits / 2000 >= .95, truth + ': ' + hits);
  }
});

test('advice', () => {
  const s = sampleOf(tasks, 7, 20), of = (...n) => adviceOf(s, answer(s, ...n), 214);
  assert.equal(of(0, 5).says, undefined, 'too early to say anything');
  assert.match(of(0, 20).says, /^Up to \d+ of 214 tasks could still have one/);
  assert.match(of(0, 20).todo, /close the project/);
  assert.match(of(2, 18).todo, /Fix these tasks, then check more/);
  assert.match(of(5, 15).todo, /Validate the project again/);
  assert.match(of(5, 3).todo, /Validate the project again/, 'no need to finish when it is clear');
  assert.match(of(0, 12).todo, /Check the other 8 tasks/);
  assert.deepEqual([of(0, 15, 5).done, of(0, 15, 5).unclear], [15, 5]);
  assert.equal(of(0, 0, 20).says, undefined);
});
