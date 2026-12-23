const test = require('node:test');
const assert = require('node:assert');
const { steps, facts, byUrgency, follow } = require('../app/steps.js');

const project = (more = {}) => ({
  id: 7, name: 'Test', status: 'PUBLISHED', whoValidates: 'ANY', askCount: 0, themes: [], ...more,
  counts: { validated: 50, waiting: 0, back: 0, open: 50, cloudy: 0, ...more.counts },
  pace: { days: 14, mapped: 40, validated: 40, mappingDays: 6, waits: [], quiet: 0, validators: 3, topShare: .4, ...more.pace },
});
const kinds = p => steps(p).map(s => s.kind);
const waits = (n, days) => Array(n).fill(days);

test('nothing reached: keep going', () => assert.deepEqual(kinds(project()), ['go']));

test('validators: from three tasks older than 14 days', () => {
  assert.deepEqual(kinds(project({ counts: { waiting: 10 }, pace: { waits: [...waits(3, 15), ...waits(7, 1)] } })), ['validators']);
  assert.deepEqual(kinds(project({ counts: { waiting: 10 }, pace: { waits: [...waits(2, 15), ...waits(8, 14)] } })), ['go']);
  assert.deepEqual(kinds(project({ counts: { waiting: 1 }, pace: { waits: [20] } })), ['validators'], 'also when every waiting task is old');
});

test('validators: a queue that grows, but not after a single mapathon day', () => {
  const slow = { counts: { waiting: 500 }, pace: { waits: waits(500, 5), days: 9, validated: 74, mapped: 600 } };
  assert.deepEqual(kinds(project(slow)), ['validators']);
  assert.match(steps(project(slow))[0].why, /^500 mapped tasks wait for validation\. Since the project began, people mapped 600 and validated 74\.$/);
  assert.deepEqual(kinds(project({ ...slow, pace: { ...slow.pace, mappingDays: 1 } })), ['go']);
  assert.match(steps(project({ ...slow, pace: { ...slow.pace, validated: 0 } }))[0].why, /validated none/);
});

test('the advice fits who may validate', () => {
  const p = { counts: { waiting: 5 }, pace: { waits: waits(5, 20) } };
  assert.match(steps(project({ ...p, whoValidates: 'TEAMS' }))[0].act, /teams/);
  assert.match(steps(project({ ...p, validateLevel: 2 }))[0].act, /from intermediate mapper level/);
  assert.match(steps(project({ ...p, validateLevel: 1 }))[0].act, /beginners/);
});

test('stalled: after 30 quiet days the question is whether to go on, not who validates', () => {
  const title = more => steps(project(more)).map(x => x.title);
  assert.deepEqual(title({ pace: { quiet: 31 } }), ['Restart the project, or stop it']);
  assert.deepEqual(title({ pace: { quiet: 30 } }), ['Keep going']);
  assert.deepEqual(title({ counts: { open: 0, waiting: 90 }, pace: { quiet: 170, waits: waits(90, 170) } }), ['Validate it, or archive it']);
  assert.match(steps(project({ counts: { waiting: 1 }, pace: { quiet: 40, waits: [40] } }))[0].why, /40 days\. 1 mapped task was never validated, and 50 tasks are not finished\.$/);
  assert.deepEqual(title({ counts: { validated: 98, open: 2 }, pace: { quiet: 90 } }), ['Keep going'], 'two leftover tasks are no reason to act');
});

test('finished: check a sample first, bad imagery does not block it', () => {
  const s = steps(project({ counts: { validated: 98, open: 0, cloudy: 2 } }))[0];
  assert.deepEqual([s.kind, s.title], ['close', 'Check a sample, then close the project']);
  assert.match(s.why, /2 tasks could not be mapped because of bad imagery/);
  assert.deepEqual(kinds(project({ askCount: 1, counts: { open: 0 } })), ['answer', 'close'], 'an open comment can be about the quality, so it comes first');
});

test('sandbox: practice needs no validators', () => {
  const s = steps(project({ sandbox: true, askCount: 1, counts: { waiting: 191 }, pace: { waits: waits(191, 195) } }));
  assert.deepEqual(s.map(x => x.title), ['Archive it when the training is over']);
});

test('archived: about sharing the data, never about finding people', () => {
  assert.equal(steps(project({ status: 'ARCHIVED', counts: { open: 0 } }))[0].title, 'Check a sample before you share the data');
  const s = steps(project({ status: 'ARCHIVED', counts: { waiting: 30, open: 20 }, pace: { waits: waits(30, 90), quiet: 90 } }));
  assert.deepEqual(s.map(x => x.title), ['Say what is missing before you share the data']);
});

test('several steps: a fixed order, one on top', () => {
  const themes = [{ name: 'square', recent: 9 }, { name: 'tags', recent: 5 }, { name: 'old', recent: 4 }];
  const s = steps(project({ askCount: 2, themes, counts: { waiting: 5 }, pace: { waits: waits(5, 20) } }));
  assert.deepEqual(s.map(x => x.kind), ['validators', 'answer', 'teach']);
  assert.match(s[2].message, /Q key/);
  assert.ok(!s[2].message.includes('no longer exist'));
});

test('every step has a reason and a rule, and nothing broken in the text', () => {
  [project(), project({ askCount: 1 }), project({ counts: { waiting: 1 }, pace: { waits: [20], quiet: 40 } }), project({ status: 'ARCHIVED' }), project({ counts: { open: 0 } })].flatMap(steps).forEach(s => {
    assert.ok(s.title && s.why && s.rule);
    assert.ok(!/undefined|NaN|Infinity|null|—|  /.test(JSON.stringify(s)), JSON.stringify(s));
  });
});

test('facts: no estimate from too little work, and a note about a single validator', () => {
  const value = (p, i) => Object.fromEntries(facts(p))[i];
  assert.equal(value(project({ counts: { waiting: 40 } }), 'Time to clear the waiting tasks'), 'about 2 weeks at this pace');
  assert.match(value(project({ counts: { waiting: 40 }, pace: { validated: 2 } }), 'Time to clear the waiting tasks'), /Too little/);
  assert.match(value(project({ pace: { topShare: 1 } }), 'One person validated'), /^100%/);
  assert.deepEqual(facts(project({ status: 'ARCHIVED' })), []);
});

test('the list: who needs somebody first, archived last', () => {
  const p = (id, kind, size, status = 'PUBLISHED') => ({ id, status, step: { kind, size } });
  assert.deepEqual([p(1, 'close', 9, 'ARCHIVED'), p(2, 'go', 0), p(3, 'validators', 5), p(4, 'validators', 50), p(5, 'close', 9), p(6, 'answer', 1, 'ARCHIVED')].sort(byUrgency).map(x => x.id), [4, 3, 6, 5, 2, 1]);
});

test('the feed only hears about a change', () => {
  const a = { kind: 'go', title: 'Keep going', why: '' }, b = { kind: 'validators', title: 'Get', why: '' };
  const one = follow(undefined, a, 0), two = follow(one, a, 1e6), three = follow(two, b, 2e6);
  assert.deepEqual([one.length, two.length, three.map(h => h.kind)], [1, 1, ['validators', 'go']]);
});
